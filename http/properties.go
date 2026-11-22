package fbhttp

import (
	"net/http"

	"github.com/filebrowser/filebrowser/v2/files"
)

// propertiesGetHandler describes one item for the properties dialog: the
// stat-level fields the listing lacks. It reads no content beyond what the
// listing reads to detect the type, except the image resolution, which
// needs the download permission. The owner names server accounts and is
// for admins only.
var propertiesGetHandler = withUser(func(w http.ResponseWriter, r *http.Request, d *data) (int, error) {
	props, err := files.NewProperties(&files.PropertiesOptions{
		Fs:         d.user.Fs,
		Path:       r.URL.Path,
		Checker:    d,
		ReadHeader: d.server.TypeDetectionByHeader,
		Owner:      d.user.Perm.Admin,
		Resolution: d.user.Perm.Download,
	})
	if err != nil {
		return errToStatus(err), err
	}
	return renderJSON(w, r, props)
})
