package files

import (
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"

	"github.com/spf13/afero"
)

// land returns the on-disk path an operation on target really reaches, after
// every symbolic link on the way is followed. An existing path resolves as
// filepath.EvalSymlinks resolves it. A path that does not exist yet, such as
// a file about to be created, lands in its nearest existing ancestor, with
// the missing names appended. A dangling symlink is followed to where it
// points, since a write through it creates the file there.
func land(target string) (string, error) {
	var missing []string
	for hops := 0; ; {
		resolved, err := filepath.EvalSymlinks(target)
		if err == nil {
			return filepath.Join(append([]string{resolved}, missing...)...), nil
		}
		if !errors.Is(err, fs.ErrNotExist) {
			return "", err
		}
		if fi, lerr := os.Lstat(target); lerr == nil && fi.Mode()&os.ModeSymlink != 0 {
			hops++
			if hops > maxSymlinkHops {
				return "", os.ErrPermission
			}
			dest, rerr := os.Readlink(target)
			if rerr != nil {
				return "", rerr
			}
			if !filepath.IsAbs(dest) {
				// Relative to the directory that really contains the link,
				// not to its lexical parent: a symlinked ancestor could
				// otherwise move the computed target. The parent resolves,
				// because os.Lstat above went through it.
				base, berr := filepath.EvalSymlinks(filepath.Dir(target))
				if berr != nil {
					return "", berr
				}
				dest = filepath.Join(base, dest)
			}
			target = filepath.Clean(dest)
			continue
		}
		parent := filepath.Dir(target)
		if parent == target {
			return "", err
		}
		missing = append([]string{filepath.Base(target)}, missing...)
		target = parent
	}
}

// under reports whether p is root or inside it. The trailing separator keeps
// a sibling like "/srvother" out of "/srv"; a root that already ends in one,
// such as "/", accepts every path.
func under(p, root string) bool {
	prefix := root
	if !strings.HasSuffix(prefix, string(filepath.Separator)) {
		prefix += string(filepath.Separator)
	}
	return p == root || strings.HasPrefix(p, prefix)
}

// Resolver finds where a path of a user's scope really is: the scope path of
// the file it reaches once symbolic links are followed. The rules match
// scope paths, so a link must be checked against its target too, or a link
// to a hidden file would serve it.
//
// A Resolver caches the folders it resolves, so it belongs to one request;
// it is safe for concurrent use.
type Resolver struct {
	root string // the scope on disk, resolved

	mu   sync.Mutex
	dirs map[string]string
}

// NewResolver returns a Resolver for the scope of fs, a user filesystem built
// by NewFs, or nil when fs is not one or its root is not on disk, in which
// case there is no link to follow.
func NewResolver(fsys afero.Fs) *Resolver {
	base := BasePath(fsys)
	if base == nil {
		return nil
	}
	root, err := filepath.EvalSymlinks(afero.FullBaseFsPath(base, "/"))
	if err != nil {
		return nil
	}
	return &Resolver{root: root, dirs: map[string]string{}}
}

// Resolve returns the scope path that p, a scope path, really reaches.
// inside is false when it reaches outside the scope, which only a server
// following external symlinks allows, and where no rule applies.
func (r *Resolver) Resolve(p string) (real string, inside bool, err error) {
	reached, err := r.reach(path.Clean("/" + p))
	if err != nil {
		return "", false, err
	}
	if !under(reached, r.root) {
		return "", false, nil
	}
	rel, err := filepath.Rel(r.root, reached)
	if err != nil {
		return "", false, err
	}
	if rel == "." {
		return "/", true, nil
	}
	return "/" + filepath.ToSlash(rel), true, nil
}

// reach is land for a clean scope path, with the folder above it cached, so
// that checking every item of a listing costs one Lstat each.
func (r *Resolver) reach(p string) (string, error) {
	if p == "/" {
		return r.root, nil
	}
	parent, err := r.folder(path.Dir(p))
	if err != nil {
		return "", err
	}
	full := filepath.Join(parent, path.Base(p))
	fi, err := os.Lstat(full)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		// Nothing there yet; parent is where it would be made.
		return full, nil
	case err != nil:
		return "", err
	case fi.Mode()&os.ModeSymlink != 0:
		return land(full)
	default:
		return full, nil
	}
}

func (r *Resolver) folder(p string) (string, error) {
	r.mu.Lock()
	reached, ok := r.dirs[p]
	r.mu.Unlock()
	if ok {
		return reached, nil
	}
	reached, err := r.reach(p)
	if err != nil {
		return "", err
	}
	r.mu.Lock()
	r.dirs[p] = reached
	r.mu.Unlock()
	return reached, nil
}
