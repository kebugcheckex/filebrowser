package details

import (
	"bufio"
	"context"
	"encoding/binary"
	"errors"
	"io"
	"math"
	"path/filepath"
	"strings"

	"github.com/spf13/afero"

	"github.com/filebrowser/filebrowser/v2/files"
)

// Archive is what the central directory of a zip archive says. Nothing is
// decompressed, so the sizes are what the archive claims, and a zip bomb
// costs no more than any other archive.
type Archive struct {
	Format  string `json:"format"`
	Entries int64  `json:"entries"`
	// UncompressedSize is the sum of the sizes the entries claim.
	UncompressedSize uint64 `json:"uncompressedSize"`
	// Encrypted says at least one entry is encrypted.
	Encrypted bool `json:"encrypted"`
}

type archiveExtractor struct{}

func (archiveExtractor) Name() string { return "archive" }

func (archiveExtractor) Applies(fi *files.FileInfo) bool {
	switch fi.MIMEType() {
	case "application/zip", "application/x-zip-compressed":
		return true
	}
	return strings.EqualFold(filepath.Ext(fi.Name), ".zip")
}

func (archiveExtractor) Extract(ctx context.Context, fs afero.Fs, fi *files.FileInfo) (any, error) {
	f, err := fs.Open(fi.Path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	return scanZip(ctx, f, info.Size())
}

var errNotZip = errors.New("not a zip archive")

const (
	sigEOCD          = 0x06054b50
	sigZip64Locator  = 0x07064b50
	sigZip64EOCD     = 0x06064b50
	sigCentralHeader = 0x02014b50

	eocdLen          = 22
	zip64LocatorLen  = 20
	zip64EOCDLen     = 56
	centralHeaderLen = 46
	// The end record is followed by a comment of at most 64 KiB.
	maxEOCDSearch = eocdLen + math.MaxUint16
)

// scanZip reads the central directory one record at a time, so the memory
// it takes does not grow with the number of entries, unlike archive/zip,
// which keeps every entry.
func scanZip(ctx context.Context, r io.ReaderAt, size int64) (*Archive, error) {
	eocdAt, eocd, err := findEOCD(r, size)
	if err != nil {
		return nil, err
	}
	entries := uint64(binary.LittleEndian.Uint16(eocd[10:]))
	dirSize := uint64(binary.LittleEndian.Uint32(eocd[12:]))
	dirOffset := uint64(binary.LittleEndian.Uint32(eocd[16:]))
	// The directory ends where the end records start.
	dirEnd := eocdAt

	if entries == math.MaxUint16 || dirSize == math.MaxUint32 || dirOffset == math.MaxUint32 {
		if at, record, ok := findZip64EOCD(r, eocdAt); ok {
			entries = binary.LittleEndian.Uint64(record[32:])
			dirSize = binary.LittleEndian.Uint64(record[40:])
			dirOffset = binary.LittleEndian.Uint64(record[48:])
			dirEnd = at
		}
	}
	if dirSize > uint64(dirEnd) {
		return nil, errNotZip
	}
	// Counting back from the end records, rather than trusting the stored
	// offset, also reads an archive with data before it, such as a
	// self-extracting one. The stored offset is the fallback.
	dirStart := dirEnd - int64(dirSize)
	if dirSize > 0 && !hasSignature(r, dirStart, sigCentralHeader) {
		if dirOffset > uint64(dirEnd)-dirSize || !hasSignature(r, int64(dirOffset), sigCentralHeader) {
			return nil, errNotZip
		}
		dirStart = int64(dirOffset)
	}

	result := &Archive{Format: "zip"}
	dir := bufio.NewReaderSize(io.NewSectionReader(r, dirStart, int64(dirSize)), 64<<10)
	header := make([]byte, centralHeaderLen)
	for {
		if result.Entries%4096 == 0 {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
		}
		if _, err := io.ReadFull(dir, header); err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			return nil, errNotZip
		}
		if binary.LittleEndian.Uint32(header) != sigCentralHeader {
			// The digital signature record and the like follow the entries.
			break
		}
		flags := binary.LittleEndian.Uint16(header[8:])
		uncompressed := uint64(binary.LittleEndian.Uint32(header[24:]))
		nameLen := int(binary.LittleEndian.Uint16(header[28:]))
		extraLen := int(binary.LittleEndian.Uint16(header[30:]))
		commentLen := int(binary.LittleEndian.Uint16(header[32:]))

		if _, err := dir.Discard(nameLen); err != nil {
			return nil, errNotZip
		}
		extra := make([]byte, extraLen)
		if _, err := io.ReadFull(dir, extra); err != nil {
			return nil, errNotZip
		}
		if _, err := dir.Discard(commentLen); err != nil {
			return nil, errNotZip
		}
		if uncompressed == math.MaxUint32 {
			if size, ok := zip64Size(extra); ok {
				uncompressed = size
			}
		}

		result.Entries++
		if flags&0x1 != 0 {
			result.Encrypted = true
		}
		if result.UncompressedSize > math.MaxUint64-uncompressed {
			result.UncompressedSize = math.MaxUint64
		} else {
			result.UncompressedSize += uncompressed
		}
	}
	if result.Entries == 0 && entries > 0 {
		return nil, errNotZip
	}
	return result, nil
}

// findEOCD finds the end of central directory record, searching back from
// the end over the comment that may follow it.
func findEOCD(r io.ReaderAt, size int64) (int64, []byte, error) {
	if size < eocdLen {
		return 0, nil, errNotZip
	}
	searchLen := min(size, maxEOCDSearch)
	buf := make([]byte, searchLen)
	if _, err := r.ReadAt(buf, size-searchLen); err != nil && !errors.Is(err, io.EOF) {
		return 0, nil, err
	}
	for i := len(buf) - eocdLen; i >= 0; i-- {
		if binary.LittleEndian.Uint32(buf[i:]) != sigEOCD {
			continue
		}
		commentLen := int(binary.LittleEndian.Uint16(buf[i+20:]))
		if i+eocdLen+commentLen > len(buf) {
			continue
		}
		return size - searchLen + int64(i), buf[i : i+eocdLen], nil
	}
	return 0, nil, errNotZip
}

// findZip64EOCD finds the zip64 end record through the locator just
// before the end record. Like the directory, it is looked for first by
// counting back, since the locator's offset is off for an archive with
// data before it, and then at that offset, since the record may be longer.
func findZip64EOCD(r io.ReaderAt, eocdAt int64) (int64, []byte, bool) {
	locatorAt := eocdAt - zip64LocatorLen
	if locatorAt < 0 || !hasSignature(r, locatorAt, sigZip64Locator) {
		return 0, nil, false
	}
	locator := make([]byte, zip64LocatorLen)
	if _, err := r.ReadAt(locator, locatorAt); err != nil {
		return 0, nil, false
	}
	stored := binary.LittleEndian.Uint64(locator[8:])
	candidates := []int64{locatorAt - zip64EOCDLen}
	if stored <= uint64(locatorAt) {
		candidates = append(candidates, int64(stored))
	}
	record := make([]byte, zip64EOCDLen)
	for _, at := range candidates {
		if at < 0 || at+zip64EOCDLen > locatorAt {
			continue
		}
		if _, err := r.ReadAt(record, at); err == nil &&
			binary.LittleEndian.Uint32(record) == sigZip64EOCD {
			return at, record, true
		}
	}
	return 0, nil, false
}

func hasSignature(r io.ReaderAt, at int64, sig uint32) bool {
	buf := make([]byte, 4)
	if at < 0 {
		return false
	}
	if _, err := r.ReadAt(buf, at); err != nil {
		return false
	}
	return binary.LittleEndian.Uint32(buf) == sig
}

// zip64Size reads the uncompressed size from the zip64 extra field, where
// it comes first when the header's own field is full.
func zip64Size(extra []byte) (uint64, bool) {
	for len(extra) >= 4 {
		id := binary.LittleEndian.Uint16(extra)
		n := int(binary.LittleEndian.Uint16(extra[2:]))
		extra = extra[4:]
		if n > len(extra) {
			return 0, false
		}
		if id == 0x0001 && n >= 8 {
			return binary.LittleEndian.Uint64(extra), true
		}
		extra = extra[n:]
	}
	return 0, false
}
