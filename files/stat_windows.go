package files

import (
	"os"
	"syscall"
	"time"
)

// extendedStat reads the creation and access times from fi. Windows has no
// change time, block count or numeric owner in this structure.
func extendedStat(fi os.FileInfo, _ string, _ bool) (extStat, bool) {
	attrs, ok := fi.Sys().(*syscall.Win32FileAttributeData)
	if !ok {
		return extStat{}, false
	}
	filetime := func(ft syscall.Filetime) time.Time {
		if ft.HighDateTime == 0 && ft.LowDateTime == 0 {
			return time.Time{}
		}
		return time.Unix(0, ft.Nanoseconds())
	}
	return extStat{
		created:  filetime(attrs.CreationTime),
		accessed: filetime(attrs.LastAccessTime),
	}, true
}

// diskID knows no blocks or inodes on Windows.
func diskID(_ os.FileInfo) (diskUse, bool) {
	return diskUse{}, false
}
