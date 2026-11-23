package files

import (
	"os"
	"syscall"

	"golang.org/x/sys/unix"
)

// extendedStat reads the extra fields from fi, which must come from a stat
// of realPath (lstat when follow is false). The birth time is not in
// Stat_t on Linux and needs statx, which also tells whether the filesystem
// records one. That second call is matched to fi by device and inode, so a
// file swapped in between is not described.
func extendedStat(fi os.FileInfo, realPath string, follow bool) (extStat, bool) {
	st, ok := fi.Sys().(*syscall.Stat_t)
	if !ok {
		return extStat{}, false
	}
	ext := extStat{
		accessed:  timeIfSet(st.Atim.Unix()),
		changed:   timeIfSet(st.Ctim.Unix()),
		blocks:    st.Blocks,
		hasBlocks: true,
		links:     uint64(st.Nlink), //nolint:unconvert // uint32 on some architectures
		uid:       st.Uid,
		gid:       st.Gid,
		hasOwner:  true,
	}

	flags := unix.AT_STATX_DONT_SYNC
	if !follow {
		flags |= unix.AT_SYMLINK_NOFOLLOW
	}
	var stx unix.Statx_t
	err := unix.Statx(unix.AT_FDCWD, realPath, flags, unix.STATX_BTIME|unix.STATX_INO, &stx)
	if err == nil && stx.Mask&unix.STATX_BTIME != 0 && stx.Ino == st.Ino &&
		unix.Mkdev(stx.Dev_major, stx.Dev_minor) == uint64(st.Dev) { //nolint:unconvert // uint32 on some architectures
		ext.created = timeIfSet(stx.Btime.Sec, int64(stx.Btime.Nsec))
	}
	return ext, true
}

// diskID reads what a size walk needs from a lstat result: the blocks it
// takes, its link count, and the device and inode that identify it.
func diskID(fi os.FileInfo) (diskUse, bool) {
	st, ok := fi.Sys().(*syscall.Stat_t)
	if !ok {
		return diskUse{}, false
	}
	return diskUse{
		blocks: st.Blocks,
		links:  uint64(st.Nlink), //nolint:unconvert // narrower on some systems
		dev:    uint64(st.Dev),   //nolint:unconvert,gosec // a key, not a number
		ino:    st.Ino,
	}, true
}
