package fbhttp

import (
	"image"
	"image/png"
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

func getDetails(t *testing.T, st *storage.Storage, perm users.Permissions, key []byte, p string) (int, string) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, p, http.NoBody)
	req.Header.Set("X-Auth", signToken(t, perm, key))
	rec := httptest.NewRecorder()
	server := &settings.Server{TypeDetectionByHeader: true, ImageResolutionCal: true}
	handle(detailsGetHandler, "", st, server).ServeHTTP(rec, req)
	return rec.Code, strings.TrimSpace(rec.Body.String())
}

func TestDetailsOfATextFile(t *testing.T) {
	_, scope := propertiesFixture(t)
	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	st := propertiesStorage(t, scope, perm, false, key)

	code, body := getDetails(t, st, perm, key, "/notes.txt")
	want := `{"text":{"lines":1,"bom":false,"encoding":"ascii","truncated":false}}`
	if code != http.StatusOK || body != want {
		t.Errorf("status %d: %s, want %s", code, body, want)
	}

	// A link inside the scope is described by its target.
	if code, linked := getDetails(t, st, perm, key, "/link.txt"); code != http.StatusOK || linked != want {
		t.Errorf("link: status %d: %s", code, linked)
	}
}

func TestDetailsOfAnImage(t *testing.T) {
	_, scope := propertiesFixture(t)
	f, err := os.Create(filepath.Join(scope, "pic.png"))
	if err != nil {
		t.Fatal(err)
	}
	if err := png.Encode(f, image.NewRGBA(image.Rect(0, 0, 3, 2))); err != nil {
		t.Fatal(err)
	}
	_ = f.Close()
	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	st := propertiesStorage(t, scope, perm, false, key)

	code, body := getDetails(t, st, perm, key, "/pic.png")
	if want := `{"image":{"width":3,"height":2,"format":"png","colorModel":"NRGBA"}}`; code != http.StatusOK || body != want {
		t.Errorf("status %d: %s, want %s", code, body, want)
	}
}

func TestDetailsOfABrokenFileAreEmpty(t *testing.T) {
	_, scope := propertiesFixture(t)
	if err := os.WriteFile(filepath.Join(scope, "broken.zip"), []byte("not a zip"), 0o644); err != nil {
		t.Fatal(err)
	}
	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	st := propertiesStorage(t, scope, perm, false, key)

	if code, body := getDetails(t, st, perm, key, "/broken.zip"); code != http.StatusOK || body != "{}" {
		t.Errorf("status %d: %s", code, body)
	}
}

// Security: the details come from the content, so they need the download
// permission, and they respect the rules and the scope like the download.
func TestDetailsRefusals(t *testing.T) {
	_, scope := propertiesFixture(t)
	key := []byte("test-signing-key")

	noDownload := users.Permissions{}
	st := propertiesStorage(t, scope, noDownload, false, key)
	if code, body := getDetails(t, st, noDownload, key, "/notes.txt"); code != http.StatusForbidden {
		t.Errorf("without download: want 403, got %d: %s", code, body)
	}

	perm := users.Permissions{Download: true}
	st = propertiesStorage(t, scope, perm, false, key)
	for _, tc := range []struct {
		path string
		want int
	}{
		// Hidden by a rule. A link to it (/toHidden) is matched by its own
		// path, as /api/raw matches it, so it is not tested here.
		{"/docs/private.txt", http.StatusNotFound},
		{"/escape", http.StatusForbidden},      // leaves the scope
		{"/docs/escape", http.StatusForbidden}, // leaves it by a relative link
		{"/broken", http.StatusNotFound},       // points nowhere
		{"/missing.txt", http.StatusNotFound},
		{"/docs/", http.StatusBadRequest}, // a folder
		{"/", http.StatusBadRequest},
	} {
		code, body := getDetails(t, st, perm, key, tc.path)
		if code != tc.want {
			t.Errorf("%s: want %d, got %d: %s", tc.path, tc.want, code, body)
		}
		if strings.Contains(body, "secret") || strings.Contains(body, "private") {
			t.Errorf("%s: response discloses content: %s", tc.path, body)
		}
	}
}
