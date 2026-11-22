package files

import (
	"os"
	"syscall"
)

// extendedStat reads the extra fields from fi, a stat result. The birth
// time is part of Stat_t here.
func extendedStat(fi os.FileInfo, _ string, _ bool) (extStat, bool) {
	st, ok := fi.Sys().(*syscall.Stat_t)
	if !ok {
		return extStat{}, false
	}
	return extStat{
		created:   timeIfSet(st.Birthtimespec.Unix()),
		accessed:  timeIfSet(st.Atimespec.Unix()),
		changed:   timeIfSet(st.Ctimespec.Unix()),
		blocks:    st.Blocks,
		hasBlocks: true,
		links:     uint64(st.Nlink), //nolint:unconvert // narrower on some systems
		uid:       st.Uid,
		gid:       st.Gid,
		hasOwner:  true,
	}, true
}
