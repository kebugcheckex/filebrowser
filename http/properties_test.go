package fbhttp

import (
	"encoding/json"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/asdine/storm/v3"
	"github.com/spf13/afero"

	"github.com/filebrowser/filebrowser/v2/rules"
	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/storage"
	"github.com/filebrowser/filebrowser/v2/storage/bolt"
	"github.com/filebrowser/filebrowser/v2/users"
)

// propertiesFixture lays out, under a temp root:
//
//	root/outside/secret.txt        out of the user's scope
//	root/user/notes.txt            "hello"
//	root/user/docs/a.txt
//	root/user/docs/sub/
//	root/user/docs/private.txt     hidden by a rule
//	root/user/docs/escape  ->      ../../outside/secret.txt
//	root/user/docs/subLink ->      sub
//	root/user/link.txt     ->      notes.txt
//	root/user/toHidden     ->      docs/private.txt
//	root/user/broken       ->      missing.txt (does not exist)
//	root/user/brokenEscape ->      /nonexistent/elsewhere
//	root/user/escape       ->      root/outside/secret.txt
func propertiesFixture(t *testing.T) (root, scope string) {
	t.Helper()
	root = t.TempDir()
	scope = filepath.Join(root, "user")
	for _, dir := range []string{
		filepath.Join(root, "outside"),
		filepath.Join(scope, "docs", "sub"),
	} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for name, content := range map[string]string{
		filepath.Join(root, "outside", "secret.txt"): "secret",
		filepath.Join(scope, "notes.txt"):            "hello",
		filepath.Join(scope, "docs", "a.txt"):        "a",
		filepath.Join(scope, "docs", "private.txt"):  "private",
	} {
		if err := os.WriteFile(name, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for link, target := range map[string]string{
		filepath.Join(scope, "docs", "escape"):  filepath.Join("..", "..", "outside", "secret.txt"),
		filepath.Join(scope, "docs", "subLink"): "sub",
		filepath.Join(scope, "link.txt"):        "notes.txt",
		filepath.Join(scope, "toHidden"):        filepath.Join("docs", "private.txt"),
		filepath.Join(scope, "broken"):          "missing.txt",
		filepath.Join(scope, "brokenEscape"):    "/nonexistent/elsewhere",
		filepath.Join(scope, "escape"):          filepath.Join(root, "outside", "secret.txt"),
	} {
		if err := os.Symlink(target, link); err != nil {
			t.Skipf("cannot create symlink: %v", err)
		}
	}
	return root, scope
}

func propertiesStorage(t *testing.T, scope string, perm users.Permissions, followExternal bool, key []byte) *storage.Storage {
	t.Helper()
	db, err := storm.Open(filepath.Join(t.TempDir(), "db"))
	if err != nil {
		t.Fatalf("failed to open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	st, err := bolt.NewStorage(db)
	if err != nil {
		t.Fatalf("failed to get storage: %v", err)
	}
	user := &users.User{
		Username: "u",
		Password: "pw",
		Perm:     perm,
		Rules:    []rules.Rule{{Path: "/docs/private.txt"}},
	}
	if err := st.Users.Save(user); err != nil {
		t.Fatalf("failed to save user: %v", err)
	}
	if err := st.Settings.Save(&settings.Settings{Key: key}); err != nil {
		t.Fatalf("failed to save settings: %v", err)
	}
	st.Users = &customFSUser{
		Store:          st.Users,
		fs:             afero.NewBasePathFs(afero.NewOsFs(), scope),
		followExternal: followExternal,
	}
	return st
}

type propertiesResponse struct {
	Path       string               `json:"path"`
	Name       string               `json:"name"`
	IsDir      bool                 `json:"isDir"`
	IsSymlink  bool                 `json:"isSymlink"`
	Type       string               `json:"type"`
	MIME       string               `json:"mime"`
	Size       int64                `json:"size"`
	SizeOnDisk *int64               `json:"sizeOnDisk"`
	Accessed   *string              `json:"accessed"`
	Changed    *string              `json:"changed"`
	Links      uint64               `json:"links"`
	Symlink    *map[string]any      `json:"symlink"`
	Owner      *map[string]any      `json:"owner"`
	NumDirs    *int                 `json:"numDirs"`
	NumFiles   *int                 `json:"numFiles"`
	Resolution *struct{ Width int } `json:"resolution"`
	Content    *string              `json:"content"`
	Items      *[]map[string]any    `json:"items"`
}

func getProperties(t *testing.T, st *storage.Storage, perm users.Permissions, key []byte, p string) (int, string, propertiesResponse) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, p, http.NoBody)
	req.Header.Set("X-Auth", signToken(t, perm, key))
	rec := httptest.NewRecorder()
	handle(propertiesGetHandler, "", st, &settings.Server{TypeDetectionByHeader: true}).ServeHTTP(rec, req)
	var resp propertiesResponse
	if rec.Code == http.StatusOK {
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("bad JSON %q: %v", rec.Body.String(), err)
		}
	}
	return rec.Code, rec.Body.String(), resp
}

func TestPropertiesOfAFile(t *testing.T) {
	_, scope := propertiesFixture(t)
	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	st := propertiesStorage(t, scope, perm, false, key)

	code, body, resp := getProperties(t, st, perm, key, "/notes.txt")
	if code != http.StatusOK {
		t.Fatalf("status %d: %s", code, body)
	}
	if resp.Name != "notes.txt" || resp.Path != "/notes.txt" || resp.Size != 5 ||
		resp.Type != "text" || resp.MIME != "text/plain" || resp.IsDir || resp.IsSymlink {
		t.Errorf("unexpected properties: %s", body)
	}
	if resp.Content != nil || resp.Items != nil {
		t.Errorf("properties must not carry content or a listing: %s", body)
	}
	if resp.Owner != nil {
		t.Errorf("owner shown to a non-admin: %s", body)
	}
	if runtime.GOOS != "windows" {
		if resp.SizeOnDisk == nil || resp.Accessed == nil || resp.Changed == nil || resp.Links != 1 {
			t.Errorf("missing stat fields: %s", body)
		}
	}
}

func TestPropertiesOwnerOnlyForAdmins(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("no numeric owner on Windows")
	}
	_, scope := propertiesFixture(t)
	key := []byte("test-signing-key")
	perm := users.Permissions{Admin: true}
	st := propertiesStorage(t, scope, perm, false, key)

	code, body, resp := getProperties(t, st, perm, key, "/notes.txt")
	if code != http.StatusOK || resp.Owner == nil {
		t.Fatalf("expected an owner for an admin, got %d: %s", code, body)
	}
	if uid := (*resp.Owner)["uid"].(float64); int(uid) != os.Getuid() {
		t.Errorf("owner uid %v, want %d", uid, os.Getuid())
	}
}

func TestPropertiesOfAFolderCountsWhatTheListingShows(t *testing.T) {
	_, scope := propertiesFixture(t)
	key := []byte("test-signing-key")
	perm := users.Permissions{}
	st := propertiesStorage(t, scope, perm, false, key)

	code, body, resp := getProperties(t, st, perm, key, "/docs/")
	if code != http.StatusOK {
		t.Fatalf("status %d: %s", code, body)
	}
	// a.txt; sub and subLink. Not private.txt (a rule hides it), and not
	// escape (it leaves the scope).
	if !resp.IsDir || resp.NumFiles == nil || *resp.NumFiles != 1 || resp.NumDirs == nil || *resp.NumDirs != 2 {
		t.Errorf("want 1 file and 2 folders: %s", body)
	}
	if resp.SizeOnDisk != nil {
		t.Errorf("a folder has no size on disk of its own: %s", body)
	}

	code, body, resp = getProperties(t, st, perm, key, "/")
	if code != http.StatusOK || resp.Name != "" || resp.Path != "/" || !resp.IsDir {
		t.Errorf("root: status %d: %s", code, body)
	}
}

func TestPropertiesHiddenByARuleIsNotFound(t *testing.T) {
	_, scope := propertiesFixture(t)
	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	st := propertiesStorage(t, scope, perm, false, key)

	if code, body, _ := getProperties(t, st, perm, key, "/docs/private.txt"); code != http.StatusNotFound {
		t.Errorf("hidden item: want 404, got %d: %s", code, body)
	}
}

func TestPropertiesImageResolutionNeedsDownload(t *testing.T) {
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

	for _, download := range []bool{false, true} {
		perm := users.Permissions{Download: download}
		st := propertiesStorage(t, scope, perm, false, key)
		code, body, resp := getProperties(t, st, perm, key, "/pic.png")
		if code != http.StatusOK || resp.Type != "image" || resp.MIME != "image/png" {
			t.Fatalf("status %d: %s", code, body)
		}
		if got := resp.Resolution != nil && resp.Resolution.Width == 3; got != download {
			t.Errorf("download=%v: resolution present=%v: %s", download, got, body)
		}
	}
}

// Security: a link is described without disclosing anything outside the
// scope or hidden by a rule, and never with the text of the link.
func TestPropertiesSymlinks(t *testing.T) {
	root, scope := propertiesFixture(t)
	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	outside := filepath.Join(root, "outside")

	noLeak := func(t *testing.T, body string) {
		t.Helper()
		for _, s := range []string{outside, "secret", "nonexistent", "missing.txt", "private.txt", root} {
			if strings.Contains(body, s) {
				t.Errorf("response discloses %q: %s", s, body)
			}
		}
	}

	t.Run("in scope", func(t *testing.T) {
		st := propertiesStorage(t, scope, perm, false, key)
		code, body, resp := getProperties(t, st, perm, key, "/link.txt")
		if code != http.StatusOK || !resp.IsSymlink || resp.Size != 5 || resp.Name != "link.txt" {
			t.Fatalf("status %d: %s", code, body)
		}
		if resp.Symlink == nil || (*resp.Symlink)["target"] != "/notes.txt" {
			t.Errorf("want target /notes.txt: %s", body)
		}
	})

	t.Run("to a hidden item, hidden like it", func(t *testing.T) {
		st := propertiesStorage(t, scope, perm, false, key)
		code, body, _ := getProperties(t, st, perm, key, "/toHidden")
		if code != http.StatusNotFound {
			t.Fatalf("want 404, got %d: %s", code, body)
		}
		noLeak(t, body)
	})

	t.Run("broken", func(t *testing.T) {
		st := propertiesStorage(t, scope, perm, false, key)
		code, body, resp := getProperties(t, st, perm, key, "/broken")
		if code != http.StatusOK || resp.Type != "invalid_link" ||
			resp.Symlink == nil || (*resp.Symlink)["broken"] != true {
			t.Fatalf("status %d: %s", code, body)
		}
		noLeak(t, body)
	})

	t.Run("escaping, refused by the scoped fs", func(t *testing.T) {
		st := propertiesStorage(t, scope, perm, false, key)
		for _, p := range []string{"/escape", "/docs/escape", "/brokenEscape"} {
			code, body, _ := getProperties(t, st, perm, key, p)
			if code == http.StatusOK {
				t.Errorf("%s: escaping link described: %s", p, body)
			}
			noLeak(t, body)
		}
	})

	t.Run("escaping, followed when enabled", func(t *testing.T) {
		st := propertiesStorage(t, scope, perm, true, key)
		code, body, resp := getProperties(t, st, perm, key, "/escape")
		if code != http.StatusOK || resp.Symlink == nil || (*resp.Symlink)["outsideScope"] != true {
			t.Fatalf("status %d: %s", code, body)
		}
		if _, ok := (*resp.Symlink)["target"]; ok {
			t.Errorf("target of an escaping link disclosed: %s", body)
		}
		noLeak(t, body)
	})
}
