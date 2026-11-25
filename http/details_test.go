package fbhttp

import (
	"context"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/filebrowser/filebrowser/v2/files/details"
	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/storage"
	"github.com/filebrowser/filebrowser/v2/users"
)

func getDetails(t *testing.T, st *storage.Storage, perm users.Permissions, key []byte, p string) (int, string) {
	t.Helper()
	return getDetailsWith(t, nil, st, perm, key, p)
}

func getDetailsWith(t *testing.T, prober *details.Prober, st *storage.Storage, perm users.Permissions, key []byte, p string) (int, string) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, p, http.NoBody)
	req.Header.Set("X-Auth", signToken(t, perm, key))
	rec := httptest.NewRecorder()
	server := &settings.Server{TypeDetectionByHeader: true, ImageResolutionCal: true}
	handle(detailsGetHandler(prober), "", st, server).ServeHTTP(rec, req)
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
		{"/docs/private.txt", http.StatusNotFound}, // hidden by a rule
		{"/toHidden", http.StatusNotFound},         // a link to it
		{"/escape", http.StatusForbidden},          // leaves the scope
		{"/docs/escape", http.StatusForbidden},     // leaves it by a relative link
		{"/broken", http.StatusNotFound},           // points nowhere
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

// fakeProber is a Prober whose ffprobe is a script that notes each run in
// the file it returns and prints a fixed description of an H.264 video.
func fakeProber(t *testing.T) (prober *details.Prober, runs string) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("the fake ffprobe is a shell script")
	}
	dir := t.TempDir()
	runs = filepath.Join(dir, "runs")
	script := "#!/bin/sh\nPATH=/usr/bin:/bin\n" +
		"if [ \"$2\" = -protocols ]; then printf 'Input:\\n  fd\\nOutput:\\n'; exit 0; fi\n" +
		"echo run >> '" + runs + "'\n" +
		`echo '{"streams":[{"codec_type":"video","codec_name":"h264"}],"format":{"format_name":"mov"}}'` + "\n"
	path := filepath.Join(dir, "ffprobe")
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	prober, err := details.NewProber(context.Background(), path, nil)
	if err != nil {
		t.Fatal(err)
	}
	return prober, runs
}

func TestDetailsOfAVideo(t *testing.T) {
	_, scope := propertiesFixture(t)
	if err := os.WriteFile(filepath.Join(scope, "clip.mp4"), []byte("video"), 0o644); err != nil {
		t.Fatal(err)
	}
	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	st := propertiesStorage(t, scope, perm, false, key)
	prober, _ := fakeProber(t)

	code, body := getDetailsWith(t, prober, st, perm, key, "/clip.mp4")
	if want := `{"media":{"container":"mov","streams":[{"kind":"video","codec":"h264"}]}}`; code != http.StatusOK || body != want {
		t.Errorf("status %d: %s, want %s", code, body, want)
	}

	// Without ffprobe the details say so, for the admin hint.
	missing, err := details.NewProber(context.Background(), filepath.Join(t.TempDir(), "ffprobe"), nil)
	if err == nil {
		t.Fatal("want no ffprobe")
	}
	code, body = getDetailsWith(t, missing, st, perm, key, "/clip.mp4")
	if want := `{"unavailable":["media"]}`; code != http.StatusOK || body != want {
		t.Errorf("without ffprobe: status %d: %s, want %s", code, body, want)
	}
}

// Security: ffprobe runs only on a file the user may download. A link
// named like a video that leads out of the scope, or to a file the rules
// hide, is refused before ffprobe starts.
func TestDetailsOfAVideoAreRefusedLikeTheDownload(t *testing.T) {
	root, scope := propertiesFixture(t)
	if err := os.WriteFile(filepath.Join(root, "outside", "secret.mp4"), []byte("secret"), 0o644); err != nil {
		t.Fatal(err)
	}
	for link, target := range map[string]string{
		filepath.Join(scope, "out.mp4"):    filepath.Join(root, "outside", "secret.mp4"),
		filepath.Join(scope, "hidden.mp4"): filepath.Join("docs", "private.txt"),
	} {
		if err := os.Symlink(target, link); err != nil {
			t.Fatal(err)
		}
	}
	key := []byte("test-signing-key")
	prober, runs := fakeProber(t)

	noDownload := users.Permissions{}
	st := propertiesStorage(t, scope, noDownload, false, key)
	if code, _ := getDetailsWith(t, prober, st, noDownload, key, "/out.mp4"); code != http.StatusForbidden {
		t.Errorf("without download: want 403, got %d", code)
	}

	perm := users.Permissions{Download: true}
	st = propertiesStorage(t, scope, perm, false, key)
	for p, want := range map[string]int{
		"/out.mp4":    http.StatusForbidden,
		"/hidden.mp4": http.StatusNotFound,
	} {
		if code, body := getDetailsWith(t, prober, st, perm, key, p); code != want {
			t.Errorf("%s: want %d, got %d: %s", p, want, code, body)
		}
	}
	if _, err := os.Stat(runs); !os.IsNotExist(err) {
		t.Error("ffprobe ran on a file the user cannot download")
	}
}
