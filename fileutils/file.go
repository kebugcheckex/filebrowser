package fileutils

import (
	"errors"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"

	"github.com/spf13/afero"
)

// MoveFile moves file from src to dst.
//
// It renames src when it can. It falls back to copying src and then removing
// it only when the rename cannot work: src and dst are on different volumes,
// or both are folders and dst is not empty, which merges src into dst as a
// copy with override would. Any other rename error, such as a permission
// error or a folder onto a file, is returned as it is.
//
// If the copy fails, src is left in place. A dst that did not exist before is
// removed with everything copied into it so far; one that did exist is left
// alone, so a failed move never deletes data that was there before.
func MoveFile(afs afero.Fs, src, dst string, fileMode, dirMode fs.FileMode) error {
	renameErr := afs.Rename(src, dst)
	if renameErr == nil {
		return nil
	}
	if !isCrossDevice(renameErr) && !isFolderMerge(afs, src, dst) {
		return renameErr
	}

	_, _, statErr := lstat(afs, dst)
	created := errors.Is(statErr, fs.ErrNotExist)

	if err := Copy(afs, src, dst, fileMode, dirMode); err != nil {
		if created {
			_ = afs.RemoveAll(dst)
		}
		return err
	}
	return afs.RemoveAll(src)
}

// isFolderMerge reports whether src and dst are two different folders that
// both exist, which a rename refuses to replace when dst is not empty.
func isFolderMerge(afs afero.Fs, src, dst string) bool {
	srcInfo, err := afs.Stat(src)
	if err != nil || !srcInfo.IsDir() {
		return false
	}
	dstInfo, err := afs.Stat(dst)
	if err != nil || !dstInfo.IsDir() {
		return false
	}
	// A rename that only changes the case of a name on a case-insensitive
	// volume names the same folder twice. Copying it into itself would never
	// end.
	return !os.SameFile(srcInfo, dstInfo)
}

// lstat stats name without following a symbolic link when afs can.
func lstat(afs afero.Fs, name string) (os.FileInfo, bool, error) {
	if lstater, ok := afs.(afero.Lstater); ok {
		return lstater.LstatIfPossible(name)
	}
	info, err := afs.Stat(name)
	return info, false, err
}

// CopyFile copies a file from source to dest and returns
// an error if any.
func CopyFile(afs afero.Fs, source, dest string, fileMode, dirMode fs.FileMode) error {
	// Open the source file.
	src, err := afs.Open(source)
	if err != nil {
		return err
	}
	defer src.Close()

	// Makes the directory needed to create the dst
	// file.
	err = afs.MkdirAll(filepath.Dir(dest), dirMode)
	if err != nil {
		return err
	}

	// Create the destination file.
	dst, err := afs.OpenFile(dest, os.O_RDWR|os.O_CREATE|os.O_TRUNC, fileMode)
	if err != nil {
		return err
	}
	defer dst.Close()

	// Copy the contents of the file.
	_, err = io.Copy(dst, src)
	if err != nil {
		return err
	}

	// Copy the mode
	info, err := afs.Stat(source)
	if err != nil {
		return err
	}
	err = afs.Chmod(dest, info.Mode())
	if err != nil {
		return err
	}

	return nil
}

// CommonPrefix returns common directory path of provided files
func CommonPrefix(sep byte, paths ...string) string {
	// Handle special cases.
	switch len(paths) {
	case 0:
		return ""
	case 1:
		return path.Clean(paths[0])
	}

	// Note, we treat string as []byte, not []rune as is often
	// done in Go. (And sep as byte, not rune). This is because
	// most/all supported OS' treat paths as string of non-zero
	// bytes. A filename may be displayed as a sequence of Unicode
	// runes (typically encoded as UTF-8) but paths are
	// not required to be valid UTF-8 or in any normalized form
	// (e.g. "é" (U+00C9) and "é" (U+0065,U+0301) are different
	// file names.
	c := []byte(path.Clean(paths[0]))

	// We add a trailing sep to handle the case where the
	// common prefix directory is included in the path list
	// (e.g. /home/user1, /home/user1/foo, /home/user1/bar).
	// path.Clean will have cleaned off trailing / separators with
	// the exception of the root directory, "/" (in which case we
	// make it "//", but this will get fixed up to "/" below).
	c = append(c, sep)

	// Ignore the first path since it's already in c
	for _, v := range paths[1:] {
		// Clean up each path before testing it
		v = path.Clean(v) + string(sep)

		// Find the first non-common byte and truncate c
		if len(v) < len(c) {
			c = c[:len(v)]
		}
		for i := 0; i < len(c); i++ {
			if v[i] != c[i] {
				c = c[:i]
				break
			}
		}
	}

	// Remove trailing non-separator characters and the final separator
	for i := len(c) - 1; i >= 0; i-- {
		if c[i] == sep {
			c = c[:i]
			break
		}
	}

	return string(c)
}
