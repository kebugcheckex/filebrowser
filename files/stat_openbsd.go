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
		created:   timeIfSet(st.X__st_birthtim.Unix()),
		accessed:  timeIfSet(st.Atim.Unix()),
		changed:   timeIfSet(st.Ctim.Unix()),
		blocks:    st.Blocks,
		hasBlocks: true,
		links:     uint64(st.Nlink),
		uid:       st.Uid,
		gid:       st.Gid,
		hasOwner:  true,
	}, true
}
