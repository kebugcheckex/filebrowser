package files

import "time"

// extStat holds what os.FileInfo does not expose portably: the times other
// than the modification time, the space a file takes, its link count, and
// its owner. Zero values and false flags mean the platform or the
// filesystem did not say.
type extStat struct {
	created  time.Time
	accessed time.Time
	changed  time.Time

	blocks    int64 // in 512-byte units, as st_blocks
	hasBlocks bool

	links uint64

	uid, gid uint32
	hasOwner bool
}

// timeIfSet treats the epoch and earlier as unknown: filesystems without a
// birth time report zero (or -1 on some BSDs) rather than nothing.
func timeIfSet(sec, nsec int64) time.Time {
	if sec <= 0 {
		return time.Time{}
	}
	return time.Unix(sec, nsec)
}

// diskUse is what a size walk needs to know about one entry on disk.
type diskUse struct {
	blocks int64 // in 512-byte units
	links  uint64
	dev    uint64
	ino    uint64
}
