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

func uiTestFS(t *testing.T) fs.FS {
	t.Helper()
	return fstest.MapFS{
		"public/index.html": {Data: []byte("index static=[{[ .StaticURL ]}] ui=[{[ .UIBaseURL ]}]")},
		"assets/x.js.gz":    {Data: gzipBytes(t, "script")},
		"img/logo.svg":      {Data: []byte("logo")},
	}
}

func newUITestHandler(t *testing.T, baseURL string, assetsFs fs.FS) http.Handler {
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
	h, err := NewHandler(nil, nil, nil, st, server, assetsFs, nil)
	if err != nil {
		t.Fatalf("failed to build handler: %v", err)
	}
	return h
}

func TestUIRouting(t *testing.T) {
	t.Parallel()

	testCases := map[string]struct {
		baseURL      string
		unbuilt      bool
		path         string
		wantStatus   int
		wantBody     string
		wantLocation string
		wantCSP      bool
	}{
		"Index at a files path": {
			path:       "/files/a",
			wantStatus: http.StatusOK,
			wantBody:   "index static=/static ui=",
		},
		"Index at the root": {
			path:       "/",
			wantStatus: http.StatusOK,
			wantBody:   "index static=/static ui=",
		},
		"Script from the assets FS": {
			path:       "/static/assets/x.js",
			wantStatus: http.StatusOK,
			wantBody:   "script",
			wantCSP:    true,
		},
		"Non-script file from the assets FS": {
			path:       "/static/img/logo.svg",
			wantStatus: http.StatusOK,
			wantBody:   "logo",
			wantCSP:    true,
		},
		"Index under a base URL": {
			baseURL:    "/filebrowser",
			path:       "/filebrowser/files/a",
			wantStatus: http.StatusOK,
			wantBody:   "index static=/filebrowser/static ui=/filebrowser",
		},
		"Script under a base URL": {
			baseURL:    "/filebrowser",
			path:       "/filebrowser/static/assets/x.js",
			wantStatus: http.StatusOK,
			wantBody:   "script",
			wantCSP:    true,
		},
		"Legacy prefix redirects a files path": {
			path:         "/v2/files/a%23b/?x=1",
			wantStatus:   http.StatusFound,
			wantLocation: "/files/a%23b/?x=1",
		},
		"Legacy prefix root redirects to the root": {
			path:         "/v2/",
			wantStatus:   http.StatusFound,
			wantLocation: "/",
		},
		"Bare legacy prefix redirects to the root": {
			path:         "/v2",
			wantStatus:   http.StatusFound,
			wantLocation: "/",
		},
		"Legacy prefix redirect keeps the base URL": {
			baseURL:      "/filebrowser",
			path:         "/filebrowser/v2/share/abc",
			wantStatus:   http.StatusFound,
			wantLocation: "/filebrowser/share/abc",
		},
		"Legacy prefix redirect keeps an encoded backslash": {
			path:         "/v2/%5C/evil.example",
			wantStatus:   http.StatusFound,
			wantLocation: "/%5C/evil.example",
		},
		"Path that only starts with the legacy prefix text is not redirected": {
			path:       "/v2x/files",
			wantStatus: http.StatusOK,
			wantBody:   "index static=/static ui=",
		},
		"Unbuilt UI returns 404": {
			unbuilt:    true,
			path:       "/files/a",
			wantStatus: http.StatusNotFound,
		},
	}

	for name, tc := range testCases {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			assetsFs := uiTestFS(t)
			if tc.unbuilt {
				assetsFs = fstest.MapFS{".gitkeep": {}}
			}
			h := newUITestHandler(t, tc.baseURL, assetsFs)

			req := httptest.NewRequest(http.MethodGet, tc.path, http.NoBody)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)

			if rec.Code != tc.wantStatus {
				t.Fatalf("status: want %d, got %d (body %q)", tc.wantStatus, rec.Code, rec.Body.String())
			}
			if tc.wantBody != "" && rec.Body.String() != tc.wantBody {
				t.Errorf("body: want %q, got %q", tc.wantBody, rec.Body.String())
			}
			if got := rec.Header().Get("Location"); got != tc.wantLocation {
				t.Errorf("location: want %q, got %q", tc.wantLocation, got)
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

// The router cleans "//" out of paths before the not-found handler runs, so
// these call the redirect directly to check that it never hands the browser a
// protocol-relative URL on its own.
func TestRedirectFromLegacyUIPrefixStaysOnSite(t *testing.T) {
	t.Parallel()

	testCases := []struct {
		baseURL string
		path    string
		want    string
	}{
		{"", "/v2//evil.example/x", "/evil.example/x"},
		// EscapedPath encodes a backslash, which browsers do not read as "/".
		{"", `/v2/\evil.example/x`, "/%5Cevil.example/x"},
		{"", `/v2/\/evil.example`, "/%5C/evil.example"},
		{"/fb", "/v2//evil.example", "/fb/evil.example"},
	}

	for _, tc := range testCases {
		req := httptest.NewRequest(http.MethodGet, "/", http.NoBody)
		req.URL.Path = tc.path
		rec := httptest.NewRecorder()
		redirectFromLegacyUIPrefix(rec, req, tc.baseURL)

		if rec.Code != http.StatusFound {
			t.Errorf("%q: status: want %d, got %d", tc.path, http.StatusFound, rec.Code)
		}
		if got := rec.Header().Get("Location"); got != tc.want {
			t.Errorf("%q: location: want %q, got %q", tc.path, tc.want, got)
		}
	}
}
