package fbhttp

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/asdine/storm/v3"
	"github.com/spf13/afero"

	"github.com/filebrowser/filebrowser/v2/diskcache"
	"github.com/filebrowser/filebrowser/v2/rules"
	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/share"
	"github.com/filebrowser/filebrowser/v2/storage"
	"github.com/filebrowser/filebrowser/v2/storage/bolt"
	"github.com/filebrowser/filebrowser/v2/users"
)

// Regression for the rule bypass through symbolic links: the rules matched
// only the path asked for, so a link inside the scope to a file a rule hides
// served the file. They must match where the link leads too.

// ruleLinkFixture lays out, under a temp root:
//
//	root/outside/far.txt              "far", out of the scope
//	root/user/public.txt              "public"
//	root/user/private/secret.txt      "top secret", hidden by the rule /private
//	root/user/.env                    "dotfile"
//	root/user/toPublic   -> public.txt
//	root/user/toSecret   -> private/secret.txt
//	root/user/chain      -> toSecret
//	root/user/toPrivate  -> private
//	root/user/toEnv      -> .env
//	root/user/docs/up    -> ../private
//	root/user/docs/hidden/note.txt    "hidden note", hidden by /docs/hidden
//	root/user/docs/toNote -> hidden/note.txt
//	root/user/external   -> root/outside/far.txt
func ruleLinkFixture(t *testing.T) (scope string) {
	t.Helper()
	root := t.TempDir()
	scope = filepath.Join(root, "user")
	for _, dir := range []string{
		filepath.Join(root, "outside"),
		filepath.Join(scope, "private"),
		filepath.Join(scope, "docs", "hidden"),
	} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for name, content := range map[string]string{
		filepath.Join(root, "outside", "far.txt"):          "far",
		filepath.Join(scope, "public.txt"):                 "public",
		filepath.Join(scope, "private", "secret.txt"):      "top secret",
		filepath.Join(scope, ".env"):                       "dotfile",
		filepath.Join(scope, "docs", "hidden", "note.txt"): "hidden note",
	} {
		if err := os.WriteFile(name, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for link, target := range map[string]string{
		filepath.Join(scope, "toPublic"):       "public.txt",
		filepath.Join(scope, "toSecret"):       filepath.Join("private", "secret.txt"),
		filepath.Join(scope, "chain"):          "toSecret",
		filepath.Join(scope, "toPrivate"):      "private",
		filepath.Join(scope, "toEnv"):          ".env",
		filepath.Join(scope, "docs", "up"):     filepath.Join("..", "private"),
		filepath.Join(scope, "docs", "toNote"): filepath.Join("hidden", "note.txt"),
		filepath.Join(scope, "external"):       filepath.Join(root, "outside", "far.txt"),
	} {
		if err := os.Symlink(target, link); err != nil {
			t.Skipf("cannot create symlink: %v", err)
		}
	}
	return scope
}

var ruleLinkRules = []rules.Rule{{Path: "/private"}, {Path: "/docs/hidden"}}

func ruleLinkStorage(t *testing.T, scope string, user users.User, followExternal bool, key []byte) *storage.Storage {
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
	user.Username = "u"
	user.Password = "pw"
	if err := st.Users.Save(&user); err != nil {
		t.Fatalf("failed to save user: %v", err)
	}
	if err := st.Settings.Save(&settings.Settings{Key: key}); err != nil {
		t.Fatalf("failed to save settings: %v", err)
	}
	if err := st.Share.Save(&share.Link{Hash: "h", UserID: 1, Path: "/docs"}); err != nil {
		t.Fatalf("failed to save share: %v", err)
	}
	st.Users = &customFSUser{
		Store:          st.Users,
		fs:             afero.NewBasePathFs(afero.NewOsFs(), scope),
		followExternal: followExternal,
	}
	return st
}

func serveAs(t *testing.T, st *storage.Storage, perm users.Permissions, key []byte, fn handleFunc, method, target string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, "http://localhost/", http.NoBody)
	u, err := url.Parse(target)
	if err != nil {
		t.Fatal(err)
	}
	req.URL = u
	req.Header.Set("X-Auth", signToken(t, perm, key))
	rec := httptest.NewRecorder()
	handle(fn, "", st, &settings.Server{}).ServeHTTP(rec, req)
	return rec
}

func TestRulesApplyToLinkTargets(t *testing.T) {
	scope := ruleLinkFixture(t)
	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true, Create: true, Modify: true}
	st := ruleLinkStorage(t, scope, users.User{Perm: perm, Rules: ruleLinkRules}, false, key)

	noLeak := func(t *testing.T, body string) {
		t.Helper()
		for _, s := range []string{"top secret", "hidden note"} {
			if strings.Contains(body, s) {
				t.Errorf("response discloses %q: %s", s, body)
			}
		}
	}

	t.Run("download", func(t *testing.T) {
		for _, p := range []string{
			"/private/secret.txt", // the rule itself
			"/toSecret",           // a link to a hidden file
			"/chain",              // a link to that link
			"/toPrivate",          // a link to a hidden folder, as an archive
			"/toPrivate/secret.txt",
			"/docs/up/secret.txt", // a relative link from a subfolder
			"/docs/toNote",
		} {
			rec := serveAs(t, st, perm, key, rawHandler, http.MethodGet, p)
			if rec.Code != http.StatusForbidden {
				t.Errorf("%s: want 403, got %d", p, rec.Code)
			}
			noLeak(t, rec.Body.String())
		}
		if rec := serveAs(t, st, perm, key, rawHandler, http.MethodGet, "/toPublic"); rec.Code != http.StatusOK || rec.Body.String() != "public" {
			t.Errorf("/toPublic: want 200 public, got %d %q", rec.Code, rec.Body.String())
		}
	})

	t.Run("listing", func(t *testing.T) {
		rec := serveAs(t, st, perm, key, resourceGetHandler, http.MethodGet, "/")
		if rec.Code != http.StatusOK {
			t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
		}
		body := rec.Body.String()
		for _, hidden := range []string{`"toSecret"`, `"chain"`, `"toPrivate"`, `"private"`} {
			if strings.Contains(body, hidden) {
				t.Errorf("listing shows %s: %s", hidden, body)
			}
		}
		for _, shown := range []string{`"toPublic"`, `"public.txt"`, `"toEnv"`, `"docs"`} {
			if !strings.Contains(body, shown) {
				t.Errorf("listing misses %s: %s", shown, body)
			}
		}

		rec = serveAs(t, st, perm, key, resourceGetHandler, http.MethodGet, "/toPrivate/")
		if rec.Code != http.StatusForbidden {
			t.Errorf("listing a linked hidden folder: want 403, got %d", rec.Code)
		}
		noLeak(t, rec.Body.String())
	})

	t.Run("search", func(t *testing.T) {
		rec := serveAs(t, st, perm, key, searchHandler, http.MethodGet, "/?query=to")
		if rec.Code != http.StatusOK {
			t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
		}
		body := rec.Body.String()
		for _, hidden := range []string{"toSecret", "chain", "toPrivate", "toNote"} {
			if strings.Contains(body, hidden) {
				t.Errorf("search finds %s: %s", hidden, body)
			}
		}
		if !strings.Contains(body, "toPublic") {
			t.Errorf("search misses toPublic: %s", body)
		}
	})

	t.Run("upload into a linked hidden folder", func(t *testing.T) {
		for _, p := range []string{"/toPrivate/new.txt", "/docs/up/new.txt"} {
			req := httptest.NewRequest(http.MethodPost, p, strings.NewReader("planted"))
			req.URL.Path = p
			req.Header.Set("X-Auth", signToken(t, perm, key))
			rec := httptest.NewRecorder()
			handle(resourcePostHandler(diskcache.NewNoOp()), "", st, &settings.Server{}).ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Errorf("%s: want 403, got %d", p, rec.Code)
			}
		}
		if _, err := os.Stat(filepath.Join(scope, "private", "new.txt")); err == nil {
			t.Error("a file was created in the hidden folder")
		}
	})

	t.Run("copy out of a link", func(t *testing.T) {
		target := "/toSecret?action=copy&destination=" + url.QueryEscape("/copied.txt")
		rec := serveAs(t, st, perm, key, resourcePatchHandler(diskcache.NewNoOp()), http.MethodPatch, target)
		if rec.Code != http.StatusForbidden {
			t.Errorf("want 403, got %d", rec.Code)
		}
		if _, err := os.Stat(filepath.Join(scope, "copied.txt")); err == nil {
			t.Error("the hidden file was copied")
		}
	})
}

func TestHiddenDotfilesThroughLinks(t *testing.T) {
	scope := ruleLinkFixture(t)
	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	st := ruleLinkStorage(t, scope, users.User{Perm: perm, HideDotfiles: true}, false, key)

	rec := serveAs(t, st, perm, key, rawHandler, http.MethodGet, "/toEnv")
	if rec.Code != http.StatusForbidden || strings.Contains(rec.Body.String(), "dotfile") {
		t.Errorf("want 403, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = serveAs(t, st, perm, key, resourceGetHandler, http.MethodGet, "/")
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), `"toEnv"`) {
		t.Errorf("listing shows toEnv: %d %s", rec.Code, rec.Body.String())
	}
}

// Links keep working as before where no rule hides anything, and where they
// lead out of the scope, which only --followExternalSymlinks allows and no
// rule describes.
func TestLinksWithoutHidingRules(t *testing.T) {
	scope := ruleLinkFixture(t)
	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}

	st := ruleLinkStorage(t, scope, users.User{Perm: perm}, false, key)
	for p, want := range map[string]string{"/toSecret": "top secret", "/chain": "top secret", "/toEnv": "dotfile"} {
		if rec := serveAs(t, st, perm, key, rawHandler, http.MethodGet, p); rec.Code != http.StatusOK || rec.Body.String() != want {
			t.Errorf("%s: want 200 %q, got %d %q", p, want, rec.Code, rec.Body.String())
		}
	}

	st = ruleLinkStorage(t, scope, users.User{Perm: perm, Rules: ruleLinkRules}, true, key)
	if rec := serveAs(t, st, perm, key, rawHandler, http.MethodGet, "/external"); rec.Code != http.StatusOK || rec.Body.String() != "far" {
		t.Errorf("/external: want 200 far, got %d %q", rec.Code, rec.Body.String())
	}
	if rec := serveAs(t, st, perm, key, rawHandler, http.MethodGet, "/toSecret"); rec.Code != http.StatusForbidden {
		t.Errorf("/toSecret, following external links: want 403, got %d", rec.Code)
	}
}

// A public share is rebased onto its folder, but the rules, and where a link
// leads, are still judged in the owner's scope.
func TestPublicShareRulesApplyToLinkTargets(t *testing.T) {
	scope := ruleLinkFixture(t)
	key := []byte("test-signing-key")
	perm := users.Permissions{Share: true, Download: true}
	st := ruleLinkStorage(t, scope, users.User{Perm: perm, Rules: ruleLinkRules}, false, key)

	public := func(fn handleFunc, p string) *httptest.ResponseRecorder {
		req := newHTTPRequest(t, func(r *http.Request) { r.URL.Path = p })
		rec := httptest.NewRecorder()
		handle(fn, "", st, &settings.Server{}).ServeHTTP(rec, req)
		return rec
	}

	for _, p := range []string{"h/hidden/note.txt", "h/toNote"} {
		rec := public(publicDlHandler, p)
		if rec.Code != http.StatusForbidden || strings.Contains(rec.Body.String(), "hidden note") {
			t.Errorf("%s: want 403, got %d: %s", p, rec.Code, rec.Body.String())
		}
	}
	rec := public(publicShareHandler, "h/")
	if rec.Code != http.StatusOK {
		t.Fatalf("share listing: status %d: %s", rec.Code, rec.Body.String())
	}
	if body := rec.Body.String(); strings.Contains(body, `"toNote"`) || strings.Contains(body, `"hidden"`) {
		t.Errorf("share listing shows a hidden item: %s", body)
	}
}
