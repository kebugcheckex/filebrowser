package fileutils

import (
	"errors"
	"io/fs"
	"os"
	"path"
	"syscall"
	"testing"

	"github.com/spf13/afero"
)

// renameFs is a temporary folder on disk whose renames fail with renameErr, and whose writes
// to failPath fail, to drive MoveFile down its copy fallback.
type renameFs struct {
	afero.Fs
	renameErr error
	failPath  string
}

func (f *renameFs) Rename(oldname, newname string) error {
	return &os.LinkError{Op: "rename", Old: oldname, New: newname, Err: f.renameErr}
}

func (f *renameFs) OpenFile(name string, flag int, perm os.FileMode) (afero.File, error) {
	if name == f.failPath && flag&os.O_CREATE != 0 {
		return nil, &os.PathError{Op: "open", Path: name, Err: syscall.ENOSPC}
	}
	return f.Fs.OpenFile(name, flag, perm)
}

func newRenameFs(t *testing.T, renameErr error, files map[string]string) *renameFs {
	t.Helper()
	afs := &renameFs{
		Fs:        afero.NewBasePathFs(afero.NewOsFs(), t.TempDir()),
		renameErr: renameErr,
	}
	for name, content := range files {
		if err := afs.MkdirAll(path.Dir(name), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := afero.WriteFile(afs, name, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return afs
}

func move(afs afero.Fs, src, dst string) error {
	return MoveFile(afs, src, dst, 0o644, 0o755)
}

func wantContent(t *testing.T, afs afero.Fs, name, want string) {
	t.Helper()
	got, err := afero.ReadFile(afs, name)
	if err != nil {
		t.Fatalf("read %s: %v", name, err)
	}
	if string(got) != want {
		t.Fatalf("%s = %q, want %q", name, got, want)
	}
}

func wantMissing(t *testing.T, afs afero.Fs, name string) {
	t.Helper()
	if _, err := afs.Stat(name); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("%s should not exist, stat error: %v", name, err)
	}
}

func TestMoveFileCopiesAcrossDevices(t *testing.T) {
	afs := newRenameFs(t, syscall.EXDEV, map[string]string{
		"/src/a.txt":     "a",
		"/src/sub/b.txt": "b",
	})

	if err := move(afs, "/src", "/dst"); err != nil {
		t.Fatal(err)
	}

	wantContent(t, afs, "/dst/a.txt", "a")
	wantContent(t, afs, "/dst/sub/b.txt", "b")
	wantMissing(t, afs, "/src")
}

func TestMoveFileRemovesPartialCopyOfNewFolder(t *testing.T) {
	afs := newRenameFs(t, syscall.EXDEV, map[string]string{
		"/src/a.txt":     "a",
		"/src/sub/b.txt": "b",
	})
	afs.failPath = "/dst/sub/b.txt"

	if err := move(afs, "/src", "/dst"); err == nil {
		t.Fatal("move should fail")
	}

	// The partial copy is gone with everything in it, and the source stays.
	wantMissing(t, afs, "/dst")
	wantContent(t, afs, "/src/a.txt", "a")
	wantContent(t, afs, "/src/sub/b.txt", "b")
}

func TestMoveFileKeepsExistingFolderWhenMergeFails(t *testing.T) {
	afs := newRenameFs(t, syscall.EXDEV, map[string]string{
		"/src/a.txt": "a",
		"/src/b.txt": "b",
		"/dst/c.txt": "c",
	})
	afs.failPath = "/dst/b.txt"

	if err := move(afs, "/src", "/dst"); err == nil {
		t.Fatal("move should fail")
	}

	wantContent(t, afs, "/dst/c.txt", "c")
	wantContent(t, afs, "/src/a.txt", "a")
	wantContent(t, afs, "/src/b.txt", "b")
}

func TestMoveFileMergesIntoFolderThatIsNotEmpty(t *testing.T) {
	afs := newRenameFs(t, syscall.ENOTEMPTY, map[string]string{
		"/src/a.txt": "new",
		"/dst/a.txt": "old",
		"/dst/c.txt": "c",
	})

	if err := move(afs, "/src", "/dst"); err != nil {
		t.Fatal(err)
	}

	wantContent(t, afs, "/dst/a.txt", "new")
	wantContent(t, afs, "/dst/c.txt", "c")
	wantMissing(t, afs, "/src")
}

func TestMoveFileReturnsOtherRenameErrors(t *testing.T) {
	tests := map[string]struct {
		renameErr error
		files     map[string]string
		src, dst  string
	}{
		"permission denied": {
			renameErr: syscall.EACCES,
			files:     map[string]string{"/src.txt": "src"},
			src:       "/src.txt",
			dst:       "/dst.txt",
		},
		"folder onto a file": {
			renameErr: syscall.ENOTDIR,
			files: map[string]string{
				"/src/a.txt": "a",
				"/dst":       "dst",
			},
			src: "/src",
			dst: "/dst",
		},
		"file onto a folder": {
			renameErr: syscall.EISDIR,
			files: map[string]string{
				"/src.txt":   "src",
				"/dst/c.txt": "c",
			},
			src: "/src.txt",
			dst: "/dst",
		},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			afs := newRenameFs(t, tt.renameErr, tt.files)

			err := move(afs, tt.src, tt.dst)
			if !errors.Is(err, tt.renameErr) {
				t.Fatalf("error = %v, want %v", err, tt.renameErr)
			}

			// Nothing was copied or removed.
			for name, content := range tt.files {
				wantContent(t, afs, name, content)
			}
			if tt.dst == "/dst.txt" {
				wantMissing(t, afs, tt.dst)
			}
		})
	}
}
