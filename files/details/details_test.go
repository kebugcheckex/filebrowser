package details

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"

	exifcommon "github.com/dsoprea/go-exif/v3/common"
	"github.com/spf13/afero"

	"github.com/filebrowser/filebrowser/v2/files"
)

func fileInfo(t *testing.T, fs afero.Fs, p string) *files.FileInfo {
	t.Helper()
	fi, err := files.NewFileInfo(&files.FileOptions{
		Fs:      fs,
		Path:    p,
		Expand:  true,
		Checker: allowAll{},
	})
	if err != nil {
		t.Fatal(err)
	}
	return fi
}

type allowAll struct{}

func (allowAll) Check(string) bool { return true }

func extract(t *testing.T, fs afero.Fs, p string, opts Options) Details {
	t.Helper()
	return Extract(context.Background(), fs, fileInfo(t, fs, p), Extractors(opts))
}

func TestImageExifFromAPhoto(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "img", "testdata", "IMG_2578.JPG"))
	if err != nil {
		t.Fatal(err)
	}
	fs := afero.NewMemMapFs()
	_ = afero.WriteFile(fs, "/photo.jpg", data, 0o644)

	got := extract(t, fs, "/photo.jpg", Options{ImageResolution: true})
	img, ok := got["image"].(*Image)
	if !ok {
		t.Fatalf("no image details: %#v", got)
	}
	if img.Width == 0 || img.Height == 0 || img.Format != "jpeg" || img.ColorModel != "YCbCr" {
		t.Errorf("header = %+v", img)
	}
	e := img.Exif
	if e == nil {
		t.Fatal("no EXIF")
	}
	if e.Make != "Apple" || e.Model != "iPhone 6 Plus" || e.Lens != "iPhone 6 Plus back camera 4.15mm f/2.2" {
		t.Errorf("camera = %q %q %q", e.Make, e.Model, e.Lens)
	}
	if e.Taken != "2015-10-02T14:32:29" {
		t.Errorf("taken = %q", e.Taken)
	}
	if e.Exposure != "1/2198" || e.FNumber != 2.2 || e.ISO != 32 || e.FocalLength != 4.15 {
		t.Errorf("exposure = %q f/%v ISO %d %vmm", e.Exposure, e.FNumber, e.ISO, e.FocalLength)
	}
	// 13°45'5.68" N, 100°29'33.5" E, 8157/770 m above sea level.
	if e.GPS == nil || e.GPS.Lat != 13.751578 || e.GPS.Lon != 100.492639 ||
		e.GPS.Alt == nil || *e.GPS.Alt != 10.6 {
		t.Errorf("gps = %+v", e.GPS)
	}
}

func TestImageResolutionCanBeDisabled(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "img", "testdata", "20130612_142406.jpg"))
	if err != nil {
		t.Fatal(err)
	}
	fs := afero.NewMemMapFs()
	_ = afero.WriteFile(fs, "/photo.jpg", data, 0o644)

	img := extract(t, fs, "/photo.jpg", Options{})["image"].(*Image)
	if img.Width != 0 || img.Format != "" {
		t.Errorf("decoded the header although disabled: %+v", img)
	}
	if img.Exif == nil || img.Exif.Make != "SAMSUNG" || img.Exif.Orientation != 1 || img.Exif.GPS != nil {
		t.Errorf("exif = %+v", img.Exif)
	}
}

func TestImageWithoutExif(t *testing.T) {
	var buf bytes.Buffer
	pic := image.NewPaletted(image.Rect(0, 0, 3, 2), color.Palette{color.Black, color.White})
	if err := png.Encode(&buf, pic); err != nil {
		t.Fatal(err)
	}
	fs := afero.NewMemMapFs()
	_ = afero.WriteFile(fs, "/a.png", buf.Bytes(), 0o644)
	_ = afero.WriteFile(fs, "/broken.png", []byte("not a png"), 0o644)

	img := extract(t, fs, "/a.png", Options{ImageResolution: true})["image"].(*Image)
	if *img != (Image{Width: 3, Height: 2, Format: "png", ColorModel: "Paletted"}) {
		t.Errorf("image = %+v", img)
	}
	if got := extract(t, fs, "/broken.png", Options{ImageResolution: true}); len(got) != 0 {
		t.Errorf("details of a broken image = %#v", got)
	}
}

func TestExposure(t *testing.T) {
	for _, tc := range []struct {
		num, den uint32
		want     string
	}{{1, 250, "1/250"}, {10, 2500, "1/250"}, {1, 3, "1/3"}, {5, 2, "2.5"}, {30, 1, "30"}, {0, 1, ""}, {1, 0, ""}} {
		if got := exposure(rationalValue(tc.num, tc.den)); got != tc.want {
			t.Errorf("exposure(%d/%d) = %q, want %q", tc.num, tc.den, got, tc.want)
		}
	}
}

func rationalValue(num, den uint32) []exifcommon.Rational {
	return []exifcommon.Rational{{Numerator: num, Denominator: den}}
}

func TestText(t *testing.T) {
	for _, tc := range []struct {
		name    string
		content string
		want    Text
	}{
		{"empty", "", Text{Encoding: "ascii"}},
		{"lf", "a\nb\n", Text{Lines: 2, LineEnding: "lf", Encoding: "ascii"}},
		{"no final break", "a\nb", Text{Lines: 2, LineEnding: "lf", Encoding: "ascii"}},
		{"crlf", "a\r\nb\r\n", Text{Lines: 2, LineEnding: "crlf", Encoding: "ascii"}},
		{"cr", "a\rb\r", Text{Lines: 2, LineEnding: "cr", Encoding: "ascii"}},
		{"mixed", "a\r\nb\nc", Text{Lines: 3, LineEnding: "mixed", Encoding: "ascii"}},
		{"one line", "abc", Text{Lines: 1, Encoding: "ascii"}},
		{"utf-8", "héllo\n", Text{Lines: 1, LineEnding: "lf", Encoding: "utf-8"}},
		{"utf-8 bom", "\xEF\xBB\xBFa\n", Text{Lines: 1, LineEnding: "lf", BOM: true, Encoding: "utf-8"}},
		{"latin-1", "caf\xe9\n", Text{Lines: 1, LineEnding: "lf"}},
		{"cut character", "ab\xc3", Text{Lines: 1}},
		{"utf-16le", "\xFF\xFEa\x00\r\x00\n\x00\n\x01b\x00", Text{Lines: 2, LineEnding: "crlf", BOM: true, Encoding: "utf-16le"}},
		{"utf-16be", "\xFE\xFF\x00a\x00\n", Text{Lines: 1, LineEnding: "lf", BOM: true, Encoding: "utf-16be"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := scanText(context.Background(), strings.NewReader(tc.content))
			if err != nil {
				t.Fatal(err)
			}
			if *got != tc.want {
				t.Errorf("got %+v, want %+v", *got, tc.want)
			}
		})
	}
}

func TestTextAcrossChunks(t *testing.T) {
	// The text is read 64 KiB at a time: the first read ends in the middle
	// of "é", the second between the CR and the LF.
	content := strings.Repeat("a", 64<<10-1) + "é" + strings.Repeat("b", 64<<10-2) + "\r\n"
	got, err := scanText(context.Background(), strings.NewReader(content))
	if err != nil {
		t.Fatal(err)
	}
	if *got != (Text{Lines: 1, LineEnding: "crlf", Encoding: "utf-8"}) {
		t.Errorf("got %+v", *got)
	}
}

func TestTextTruncatedAtTheLimit(t *testing.T) {
	line := strings.Repeat("x", 1023) + "\n"
	content := strings.Repeat(line, textLimit/len(line)+10)
	got, err := scanText(context.Background(), strings.NewReader(content))
	if err != nil {
		t.Fatal(err)
	}
	if !got.Truncated || got.Lines != textLimit/int64(len(line)) {
		t.Errorf("got %+v", *got)
	}
}

func TestTextStopsWhenCanceled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := scanText(ctx, strings.NewReader("a\n")); !errors.Is(err, context.Canceled) {
		t.Errorf("err = %v", err)
	}
}

func TestTextDetailsOfAFile(t *testing.T) {
	fs := afero.NewMemMapFs()
	_ = afero.WriteFile(fs, "/notes.txt", []byte("one\ntwo\n"), 0o644)
	got := extract(t, fs, "/notes.txt", Options{})
	if text, ok := got["text"].(*Text); !ok || text.Lines != 2 {
		t.Errorf("details = %#v", got)
	}
	if len(got) != 1 {
		t.Errorf("more than one section: %#v", got)
	}
}

func writeZip(t *testing.T, prefix []byte, fill func(w *zip.Writer)) []byte {
	t.Helper()
	var buf bytes.Buffer
	buf.Write(prefix)
	w := zip.NewWriter(&buf)
	w.SetOffset(int64(len(prefix)))
	fill(w)
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestZip(t *testing.T) {
	data := writeZip(t, nil, func(w *zip.Writer) {
		for name, content := range map[string]string{"a.txt": "hello", "dir/b.txt": "world!"} {
			f, _ := w.Create(name)
			_, _ = f.Write([]byte(content))
		}
		_, _ = w.Create("dir/")
		_ = w.SetComment("a comment after the end record")
	})
	got, err := scanZip(context.Background(), bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	if *got != (Archive{Format: "zip", Entries: 3, UncompressedSize: 11}) {
		t.Errorf("got %+v", *got)
	}
}

func TestZipBombIsNotDecompressed(t *testing.T) {
	// The directory claims 1 TiB per entry, in zip64 fields, for a few
	// bytes of data that are never read.
	data := writeZip(t, nil, func(w *zip.Writer) {
		for _, name := range []string{"a", "b"} {
			f, err := w.CreateRaw(&zip.FileHeader{
				Name:               name,
				Method:             zip.Deflate,
				CompressedSize64:   4,
				UncompressedSize64: 1 << 40,
			})
			if err != nil {
				t.Fatal(err)
			}
			_, _ = f.Write([]byte("junk"))
		}
	})
	got, err := scanZip(context.Background(), bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	if got.Entries != 2 || got.UncompressedSize != 2<<40 {
		t.Errorf("got %+v", *got)
	}
}

func TestZipEncryptedAndPrefixed(t *testing.T) {
	// A self-extracting archive has a program before it.
	data := writeZip(t, bytes.Repeat([]byte{0x90}, 1000), func(w *zip.Writer) {
		f, err := w.CreateRaw(&zip.FileHeader{
			Name:               "secret",
			Flags:              0x1,
			CompressedSize64:   3,
			UncompressedSize64: 3,
		})
		if err != nil {
			t.Fatal(err)
		}
		_, _ = f.Write([]byte("xyz"))
	})
	got, err := scanZip(context.Background(), bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	if *got != (Archive{Format: "zip", Entries: 1, UncompressedSize: 3, Encrypted: true}) {
		t.Errorf("got %+v", *got)
	}
}

func TestZipOfManyEntriesUsesZip64Records(t *testing.T) {
	const n = 1<<16 + 5
	data := writeZip(t, nil, func(w *zip.Writer) {
		for range n {
			_, _ = w.CreateHeader(&zip.FileHeader{Name: "e", Method: zip.Store})
		}
	})
	got, err := scanZip(context.Background(), bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	if got.Entries != n {
		t.Errorf("entries = %d, want %d", got.Entries, n)
	}
}

func TestZipThatIsNotOne(t *testing.T) {
	for _, data := range [][]byte{nil, []byte("PK"), bytes.Repeat([]byte("x"), 100)} {
		if _, err := scanZip(context.Background(), bytes.NewReader(data), int64(len(data))); err == nil {
			t.Errorf("no error for %q", data)
		}
	}

	// A broken archive answers with no details, not with an error.
	fs := afero.NewMemMapFs()
	_ = afero.WriteFile(fs, "/broken.zip", []byte("not a zip"), 0o644)
	if got := extract(t, fs, "/broken.zip", Options{}); len(got) != 0 {
		t.Errorf("details = %#v", got)
	}
}

type panicky struct{}

func (panicky) Name() string                 { return "panicky" }
func (panicky) Applies(*files.FileInfo) bool { return true }
func (panicky) Extract(context.Context, afero.Fs, *files.FileInfo) (any, error) {
	panic("parser bug")
}

func TestAPanicInAnExtractorIsContained(t *testing.T) {
	fs := afero.NewMemMapFs()
	_ = afero.WriteFile(fs, "/a.bin", []byte{0}, 0o644)
	got := Extract(context.Background(), fs, fileInfo(t, fs, "/a.bin"), []Extractor{panicky{}, textExtractor{}})
	if len(got) != 0 {
		t.Errorf("details = %#v", got)
	}
}
