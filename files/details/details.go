// Package details reads what a file's content says about it, for the
// Details tab of the properties dialog: the size and camera data of an
// image, the lines of a text file, the entries of an archive. Each kind of
// file has an Extractor, so each can be added and tested alone. See
// docs/file-properties.md.
//
// The values come from the content, so callers must require the download
// permission. Extractors read through the user's fs, read only part of the
// file or a bounded amount of it, and never decompress or decode it in full.
package details

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/spf13/afero"

	"github.com/filebrowser/filebrowser/v2/files"
)

// Timeout bounds one extraction.
const Timeout = 15 * time.Second

// Extractor reads the details of one kind of file.
type Extractor interface {
	// Name is the key of the details in the response, such as "image".
	Name() string
	// Applies tells, by the coarse type and the MIME type, whether the
	// extractor has something to say about the file.
	Applies(fi *files.FileInfo) bool
	// Extract reads the details. It stops early when ctx ends.
	Extract(ctx context.Context, fs afero.Fs, fi *files.FileInfo) (any, error)
}

// Options are what the server's settings change about the details.
type Options struct {
	// ImageResolution allows decoding an image's header for its size,
	// format and color model (--disableImageResolutionCalc turns it off).
	ImageResolution bool
}

// Details maps the name of an extractor to what it found. At most one is
// present; an empty map means there is nothing to say about the file.
type Details map[string]any

// Extractors are the extractors in the order they are tried.
func Extractors(opts Options) []Extractor {
	return []Extractor{
		imageExtractor{resolution: opts.ImageResolution},
		archiveExtractor{},
		textExtractor{},
	}
}

// Extract runs the first extractor that applies to fi. One that fails is
// logged and left out, so that one broken file does not turn the dialog
// into an error. fi must describe a regular file.
func Extract(ctx context.Context, fs afero.Fs, fi *files.FileInfo, extractors []Extractor) Details {
	ctx, cancel := context.WithTimeout(ctx, Timeout)
	defer cancel()
	result := Details{}
	for _, extractor := range extractors {
		if !extractor.Applies(fi) {
			continue
		}
		value, err := run(ctx, fs, fi, extractor)
		if err != nil {
			if ctx.Err() == nil {
				log.Printf("details: %s of %s: %v", extractor.Name(), fi.Path, err)
			}
		} else if value != nil {
			result[extractor.Name()] = value
		}
		break
	}
	return result
}

// run calls the extractor and turns a panic in a parser into an error:
// the parsers read untrusted bytes.
func run(ctx context.Context, fs afero.Fs, fi *files.FileInfo, extractor Extractor) (value any, err error) {
	defer func() {
		if state := recover(); state != nil {
			value, err = nil, fmt.Errorf("panic: %v", state)
		}
	}()
	return extractor.Extract(ctx, fs, fi)
}
