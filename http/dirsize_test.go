package fbhttp

import (
	"bufio"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/storage"
	"github.com/filebrowser/filebrowser/v2/users"
)

type dirSizeLine struct {
	Files      int64  `json:"files"`
	Dirs       int64  `json:"dirs"`
	Size       int64  `json:"size"`
	SizeOnDisk *int64 `json:"sizeOnDisk"`
	Errors     int64  `json:"errors"`
	Done       bool   `json:"done"`
	TimedOut   bool   `json:"timedOut"`
}

func getDirSize(t *testing.T, st *storage.Storage, server *settings.Server, key []byte, p string) (int, string, []dirSizeLine) {
	t.Helper()
	perm := users.Permissions{}
	req, _ := http.NewRequest(http.MethodGet, p, http.NoBody)
	req.Header.Set("X-Auth", signToken(t, perm, key))
	rec := httptest.NewRecorder()
	handle(dirSizeHandler, "", st, server).ServeHTTP(rec, req)
	var lines []dirSizeLine
	if rec.Code == http.StatusOK {
		scanner := bufio.NewScanner(strings.NewReader(rec.Body.String()))
		for scanner.Scan() {
			var line dirSizeLine
			if err := json.Unmarshal(scanner.Bytes(), &line); err != nil {
				t.Fatalf("bad line %q: %v", scanner.Text(), err)
			}
			lines = append(lines, line)
		}
	}
	return rec.Code, rec.Body.String(), lines
}

// lastDirSize returns the final line of a stream, which must say done.
func lastDirSize(t *testing.T, body string, lines []dirSizeLine) dirSizeLine {
	t.Helper()
	if len(lines) == 0 || !lines[len(lines)-1].Done {
		t.Fatalf("stream does not end with a done line: %q", body)
	}
	return lines[len(lines)-1]
}

func TestDirSizeCountsWhatTheListingShows(t *testing.T) {
	root, scope := propertiesFixture(t)
	key := []byte("test-signing-key")
	st := propertiesStorage(t, scope, users.Permissions{}, false, key)

	code, body, lines := getDirSize(t, st, &settings.Server{}, key, "/")
	if code != http.StatusOK {
		t.Fatalf("status %d: %s", code, body)
	}
	last := lastDirSize(t, body, lines)
	// docs and docs/sub; notes.txt and docs/a.txt, and the links that stay
	// in the scope, each counted as itself: docs/subLink, link.txt,
	// toHidden, and broken. The links that leave the scope and the file
	// hidden by a rule are left out.
	wantSize := int64(len("hello") + len("a") +
		len("sub") + len("notes.txt") + len(filepath.Join("docs", "private.txt")) + len("missing.txt"))
	if last.Dirs != 2 || last.Files != 6 || last.Size != wantSize || last.Errors != 0 || last.TimedOut {
		t.Errorf("got %+v, want 2 folders, 6 files, %d bytes", last, wantSize)
	}
	if last.SizeOnDisk == nil || *last.SizeOnDisk <= 0 {
		t.Errorf("missing size on disk: %s", body)
	}
	for _, leak := range []string{root, "secret", "private"} {
		if strings.Contains(body, leak) {
			t.Errorf("response mentions %q: %s", leak, body)
		}
	}

	code, body, lines = getDirSize(t, st, &settings.Server{}, key, "/docs")
	if code != http.StatusOK {
		t.Fatalf("status %d: %s", code, body)
	}
	if last := lastDirSize(t, body, lines); last.Dirs != 1 || last.Files != 2 || last.Size != int64(len("a")+len("sub")) {
		t.Errorf("/docs: got %+v, want 1 folder, 2 files", last)
	}
}

func TestDirSizeCountsEscapingLinksOnlyWhenFollowed(t *testing.T) {
	_, scope := propertiesFixture(t)
	key := []byte("test-signing-key")
	st := propertiesStorage(t, scope, users.Permissions{}, true, key)

	code, body, lines := getDirSize(t, st, &settings.Server{}, key, "/")
	if code != http.StatusOK {
		t.Fatalf("status %d: %s", code, body)
	}
	// The three links that leave the scope are now listed, so counted, but
	// still as themselves: the secret's content is not added.
	if last := lastDirSize(t, body, lines); last.Files != 9 || last.Dirs != 2 {
		t.Errorf("got %+v, want 9 files and 2 folders", last)
	}
}

func TestDirSizeDoesNotFollowLinksBelowTheFolder(t *testing.T) {
	_, scope := propertiesFixture(t)
	// A link back to the top would loop forever if it were followed.
	if err := os.Symlink(filepath.Join("..", ".."), filepath.Join(scope, "docs", "sub", "loop")); err != nil {
		t.Skipf("cannot create symlink: %v", err)
	}
	key := []byte("test-signing-key")
	st := propertiesStorage(t, scope, users.Permissions{}, false, key)

	code, body, lines := getDirSize(t, st, &settings.Server{}, key, "/docs/subLink")
	if code != http.StatusOK {
		t.Fatalf("status %d: %s", code, body)
	}
	// The folder asked for may be a link, as in the listing; the loop
	// inside it counts as one file.
	if last := lastDirSize(t, body, lines); last.Files != 1 || last.Dirs != 0 {
		t.Errorf("got %+v, want only the loop link", last)
	}
}

func TestDirSizeRefusals(t *testing.T) {
	_, scope := propertiesFixture(t)
	key := []byte("test-signing-key")
	st := propertiesStorage(t, scope, users.Permissions{}, false, key)

	for p, want := range map[string]int{
		"/docs/private.txt": http.StatusNotFound,   // hidden by a rule
		"/missing":          http.StatusNotFound,   // does not exist
		"/notes.txt":        http.StatusBadRequest, // not a folder
		"/escape":           http.StatusForbidden,  // leaves the scope
	} {
		if code, body, _ := getDirSize(t, st, &settings.Server{}, key, p); code != want {
			t.Errorf("%s: status %d, want %d: %s", p, code, want, body)
		}
	}
}

func TestDirSizeTimeoutSendsPartialTotals(t *testing.T) {
	_, scope := propertiesFixture(t)
	key := []byte("test-signing-key")
	st := propertiesStorage(t, scope, users.Permissions{}, false, key)

	code, body, lines := getDirSize(t, st, &settings.Server{DirSizeTimeout: "1ns"}, key, "/")
	if code != http.StatusOK {
		t.Fatalf("status %d: %s", code, body)
	}
	if last := lastDirSize(t, body, lines); !last.TimedOut {
		t.Errorf("want a timed out last line, got %s", body)
	}
}

func TestDirSizeLimitsConcurrentWalks(t *testing.T) {
	_, scope := propertiesFixture(t)
	key := []byte("test-signing-key")
	st := propertiesStorage(t, scope, users.Permissions{}, false, key)

	// The test user's ID is 1. Take its share of the walks.
	for range dirSizeWalksPerUser {
		if !dirSizeLimiter.acquire(1) {
			t.Fatal("could not take a walk slot")
		}
	}
	code, body, _ := getDirSize(t, st, &settings.Server{}, key, "/")
	for range dirSizeWalksPerUser {
		dirSizeLimiter.release(1)
	}
	if code != http.StatusTooManyRequests {
		t.Errorf("status %d, want 429: %s", code, body)
	}

	// The slots are released when a walk ends.
	if code, body, _ := getDirSize(t, st, &settings.Server{}, key, "/"); code != http.StatusOK {
		t.Errorf("status %d after release: %s", code, body)
	}
}

func TestWalkLimiter(t *testing.T) {
	l := newWalkLimiter(3, 2)
	if !l.acquire(1) || !l.acquire(1) {
		t.Fatal("a user should get two walks")
	}
	if l.acquire(1) {
		t.Error("a user got a third walk")
	}
	if !l.acquire(2) {
		t.Error("another user should get a walk")
	}
	if l.acquire(3) {
		t.Error("the server limit was exceeded")
	}
	l.release(1)
	if !l.acquire(3) {
		t.Error("a released slot was not reused")
	}
	l.release(1)
	l.release(2)
	l.release(3)
	if l.total != 0 || len(l.perUser) != 0 {
		t.Errorf("limiter not empty after releases: %d, %v", l.total, l.perUser)
	}
}
