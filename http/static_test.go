package fbhttp

import (
	"bytes"
	"compress/gzip"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"testing/fstest"

	"github.com/asdine/storm/v3"

	"github.com/filebrowser/filebrowser/v2/auth"
	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/storage/bolt"
)

func gzipBytes(t *testing.T, s string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := gzip.NewWriter(&buf)
	if _, err := zw.Write([]byte(s)); err != nil {
		t.Fatalf("gzip write: %v", err)
	}
	if err := zw.Close(); err != nil {
		t.Fatalf("gzip close: %v", err)
	}
	return buf.Bytes()
}

func uiTestFS(t *testing.T, name string) fs.FS {
	t.Helper()
	return fstest.MapFS{
		"public/index.html": {Data: []byte(name + " index static=[{[ .StaticURL ]}] ui=[{[ .UIBaseURL ]}]")},
		"assets/x.js.gz":    {Data: gzipBytes(t, name+" script")},
		"img/logo.svg":      {Data: []byte(name + " logo")},
	}
}

func newUITestHandler(t *testing.T, baseURL string, vueFs, reactFs fs.FS) http.Handler {
	t.Helper()

	db, err := storm.Open(filepath.Join(t.TempDir(), "db"))
	if err != nil {
		t.Fatalf("failed to open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	st, err := bolt.NewStorage(db)
	if err != nil {
		t.Fatalf("failed to get storage: %v", err)
	}
	if err := st.Settings.Save(&settings.Settings{
		Key:        []byte("key"),
		AuthMethod: auth.MethodJSONAuth,
	}); err != nil {
		t.Fatalf("failed to save settings: %v", err)
	}
	if err := st.Auth.Save(&auth.JSONAuth{}); err != nil {
		t.Fatalf("failed to save auther: %v", err)
	}

	server := &settings.Server{Root: t.TempDir(), BaseURL: baseURL}
	h, err := NewHandler(nil, nil, nil, st, server, vueFs, reactFs)
	if err != nil {
		t.Fatalf("failed to build handler: %v", err)
	}
	return h
}

func TestUIRouting(t *testing.T) {
	t.Parallel()

	testCases := map[string]struct {
		baseURL    string
		noReact    bool
		path       string
		wantStatus int
		wantBody   string
		wantCSP    bool
	}{
		"Vue index at a files path": {
			path:       "/files/a",
			wantStatus: http.StatusOK,
			wantBody:   "vue index static=/static ui=",
		},
		"Vue index at the root": {
			path:       "/",
			wantStatus: http.StatusOK,
			wantBody:   "vue index static=/static ui=",
		},
		"React index at a files path": {
			path:       "/v2/files/a",
			wantStatus: http.StatusOK,
			wantBody:   "react index static=/v2/static ui=/v2",
		},
		"React index at the prefix root": {
			path:       "/v2/",
			wantStatus: http.StatusOK,
			wantBody:   "react index static=/v2/static ui=/v2",
		},
		"React index at the bare prefix": {
			path:       "/v2",
			wantStatus: http.StatusOK,
			wantBody:   "react index static=/v2/static ui=/v2",
		},
		"Path that only starts with the prefix text goes to Vue": {
			path:       "/v2x/files",
			wantStatus: http.StatusOK,
			wantBody:   "vue index static=/static ui=",
		},
		"Vue script from the Vue FS": {
			path:       "/static/assets/x.js",
			wantStatus: http.StatusOK,
			wantBody:   "vue script",
			wantCSP:    true,
		},
		"React script from the React FS": {
			path:       "/v2/static/assets/x.js",
			wantStatus: http.StatusOK,
			wantBody:   "react script",
			wantCSP:    true,
		},
		"React non-script file from the React FS": {
			path:       "/v2/static/img/logo.svg",
			wantStatus: http.StatusOK,
			wantBody:   "react logo",
			wantCSP:    true,
		},
		"React index under a base URL": {
			baseURL:    "/filebrowser",
			path:       "/filebrowser/v2/files/a",
			wantStatus: http.StatusOK,
			wantBody:   "react index static=/filebrowser/v2/static ui=/filebrowser/v2",
		},
		"Vue index under a base URL": {
			baseURL:    "/filebrowser",
			path:       "/filebrowser/files/a",
			wantStatus: http.StatusOK,
			wantBody:   "vue index static=/filebrowser/static ui=/filebrowser",
		},
		"React script under a base URL": {
			baseURL:    "/filebrowser",
			path:       "/filebrowser/v2/static/assets/x.js",
			wantStatus: http.StatusOK,
			wantBody:   "react script",
			wantCSP:    true,
		},
		"Unbuilt React UI returns 404": {
			noReact:    true,
			path:       "/v2/files/a",
			wantStatus: http.StatusNotFound,
		},
		"Unbuilt React UI leaves Vue working": {
			noReact:    true,
			path:       "/files/a",
			wantStatus: http.StatusOK,
			wantBody:   "vue index static=/static ui=",
		},
	}

	for name, tc := range testCases {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			reactFs := uiTestFS(t, "react")
			if tc.noReact {
				reactFs = fstest.MapFS{".gitkeep": {}}
			}
			h := newUITestHandler(t, tc.baseURL, uiTestFS(t, "vue"), reactFs)

			req := httptest.NewRequest(http.MethodGet, tc.path, http.NoBody)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)

			if rec.Code != tc.wantStatus {
				t.Fatalf("status: want %d, got %d (body %q)", tc.wantStatus, rec.Code, rec.Body.String())
			}
			if tc.wantBody != "" && rec.Body.String() != tc.wantBody {
				t.Errorf("body: want %q, got %q", tc.wantBody, rec.Body.String())
			}
			csp := rec.Header().Get("Content-Security-Policy")
			if tc.wantCSP && csp == "" {
				t.Errorf("want a Content-Security-Policy header, got none")
			}
			if !tc.wantCSP && csp != "" {
				t.Errorf("want no Content-Security-Policy header, got %q", csp)
			}
		})
	}
}
