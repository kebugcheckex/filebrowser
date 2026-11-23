package files

import (
	"context"
	"crypto/rand"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/spf13/afero"
)

func walkDirSize(t *testing.T, fs afero.Fs, p string) DirSize {
	t.Helper()
	w, err := NewDirSizeWalker(fs, p, allowAllChecker{})
	if err != nil {
		t.Fatal(err)
	}
	defer w.Close()
	if err := w.Walk(context.Background()); err != nil {
		t.Fatal(err)
	}
	return w.Snapshot()
}

func TestDirSizeCountsHardLinksOnceOnDisk(t *testing.T) {
	dir := t.TempDir()
	data := make([]byte, 64*1024)
	if _, err := rand.Read(data); err != nil {
		t.Fatal(err)
	}
	a := filepath.Join(dir, "a")
	if err := os.WriteFile(a, data, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Link(a, filepath.Join(dir, "b")); err != nil {
		t.Skipf("cannot create a hard link: %v", err)
	}

	got := walkDirSize(t, NewFs(afero.NewOsFs(), dir, false), "/")
	if got.Files != 2 || got.Size != 2*int64(len(data)) {
		t.Errorf("got %+v, want two files of %d bytes each", got, len(data))
	}

	rootInfo, _ := os.Lstat(dir)
	fileInfo, _ := os.Lstat(a)
	rootUse, ok := diskID(rootInfo)
	if !ok {
		if got.SizeOnDisk != nil {
			t.Errorf("size on disk reported where the platform does not say: %d", *got.SizeOnDisk)
		}
		return
	}
	fileUse, _ := diskID(fileInfo)
	want := (rootUse.blocks + fileUse.blocks) * 512
	if got.SizeOnDisk == nil || *got.SizeOnDisk != want {
		t.Errorf("size on disk %v, want %d, the file counted once", got.SizeOnDisk, want)
	}
}

func TestDirSizeWithoutDiskInformation(t *testing.T) {
	fs := afero.NewMemMapFs()
	if err := afero.WriteFile(fs, "/d/a.txt", []byte("abc"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := afero.WriteFile(fs, "/d/e/b.txt", []byte("de"), 0o644); err != nil {
		t.Fatal(err)
	}
	got := walkDirSize(t, fs, "/d")
	if got.Files != 2 || got.Dirs != 1 || got.Size != 5 || got.SizeOnDisk != nil {
		t.Errorf("got %+v, want 2 files, 1 folder, 5 bytes and no size on disk", got)
	}
}

func TestDirSizeStopsWhenCanceled(t *testing.T) {
	fs := afero.NewMemMapFs()
	if err := afero.WriteFile(fs, "/d/a.txt", []byte("abc"), 0o644); err != nil {
		t.Fatal(err)
	}
	w, err := NewDirSizeWalker(fs, "/d", allowAllChecker{})
	if err != nil {
		t.Fatal(err)
	}
	defer w.Close()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := w.Walk(ctx); !errors.Is(err, context.Canceled) {
		t.Errorf("Walk returned %v, want context.Canceled", err)
	}
}

func TestDirSizeCountsUnreadableFolders(t *testing.T) {
	if runtime.GOOS == "windows" || os.Geteuid() == 0 {
		t.Skip("needs a folder the user cannot read")
	}
	dir := t.TempDir()
	locked := filepath.Join(dir, "locked")
	if err := os.MkdirAll(locked, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(locked, "x"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "y"), []byte("yy"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(locked, 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(locked, 0o755) })

	got := walkDirSize(t, NewFs(afero.NewOsFs(), dir, false), "/")
	if got.Errors != 1 || got.Dirs != 1 || got.Files != 1 || got.Size != 2 {
		t.Errorf("got %+v, want the locked folder counted with one error", got)
	}
}
