package details

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"io"
	"math"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	exif "github.com/dsoprea/go-exif/v3"
	exifcommon "github.com/dsoprea/go-exif/v3/common"
	"github.com/spf13/afero"

	// The formats image.DecodeConfig knows. The binary registers them
	// through img/ as well; this keeps the package whole on its own.
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"

	_ "golang.org/x/image/bmp"
	_ "golang.org/x/image/tiff"
	_ "golang.org/x/image/webp"

	"github.com/filebrowser/filebrowser/v2/files"
)

// exifHead is how much of an image is searched for EXIF data. In a JPEG it
// is an APP1 segment, at most 64 KiB, near the start; the rest allows for
// the segments before it.
const exifHead = 128 << 10

// Image is what the header and the EXIF data of an image say.
type Image struct {
	Width      int    `json:"width,omitempty"`
	Height     int    `json:"height,omitempty"`
	Format     string `json:"format,omitempty"`
	ColorModel string `json:"colorModel,omitempty"`
	Exif       *Exif  `json:"exif,omitempty"`
}

// Exif is the part of the EXIF data a person looks for. Values the camera
// did not record are left out.
type Exif struct {
	Make  string `json:"make,omitempty"`
	Model string `json:"model,omitempty"`
	Lens  string `json:"lens,omitempty"`
	// Taken is the time on the camera's clock, as "2006-01-02T15:04:05"
	// without a zone: EXIF does not always say which one.
	Taken string `json:"taken,omitempty"`
	// Exposure is the exposure time in seconds, as a fraction below a
	// second ("1/250") and as a number above it ("2.5").
	Exposure    string  `json:"exposure,omitempty"`
	FNumber     float64 `json:"fNumber,omitempty"`
	ISO         int     `json:"iso,omitempty"`
	FocalLength float64 `json:"focalLength,omitempty"`
	// Orientation is the EXIF orientation, 1 to 8.
	Orientation int  `json:"orientation,omitempty"`
	GPS         *GPS `json:"gps,omitempty"`
}

// GPS is where an image was taken, in decimal degrees and meters.
type GPS struct {
	Lat float64  `json:"lat"`
	Lon float64  `json:"lon"`
	Alt *float64 `json:"alt,omitempty"`
}

type imageExtractor struct {
	resolution bool
}

func (imageExtractor) Name() string { return "image" }

func (imageExtractor) Applies(fi *files.FileInfo) bool {
	if fi.Type == "image" {
		return true
	}
	// HEIF has no MIME type in Go's table, so it is not typed as an image.
	switch strings.ToLower(filepath.Ext(fi.Name)) {
	case ".heic", ".heif":
		return true
	}
	return false
}

func (e imageExtractor) Extract(_ context.Context, fs afero.Fs, fi *files.FileInfo) (any, error) {
	f, err := fs.Open(fi.Path)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	head := make([]byte, exifHead)
	n, err := io.ReadFull(f, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
		return nil, err
	}
	head = head[:n]

	result := &Image{}
	if e.resolution {
		// The header is near the start, but a JPEG may put it after large
		// metadata segments, so the rest of the file follows the head.
		config, format, err := image.DecodeConfig(io.MultiReader(bytes.NewReader(head), f))
		if err == nil {
			result.Width, result.Height = config.Width, config.Height
			result.Format = format
			result.ColorModel = colorModelName(config.ColorModel)
		}
	}
	result.Exif = readExif(head)

	if *result == (Image{}) {
		return nil, nil
	}
	return result, nil
}

func colorModelName(model color.Model) string {
	switch model {
	case color.RGBAModel:
		return "RGBA"
	case color.RGBA64Model:
		return "RGBA64"
	case color.NRGBAModel:
		return "NRGBA"
	case color.NRGBA64Model:
		return "NRGBA64"
	case color.AlphaModel:
		return "Alpha"
	case color.Alpha16Model:
		return "Alpha16"
	case color.GrayModel:
		return "Gray"
	case color.Gray16Model:
		return "Gray16"
	case color.YCbCrModel:
		return "YCbCr"
	case color.NYCbCrAModel:
		return "NYCbCrA"
	case color.CMYKModel:
		return "CMYK"
	}
	if _, ok := model.(color.Palette); ok {
		return "Paletted"
	}
	return ""
}

// readExif reads the EXIF data in the first bytes of an image, or returns
// nil when there is none.
func readExif(head []byte) *Exif {
	raw, err := exif.SearchAndExtractExif(head)
	if err != nil {
		return nil
	}
	tags, _, err := exif.GetFlatExifData(raw, nil)
	if err != nil && len(tags) == 0 {
		return nil
	}

	// The tags of the image itself, by name. IFD1 describes the embedded
	// thumbnail and is skipped.
	byName := map[string]any{}
	for i := range tags {
		switch tags[i].IfdPath {
		case "IFD", "IFD/Exif", "IFD/GPSInfo":
			if _, seen := byName[tags[i].TagName]; !seen {
				byName[tags[i].TagName] = tags[i].Value
			}
		}
	}

	result := &Exif{
		Make:        exifString(byName["Make"]),
		Model:       exifString(byName["Model"]),
		Lens:        exifString(byName["LensModel"]),
		Taken:       exifTime(exifString(byName["DateTimeOriginal"])),
		Exposure:    exposure(byName["ExposureTime"]),
		FNumber:     round(rational(byName["FNumber"]), 2),
		ISO:         exifInt(byName["ISOSpeedRatings"]),
		FocalLength: round(rational(byName["FocalLength"]), 2),
		GPS:         gps(byName),
	}
	if orientation := exifInt(byName["Orientation"]); orientation >= 1 && orientation <= 8 {
		result.Orientation = orientation
	}
	if *result == (Exif{}) {
		return nil
	}
	return result
}

func exifString(value any) string {
	s, _ := value.(string)
	return strings.TrimSpace(strings.TrimRight(s, "\x00"))
}

func exifInt(value any) int {
	switch v := value.(type) {
	case []uint16:
		if len(v) > 0 {
			return int(v[0])
		}
	case []uint32:
		if len(v) > 0 && v[0] <= math.MaxInt32 {
			return int(v[0])
		}
	}
	return 0
}

// rationals returns the rationals of a tag, unsigned or signed.
func rationals(value any) [][2]float64 {
	var out [][2]float64
	switch v := value.(type) {
	case []exifcommon.Rational:
		for _, r := range v {
			out = append(out, [2]float64{float64(r.Numerator), float64(r.Denominator)})
		}
	case []exifcommon.SignedRational:
		for _, r := range v {
			out = append(out, [2]float64{float64(r.Numerator), float64(r.Denominator)})
		}
	}
	return out
}

// rational is the first rational of a tag as a number, or 0.
func rational(value any) float64 {
	rs := rationals(value)
	if len(rs) == 0 || rs[0][1] == 0 {
		return 0
	}
	return rs[0][0] / rs[0][1]
}

func round(value float64, digits int) float64 {
	scale := math.Pow(10, float64(digits))
	return math.Round(value*scale) / scale
}

// exifTime turns the EXIF "2006:01:02 15:04:05" into "2006-01-02T15:04:05".
func exifTime(value string) string {
	t, err := time.Parse("2006:01:02 15:04:05", value)
	if err != nil {
		return ""
	}
	return t.Format("2006-01-02T15:04:05")
}

func exposure(value any) string {
	rs := rationals(value)
	if len(rs) == 0 || rs[0][0] <= 0 || rs[0][1] <= 0 {
		return ""
	}
	num, den := rs[0][0], rs[0][1]
	if num < den {
		return "1/" + strconv.FormatFloat(math.Round(den/num), 'f', -1, 64)
	}
	return strconv.FormatFloat(round(num/den, 1), 'f', -1, 64)
}

// gps reads the position from the GPS tags, or returns nil when it is
// missing or not a position.
func gps(tags map[string]any) *GPS {
	lat, okLat := degrees(tags["GPSLatitude"], exifString(tags["GPSLatitudeRef"]), "S")
	lon, okLon := degrees(tags["GPSLongitude"], exifString(tags["GPSLongitudeRef"]), "W")
	if !okLat || !okLon || math.Abs(lat) > 90 || math.Abs(lon) > 180 {
		return nil
	}
	result := &GPS{Lat: round(lat, 6), Lon: round(lon, 6)}
	if alt := rationals(tags["GPSAltitude"]); len(alt) > 0 && alt[0][1] != 0 {
		meters := round(alt[0][0]/alt[0][1], 1)
		if ref, ok := tags["GPSAltitudeRef"].([]uint8); ok && len(ref) > 0 && ref[0] == 1 {
			meters = -meters
		}
		result.Alt = &meters
	}
	return result
}

// degrees adds up degrees, minutes and seconds, negative for the ref that
// means south or west.
func degrees(value any, ref, negative string) (float64, bool) {
	rs := rationals(value)
	if len(rs) != 3 {
		return 0, false
	}
	total := 0.0
	for i, unit := range []float64{1, 60, 3600} {
		if rs[i][1] == 0 {
			return 0, false
		}
		total += rs[i][0] / rs[i][1] / unit
	}
	if strings.EqualFold(ref, negative) {
		total = -total
	}
	return total, true
}
