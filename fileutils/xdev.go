package fileutils

import (
	"errors"
	"syscall"
)

// isCrossDevice reports whether a rename failed because its source and
// destination are on different volumes, so only a copy can move the file.
func isCrossDevice(err error) bool {
	return errors.Is(err, syscall.EXDEV) || isPlatformCrossDevice(err)
}
