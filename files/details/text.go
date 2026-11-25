package details

import (
	"bytes"
	"context"
	"errors"
	"io"
	"strings"
	"unicode/utf8"

	"github.com/spf13/afero"

	"github.com/filebrowser/filebrowser/v2/files"
)

// textLimit is how much of a text file is read: the text viewer's limit.
const textLimit = 10 << 20

// Text is what reading a text file says about it.
type Text struct {
	// Lines counts the lines; a last line without a line break counts.
	Lines int64 `json:"lines"`
	// LineEnding is "lf", "crlf", "cr", or "mixed", and is left out when
	// there is no line break.
	LineEnding string `json:"lineEnding,omitempty"`
	BOM        bool   `json:"bom"`
	// Encoding is "ascii", "utf-8", "utf-16le" or "utf-16be", and is left
	// out when the text is none of them, such as a legacy 8-bit encoding.
	Encoding string `json:"encoding,omitempty"`
	// Truncated says only the first 10 MiB were read, so Lines is a lower
	// bound.
	Truncated bool `json:"truncated"`
}

type textExtractor struct{}

func (textExtractor) Name() string { return "text" }

func (textExtractor) Applies(fi *files.FileInfo) bool {
	return fi.Type == "text" || fi.Type == "textImmutable" ||
		strings.HasPrefix(fi.MIMEType(), "text/")
}

func (textExtractor) Extract(ctx context.Context, fs afero.Fs, fi *files.FileInfo) (any, error) {
	f, err := fs.Open(fi.Path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return scanText(ctx, f)
}

var (
	bomUTF8    = []byte{0xEF, 0xBB, 0xBF}
	bomUTF16LE = []byte{0xFF, 0xFE}
	bomUTF16BE = []byte{0xFE, 0xFF}
)

// textScanner counts lines and line endings as the text streams through
// it, one chunk at a time.
type textScanner struct {
	utf16     bool
	bigEndian bool
	// The bytes of a character split between two chunks.
	carry []byte

	lf, crlf, cr int64
	prevCR       bool
	any          bool // whether there was a character after the BOM
	lastBreak    bool // whether the last character was a line break

	ascii, valid bool
}

func scanText(ctx context.Context, r io.Reader) (*Text, error) {
	limited := &io.LimitedReader{R: r, N: textLimit + 1}
	buf := make([]byte, 64<<10)
	result := &Text{}
	s := &textScanner{ascii: true, valid: true}
	read := int64(0)
	first := true
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		n, err := limited.Read(buf)
		chunk := buf[:n]
		if read+int64(n) > textLimit {
			chunk = chunk[:textLimit-read]
			result.Truncated = true
		}
		read += int64(len(chunk))
		if first && len(chunk) > 0 {
			first = false
			chunk = s.readBOM(chunk, result)
		}
		s.scan(chunk)
		if errors.Is(err, io.EOF) || result.Truncated {
			break
		}
		if err != nil {
			return nil, err
		}
	}
	s.finish(result)
	return result, nil
}

// readBOM reads the byte order mark at the start of the text, which also
// gives its encoding, and returns the text after it. A BOM split over two
// reads is not seen; reads of a file return far more than three bytes.
func (s *textScanner) readBOM(chunk []byte, result *Text) []byte {
	switch {
	case bytes.HasPrefix(chunk, bomUTF8):
		result.BOM = true
		return chunk[len(bomUTF8):]
	case bytes.HasPrefix(chunk, bomUTF16LE):
		result.BOM, s.utf16 = true, true
		return chunk[len(bomUTF16LE):]
	case bytes.HasPrefix(chunk, bomUTF16BE):
		result.BOM, s.utf16, s.bigEndian = true, true, true
		return chunk[len(bomUTF16BE):]
	}
	return chunk
}

func (s *textScanner) char(c rune) {
	s.any = true
	switch c {
	case '\n':
		if s.prevCR {
			s.crlf++
		} else {
			s.lf++
		}
		s.prevCR = false
		s.lastBreak = true
		return
	case '\r':
		if s.prevCR {
			s.cr++
		}
		s.prevCR = true
		s.lastBreak = true
		return
	}
	if s.prevCR {
		s.cr++
	}
	s.prevCR = false
	s.lastBreak = false
}

func (s *textScanner) scan(chunk []byte) {
	if len(s.carry) > 0 {
		chunk = append(s.carry, chunk...)
		s.carry = nil
	}
	if s.utf16 {
		if len(chunk)%2 == 1 {
			s.carry = []byte{chunk[len(chunk)-1]}
			chunk = chunk[:len(chunk)-1]
		}
		for i := 0; i+1 < len(chunk); i += 2 {
			unit := rune(chunk[i]) | rune(chunk[i+1])<<8
			if s.bigEndian {
				unit = rune(chunk[i])<<8 | rune(chunk[i+1])
			}
			s.char(unit)
		}
		return
	}

	// Keep a character cut at the end of the chunk for the next one.
	cut := len(chunk)
	for back := 1; back <= utf8.UTFMax-1 && back <= len(chunk); back++ {
		if utf8.RuneStart(chunk[len(chunk)-back]) {
			if !utf8.FullRune(chunk[len(chunk)-back:]) {
				cut = len(chunk) - back
			}
			break
		}
	}
	s.carry = append([]byte(nil), chunk[cut:]...)
	chunk = chunk[:cut]

	if s.valid && !utf8.Valid(chunk) {
		s.valid = false
	}
	for _, b := range chunk {
		if b >= utf8.RuneSelf {
			s.ascii = false
		}
		// The line breaks are ASCII, and no byte of a longer UTF-8
		// character is, so a byte at a time is enough.
		s.char(rune(b))
	}
}

func (s *textScanner) finish(result *Text) {
	if s.prevCR {
		s.cr++
	}
	// What is left is a character cut by the end of the file or by the
	// limit. Only the first makes the text invalid.
	if len(s.carry) > 0 && !result.Truncated {
		s.valid = false
		s.any = true
		s.lastBreak = false
	}

	result.Lines = s.lf + s.crlf + s.cr
	if s.any && !s.lastBreak {
		result.Lines++
	}

	kinds := 0
	for _, kind := range []struct {
		name  string
		count int64
	}{{"lf", s.lf}, {"crlf", s.crlf}, {"cr", s.cr}} {
		if kind.count > 0 {
			kinds++
			result.LineEnding = kind.name
		}
	}
	if kinds > 1 {
		result.LineEnding = "mixed"
	}

	switch {
	case s.utf16 && s.bigEndian:
		result.Encoding = "utf-16be"
	case s.utf16:
		result.Encoding = "utf-16le"
	case s.ascii && s.valid && !result.BOM:
		result.Encoding = "ascii"
	case s.valid:
		result.Encoding = "utf-8"
	}
}
