//go:build !windows

package fileutils

// isPlatformCrossDevice is false where EXDEV is the only cross-device error.
func isPlatformCrossDevice(error) bool { return false }
