package fileutils

import (
	"errors"

	"golang.org/x/sys/windows"
)

// isPlatformCrossDevice matches the error MoveFileEx returns for a move to
// another volume, which Windows does not report as EXDEV.
func isPlatformCrossDevice(err error) bool {
	return errors.Is(err, windows.ERROR_NOT_SAME_DEVICE)
}
