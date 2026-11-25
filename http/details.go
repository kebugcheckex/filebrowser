package fbhttp

import (
	"net/http"
	"os"

	"github.com/filebrowser/filebrowser/v2/files"
	"github.com/filebrowser/filebrowser/v2/files/details"
)

// detailsGetHandler reads what a file's content says about it, for the
// Details tab of the properties dialog: the size and EXIF data of an image,
// the lines of a text file, the entries of a zip archive, and, through
// prober, the streams of a video or an audio file. The values come
// from the content, so it needs the download permission, like the
// checksums. A file the rules hide does not exist, as in the listing.
//
// A file whose details cannot be read still answers 200 with nothing in
// it: one broken file must not turn the dialog into an error.
//
// A nil prober leaves the media details out (--disableMediaInfo).
func detailsGetHandler(prober *details.Prober) handleFunc {
	return withUser(func(w http.ResponseWriter, r *http.Request, d *data) (int, error) {
		if !d.user.Perm.Download {
			return http.StatusForbidden, nil
		}
		p := r.URL.Path
		if p == "" {
			p = "/"
		}
		if !d.Check(p) {
			return http.StatusNotFound, nil
		}

		// Follows a link inside the scope; the scoped fs refuses one that
		// leaves it, and a broken one does not exist.
		info, err := d.user.Fs.Stat(p)
		if err != nil {
			return errToStatus(err), err
		}
		if info.IsDir() {
			return http.StatusBadRequest, nil
		}
		// Devices, sockets and pipes are never opened: reading a pipe blocks.
		if !info.Mode().IsRegular() {
			return renderJSON(w, r, details.Details{})
		}

		file, err := files.NewFileInfo(&files.FileOptions{
			Fs:         d.user.Fs,
			Path:       p,
			Modify:     d.user.Perm.Modify,
			Expand:     true,
			ReadHeader: d.server.TypeDetectionByHeader,
			Checker:    d,
		})
		if err != nil {
			if os.IsPermission(err) {
				return http.StatusNotFound, nil
			}
			return errToStatus(err), err
		}

		extractors := details.Extractors(details.Options{
			ImageResolution: d.server.ImageResolutionCal,
			Media:           prober,
		})
		return renderJSON(w, r, details.Extract(r.Context(), d.user.Fs, file, extractors))
	})
}
