package files

import (
	"context"
	"errors"
	"io"
	"os"
	"path"
	"sync"

	"github.com/spf13/afero"

	fberrors "github.com/filebrowser/filebrowser/v2/errors"
	"github.com/filebrowser/filebrowser/v2/rules"
)

// DirSize is the running total of a folder walk.
type DirSize struct {
	// Files counts everything that is not a folder, links included.
	Files int64 `json:"files"`
	// Dirs counts the folders below the one walked.
	Dirs int64 `json:"dirs"`
	// Size is the apparent size of the files. Every hard link counts, as in
	// Explorer.
	Size int64 `json:"size"`
	// SizeOnDisk is the space taken, folders included, with hard links
	// counted once, as du does. Nil where the platform does not say.
	SizeOnDisk *int64 `json:"sizeOnDisk,omitempty"`
	// Errors counts the folders that could not be read.
	Errors int64 `json:"errors,omitempty"`
	// Approx is set when there were too many hard links to remember them
	// all, so some may be counted twice in SizeOnDisk.
	Approx bool `json:"approx,omitempty"`
}

// The batch read from a folder at a time, so that a folder with millions of
// entries does not have to fit in memory.
const dirSizeBatch = 1024

// The hard links remembered to count each once. Past it, the total on disk
// is approximate.
const maxHardLinks = 1_000_000

// DirSizeWalker adds up the sizes below a folder. It never follows a
// symbolic link below the folder: a link counts as itself, as in du, which
// rules out cycles, counting a file twice, and leaving the scope. It counts
// what the listing shows: what the rules hide is neither counted nor walked,
// and neither is a link the scoped fs refuses, so a total does not reveal an
// item the user cannot see.
type DirSizeWalker struct {
	fs      afero.Fs
	checker rules.Checker
	path    string
	root    afero.File

	mu     sync.Mutex
	total  DirSize
	onDisk int64
	known  bool // whether any entry told its blocks

	seen map[[2]uint64]struct{}
}

// NewDirSizeWalker opens the folder at p for a walk. The folder may be
// reached through a link, as the listing allows; nothing below it is. The
// errors are those of opening it, before anything is counted: a path the
// rules hide does not exist, and one that is not a folder is invalid. The
// caller must Close the walker.
func NewDirSizeWalker(fs afero.Fs, p string, checker rules.Checker) (*DirSizeWalker, error) {
	if p == "" {
		p = "/"
	}
	if !checker.Check(p) {
		return nil, os.ErrNotExist
	}
	info, err := fs.Stat(p)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, fberrors.ErrInvalidRequestParams
	}
	root, err := fs.Open(p)
	if err != nil {
		return nil, err
	}
	w := &DirSizeWalker{
		fs:      fs,
		checker: checker,
		path:    p,
		root:    root,
		seen:    map[[2]uint64]struct{}{},
	}
	w.addDisk(info)
	return w, nil
}

// Close releases the folder opened for the walk.
func (w *DirSizeWalker) Close() error {
	return w.root.Close()
}

// Snapshot returns the totals so far. It is safe to call during Walk.
func (w *DirSizeWalker) Snapshot() DirSize {
	w.mu.Lock()
	defer w.mu.Unlock()
	snap := w.total
	if w.known {
		onDisk := w.onDisk
		snap.SizeOnDisk = &onDisk
	}
	return snap
}

// Walk adds up the folder. It returns an error only when ctx ends; a
// folder below it that cannot be read is counted in Errors, and so is the
// folder itself if reading it fails part way.
func (w *DirSizeWalker) Walk(ctx context.Context) error {
	// Depth first, with the folders still to read on a stack rather than
	// open, so a deep tree does not hold a descriptor per level.
	pending, err := w.readDir(ctx, w.root, w.path)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		w.failed()
	}
	for len(pending) > 0 {
		if err := ctx.Err(); err != nil {
			return err
		}
		dir := pending[len(pending)-1]
		pending = pending[:len(pending)-1]
		subdirs, err := w.readPath(ctx, dir)
		if err != nil {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			w.failed()
		}
		pending = append(pending, subdirs...)
	}
	return nil
}

func (w *DirSizeWalker) failed() {
	w.mu.Lock()
	w.total.Errors++
	w.mu.Unlock()
}

func (w *DirSizeWalker) readPath(ctx context.Context, dir string) ([]string, error) {
	f, err := w.fs.Open(dir)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return w.readDir(ctx, f, dir)
}

// readDir counts the entries of the open folder dir and returns its
// subfolders. On an error, what was read before it is kept.
func (w *DirSizeWalker) readDir(ctx context.Context, f afero.File, dir string) ([]string, error) {
	var subdirs []string
	for {
		if err := ctx.Err(); err != nil {
			return subdirs, err
		}
		entries, err := f.Readdir(dirSizeBatch)
		for _, entry := range entries {
			child := path.Join(dir, entry.Name())
			if !w.checker.Check(child) || w.leavesScope(entry, child) {
				continue
			}
			if entry.IsDir() {
				subdirs = append(subdirs, child)
			}
			w.add(entry)
		}
		if errors.Is(err, io.EOF) || (err == nil && len(entries) == 0) {
			return subdirs, nil
		}
		if err != nil {
			return subdirs, err
		}
	}
}

// leavesScope reports whether entry is a link the scoped fs refuses to
// follow. The listing leaves such links out, so the totals do too, though
// they count a link as itself and never as its target.
func (w *DirSizeWalker) leavesScope(entry os.FileInfo, p string) bool {
	if !IsSymlink(entry.Mode()) {
		return false
	}
	_, err := w.fs.Stat(p)
	return errors.Is(err, os.ErrPermission)
}

// add counts one entry, which comes from a lstat: a link is not followed.
func (w *DirSizeWalker) add(entry os.FileInfo) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if entry.IsDir() {
		w.total.Dirs++
	} else {
		w.total.Files++
		w.total.Size += entry.Size()
	}
	w.addDiskLocked(entry)
}

func (w *DirSizeWalker) addDisk(entry os.FileInfo) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.addDiskLocked(entry)
}

func (w *DirSizeWalker) addDiskLocked(entry os.FileInfo) {
	use, ok := diskID(entry)
	if !ok {
		return
	}
	w.known = true
	if use.links > 1 && !entry.IsDir() {
		key := [2]uint64{use.dev, use.ino}
		if _, dup := w.seen[key]; dup {
			return
		}
		if len(w.seen) < maxHardLinks {
			w.seen[key] = struct{}{}
		} else {
			w.total.Approx = true
		}
	}
	w.onDisk += use.blocks * 512
}
