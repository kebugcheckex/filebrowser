//go:build !linux && !darwin && !freebsd && !netbsd && !openbsd && !windows

package files

import "os"

// extendedStat knows nothing more than os.FileInfo on this platform.
func extendedStat(_ os.FileInfo, _ string, _ bool) (extStat, bool) {
	return extStat{}, false
}

// diskID knows no blocks or inodes on this platform.
func diskID(_ os.FileInfo) (diskUse, bool) {
	return diskUse{}, false
}
