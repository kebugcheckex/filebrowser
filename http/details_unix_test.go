//go:build unix

package fbhttp

import (
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"golang.org/x/sys/unix"

	"github.com/filebrowser/filebrowser/v2/users"
)

// A named pipe is never opened: reading one would block the request.
func TestDetailsOfAPipeAreEmpty(t *testing.T) {
	_, scope := propertiesFixture(t)
	if err := unix.Mkfifo(filepath.Join(scope, "pipe.txt"), 0o644); err != nil {
		t.Skipf("cannot make a pipe: %v", err)
	}
	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	st := propertiesStorage(t, scope, perm, false, key)

	done := make(chan struct{})
	go func() {
		defer close(done)
		if code, body := getDetails(t, st, perm, key, "/pipe.txt"); code != http.StatusOK || body != "{}" {
			t.Errorf("status %d: %s", code, body)
		}
	}()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("the request blocked on the pipe")
	}
}
