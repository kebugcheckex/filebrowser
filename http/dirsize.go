package fbhttp

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/filebrowser/filebrowser/v2/files"
)

const (
	// How often a folder size walk reports its totals. A report is sent
	// even when nothing changed, so it is also the heartbeat.
	dirSizeInterval = 250 * time.Millisecond
	// How long a walk may run when the server does not set it.
	defaultDirSizeTimeout = 10 * time.Minute
	// How many walks may run at once, for one user and for the server.
	dirSizeWalksPerUser = 2
	dirSizeWalks        = 4
)

// dirSizeProgress is one line of the stream: the totals so far. The last
// line has Done set; a stream without it was cut off. TimedOut says the walk
// was stopped by the server, so the totals are partial.
type dirSizeProgress struct {
	files.DirSize
	Done     bool `json:"done,omitempty"`
	TimedOut bool `json:"timedOut,omitempty"`
}

// walkLimiter bounds the folder walks that run at once, since each one can
// read a whole disk.
type walkLimiter struct {
	mu      sync.Mutex
	total   int
	perUser map[uint]int
	max     int
	maxUser int
}

func newWalkLimiter(maxTotal, maxUser int) *walkLimiter {
	return &walkLimiter{perUser: map[uint]int{}, max: maxTotal, maxUser: maxUser}
}

func (l *walkLimiter) acquire(user uint) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.total >= l.max || l.perUser[user] >= l.maxUser {
		return false
	}
	l.total++
	l.perUser[user]++
	return true
}

func (l *walkLimiter) release(user uint) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.total--
	if l.perUser[user]--; l.perUser[user] <= 0 {
		delete(l.perUser, user)
	}
}

var dirSizeLimiter = newWalkLimiter(dirSizeWalks, dirSizeWalksPerUser)

// dirSizeHandler streams the recursive size of a folder as lines of JSON,
// for the properties dialog. It needs what listing needs: the sizes are in
// the listings already, and what the rules hide is neither counted nor
// walked. The walk stops when the client goes away, and after the server's
// timeout, with the partial totals.
var dirSizeHandler = withUser(func(w http.ResponseWriter, r *http.Request, d *data) (int, error) {
	if !dirSizeLimiter.acquire(d.user.ID) {
		w.Header().Set("Retry-After", "1")
		return http.StatusTooManyRequests, nil
	}
	defer dirSizeLimiter.release(d.user.ID)

	walker, err := files.NewDirSizeWalker(d.user.Fs, r.URL.Path, d)
	if err != nil {
		return errToStatus(err), err
	}
	defer walker.Close()

	timeout := d.server.GetDirSizeTimeout(defaultDirSizeTimeout)
	ctx, cancel := context.WithTimeout(r.Context(), timeout)
	defer cancel()

	walked := make(chan error, 1)
	go func() { walked <- walker.Walk(ctx) }()

	w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	// Tell a buffering proxy such as nginx to pass each line on at once.
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	enc := json.NewEncoder(w)
	send := func(p dirSizeProgress) error {
		if err := enc.Encode(p); err != nil {
			return err
		}
		if flusher, ok := w.(http.Flusher); ok {
			flusher.Flush()
		}
		return nil
	}

	ticker := time.NewTicker(dirSizeInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			if send(dirSizeProgress{DirSize: walker.Snapshot()}) != nil {
				// The client is gone; stop the walk and wait for it, so
				// the folder is not closed under it.
				cancel()
				<-walked
				return 0, nil
			}
		case err := <-walked:
			last := dirSizeProgress{DirSize: walker.Snapshot(), Done: true}
			switch {
			case err == nil:
			case errors.Is(err, context.DeadlineExceeded) && r.Context().Err() == nil:
				last.TimedOut = true
			default:
				// The client went away; there is no one to tell.
				return 0, nil
			}
			_ = send(last)
			return 0, nil
		}
	}
})
