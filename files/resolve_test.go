package files

import (
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/spf13/afero"
)

// resolveFixture lays out, under a temp root reached through a symlink (so
// the scope itself must be resolved too):
//
//	real/outside/far.txt
//	real/user/a.txt
//	real/user/dir/b.txt
//	real/user/toA      -> a.txt
//	real/user/chain    -> toA
//	real/user/toDir    -> dir
//	real/user/dir/up   -> ../dir
//	real/user/dangling -> dir/later.txt (does not exist yet)
//	real/user/far      -> real/outside/far.txt
//	real/user/loop1    -> loop2 -> loop1
//	scope              -> real/user
func resolveFixture(t *testing.T) (scope string) {
	t.Helper()
	root := t.TempDir()
	user := filepath.Join(root, "real", "user")
	outside := filepath.Join(root, "real", "outside")
	for _, dir := range []string{filepath.Join(user, "dir"), outside} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for _, f := range []string{filepath.Join(user, "a.txt"), filepath.Join(user, "dir", "b.txt"), filepath.Join(outside, "far.txt")} {
		if err := os.WriteFile(f, nil, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	scope = filepath.Join(root, "scope")
	for link, target := range map[string]string{
		filepath.Join(user, "toA"):       "a.txt",
		filepath.Join(user, "chain"):     "toA",
		filepath.Join(user, "toDir"):     "dir",
		filepath.Join(user, "dir", "up"): filepath.Join("..", "dir"),
		filepath.Join(user, "dangling"):  filepath.Join("dir", "later.txt"),
		filepath.Join(user, "far"):       filepath.Join(outside, "far.txt"),
		filepath.Join(user, "loop1"):     "loop2",
		filepath.Join(user, "loop2"):     "loop1",
		scope:                            user,
	} {
		if err := os.Symlink(target, link); err != nil {
			t.Skipf("cannot create symlink: %v", err)
		}
	}
	return scope
}

func TestResolverFollowsLinks(t *testing.T) {
	scope := resolveFixture(t)
	for _, fsys := range []afero.Fs{
		NewFs(afero.NewOsFs(), scope, false),
		NewFs(afero.NewOsFs(), scope, true),
	} {
		r := NewResolver(fsys)
		if r == nil {
			t.Fatal("no resolver for an on-disk scope")
		}
		for p, want := range map[string]string{
			"/":                  "/",
			"":                   "/",
			"/a.txt":             "/a.txt",
			"/missing":           "/missing",
			"/toA":               "/a.txt",
			"/chain":             "/a.txt",
			"/toDir":             "/dir",
			"/toDir/b.txt":       "/dir/b.txt",
			"/toDir/new.txt":     "/dir/new.txt", // to be created there
			"/toDir/up/up/b.txt": "/dir/b.txt",
			"/toDir/x/y":         "/dir/x/y",
			"/dangling":          "/dir/later.txt",
			"/dir/../toA":        "/a.txt",
			"/../../toA":         "/a.txt", // cannot climb out lexically
		} {
			got, inside, err := r.Resolve(p)
			if err != nil || !inside || got != want {
				t.Errorf("%q: got %q, %v, %v; want %q inside", p, got, inside, err, want)
			}
		}

		if got, inside, err := r.Resolve("/far"); err != nil || inside {
			t.Errorf("/far: got %q, %v, %v; want outside", got, inside, err)
		}
		if _, _, err := r.Resolve("/loop1"); err == nil {
			t.Error("/loop1: want an error for a link loop")
		}
	}
}

func TestResolverIsSafeForConcurrentUse(t *testing.T) {
	scope := resolveFixture(t)
	r := NewResolver(NewFs(afero.NewOsFs(), scope, false))
	var wg sync.WaitGroup
	for range 16 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for _, p := range []string{"/toDir/b.txt", "/dir/b.txt", "/toA"} {
				if _, _, err := r.Resolve(p); err != nil {
					t.Error(err)
				}
			}
		}()
	}
	wg.Wait()
}

func TestNoResolverWithoutADisk(t *testing.T) {
	if r := NewResolver(afero.NewMemMapFs()); r != nil {
		t.Error("want no resolver for a filesystem not on disk")
	}
	if r := NewResolver(NewFs(afero.NewOsFs(), filepath.Join(t.TempDir(), "gone"), false)); r != nil {
		t.Error("want no resolver for a scope that does not exist")
	}
}
