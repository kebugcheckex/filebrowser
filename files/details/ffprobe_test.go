package details

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/spf13/afero"

	"github.com/filebrowser/filebrowser/v2/files"
)

// probeJSON is what ffprobe prints for a short clip, with fields that must
// not reach the API: the input name, an encoder tag, a comment.
const probeJSON = `{
  "programs": [],
  "streams": [
    {"codec_name": "h264", "profile": "High", "codec_type": "video", "width": 320, "height": 240,
     "pix_fmt": "yuv420p", "avg_frame_rate": "30000/1001", "bit_rate": "180000",
     "disposition": {"attached_pic": 0}, "tags": {"language": "und", "handler_name": "VideoHandler"}},
    {"codec_name": "aac", "profile": "LC", "codec_type": "audio", "sample_rate": "48000", "channels": 2,
     "channel_layout": "stereo", "avg_frame_rate": "0/0", "bit_rate": "128000",
     "disposition": {"attached_pic": 0}, "tags": {"language": "eng"}},
    {"codec_name": "mjpeg", "codec_type": "video", "width": 64, "height": 64, "avg_frame_rate": "0/0",
     "disposition": {"attached_pic": 1}}
  ],
  "chapters": [{"id": 0}, {"id": 1}],
  "format": {"filename": "/srv/secret/clip.mp4", "format_name": "mov,mp4,m4a,3gp,3g2,mj2",
    "duration": "2.002000", "bit_rate": "311000",
    "tags": {"TITLE": "A clip", "artist": "Someone", "encoder": "Lavf61", "comment": "private note"}}
}`

var wantProbe = &Media{
	Duration:  2.002,
	Container: "mov,mp4,m4a,3gp,3g2,mj2",
	BitRate:   311000,
	Streams: []Stream{
		{Kind: "video", Codec: "h264", Profile: "High", Width: 320, Height: 240,
			FrameRate: "30000/1001", PixelFormat: "yuv420p", BitRate: 180000},
		{Kind: "audio", Codec: "aac", Profile: "LC", BitRate: 128000, Channels: 2,
			ChannelLayout: "stereo", SampleRate: 48000, Language: "eng"},
		{Kind: "video", Codec: "mjpeg", Width: 64, Height: 64, Cover: true},
	},
	Tags:     &MediaTags{Title: "A clip", Artist: "Someone"},
	Chapters: 2,
}

// fakeFFprobe writes a shell script that answers -protocols like an
// ffprobe with the fd protocol and runs body for a probe. $LOG is a folder
// it may write to.
func fakeFFprobe(t *testing.T, body string) (path, logDir string) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("the fake ffprobe is a shell script")
	}
	dir := t.TempDir()
	logDir = filepath.Join(dir, "log")
	if err := os.Mkdir(logDir, 0o755); err != nil {
		t.Fatal(err)
	}
	script := "#!/bin/sh\nPATH=/usr/bin:/bin\nLOG='" + logDir + "'\n" +
		"if [ \"$2\" = -protocols ]; then printf 'Supported file protocols:\\nInput:\\n  fd\\n  file\\nOutput:\\n  fd\\n'; exit 0; fi\n" +
		body + "\n"
	path = filepath.Join(dir, "ffprobe")
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return path, logDir
}

// printing makes a script body that prints out.
func printing(out string) string {
	return "cat <<'EOF'\n" + out + "\nEOF"
}

func newTestProber(t *testing.T, path string, cache Cache) *Prober {
	t.Helper()
	p, err := NewProber(context.Background(), path, cache)
	if err != nil || !p.Available() {
		t.Fatalf("NewProber: %v", err)
	}
	return p
}

// mediaScope is a user scope on disk with a video in it.
func mediaScope(t *testing.T, content string) afero.Fs {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "clip.mp4"), []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return files.NewFs(afero.NewOsFs(), dir, false)
}

func TestMediaDetails(t *testing.T) {
	path, _ := fakeFFprobe(t, printing(probeJSON))
	fs := mediaScope(t, "fake")
	got := extract(t, fs, "/clip.mp4", Options{Media: newTestProber(t, path, nil)})
	if !reflect.DeepEqual(got["media"], wantProbe) {
		t.Errorf("got %+v\nwant %+v", got["media"], wantProbe)
	}

	// Only the known fields come out.
	body, _ := json.Marshal(got)
	for _, leak := range []string{"secret", "private note", "Lavf", "handler_name", "filename", "programs"} {
		if bytes.Contains(body, []byte(leak)) {
			t.Errorf("response contains %q: %s", leak, body)
		}
	}
}

// Security: ffprobe gets the file on its standard input, a fixed argv with
// nothing from the user in it, and none of the server's environment.
func TestFFprobeInvocation(t *testing.T) {
	t.Setenv("FB_TEST_SECRET", "hunter2")
	path, logDir := fakeFFprobe(t, `printf '%s\n' "$@" > "$LOG/args"; env > "$LOG/env"; cat > "$LOG/stdin"; `+printing(probeJSON))
	prober := newTestProber(t, path, nil)

	for name, fs := range map[string]afero.Fs{
		"on disk":   mediaScope(t, "media content"),
		"in memory": memScope(t, "media content"),
	} {
		got := extract(t, fs, "/clip.mp4", Options{Media: prober})
		if got["media"] == nil {
			t.Fatalf("%s: no media: %v", name, got)
		}
		args := readLog(t, logDir, "args")
		want := strings.Join([]string{
			"-v", "error", "-hide_banner",
			"-protocol_whitelist", "fd",
			"-format_whitelist", ffprobeFormats,
			"-print_format", "json=compact=1",
			"-show_entries", ffprobeEntries,
			"-i", "fd:", "",
		}, "\n")
		if args != want {
			t.Errorf("%s: argv:\n%s\nwant:\n%s", name, args, want)
		}
		if env := readLog(t, logDir, "env"); strings.Contains(env, "hunter2") || strings.Contains(env, "HOME=") {
			t.Errorf("%s: the server's environment reached ffprobe:\n%s", name, env)
		}
		if stdin := readLog(t, logDir, "stdin"); stdin != "media content" {
			t.Errorf("%s: stdin = %q", name, stdin)
		}
	}
}

func memScope(t *testing.T, content string) afero.Fs {
	t.Helper()
	fs := afero.NewMemMapFs()
	if err := afero.WriteFile(fs, "/clip.mp4", []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return fs
}

func readLog(t *testing.T, dir, name string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestOSFileUnderUserFilesystems(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "share"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "share", "clip.mp4"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	user := files.NewFs(afero.NewOsFs(), dir, false)
	for name, fs := range map[string]afero.Fs{
		"scoped":         user,
		"following":      files.NewFs(afero.NewOsFs(), dir, true),
		"a public share": files.NewFs(user, "/share", false),
	} {
		p := "/share/clip.mp4"
		if name == "a public share" {
			p = "/clip.mp4"
		}
		f, err := fs.Open(p)
		if err != nil {
			t.Fatal(err)
		}
		if _, ok := osFile(f); !ok {
			t.Errorf("%s: no *os.File under %T", name, f)
		}
		_ = f.Close()
	}
}

func TestProbeTimesOut(t *testing.T) {
	path, _ := fakeFFprobe(t, "exec sleep 10")
	prober := newTestProber(t, path, nil)
	prober.timeout = 200 * time.Millisecond
	fs := mediaScope(t, "fake")
	start := time.Now()
	if _, err := prober.Probe(context.Background(), fs, fileInfo(t, fs, "/clip.mp4")); err == nil {
		t.Error("want an error from a probe that hangs")
	}
	if took := time.Since(start); took > 5*time.Second {
		t.Errorf("the probe took %v", took)
	}
}

func TestProbeOutputIsCapped(t *testing.T) {
	path, _ := fakeFFprobe(t, "head -c 6000000 /dev/zero")
	prober := newTestProber(t, path, nil)
	fs := mediaScope(t, "fake")
	if _, err := prober.Probe(context.Background(), fs, fileInfo(t, fs, "/clip.mp4")); err == nil {
		t.Error("want an error from a probe that prints too much")
	}
}

func TestProbeFailureLeavesMediaOut(t *testing.T) {
	path, _ := fakeFFprobe(t, "echo 'fd:: Invalid data found when processing input' >&2; exit 1")
	fs := mediaScope(t, "fake")
	if got := extract(t, fs, "/clip.mp4", Options{Media: newTestProber(t, path, nil)}); len(got) != 0 {
		t.Errorf("got %v, want nothing", got)
	}
}

func TestAtMostTwoProbesAtOnce(t *testing.T) {
	// Each probe makes a file while it runs; the most files seen at once
	// is the concurrency.
	path, logDir := fakeFFprobe(t, `f="$LOG/run.$$"; : > "$f"; ls "$LOG" | grep -c '^run\.' >> "$LOG/seen"; sleep 0.3; rm "$f"; `+printing(probeJSON))
	prober := newTestProber(t, path, nil)
	fs := mediaScope(t, "fake")
	fi := fileInfo(t, fs, "/clip.mp4")
	var wg sync.WaitGroup
	for range 6 {
		wg.Go(func() {
			if _, err := prober.Probe(context.Background(), fs, fi); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	seen := strings.Fields(readLog(t, logDir, "seen"))
	if len(seen) != 6 {
		t.Fatalf("%d probes ran, want 6", len(seen))
	}
	for _, n := range seen {
		if n != "1" && n != "2" {
			t.Errorf("%s probes ran at once, want at most %d", n, maxProbes)
		}
	}
}

type memCache struct {
	mu     sync.Mutex
	values map[string][]byte
}

func (c *memCache) Store(_ context.Context, key string, value []byte) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.values[key] = value
	return nil
}

func (c *memCache) Load(_ context.Context, key string) ([]byte, bool, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	v, ok := c.values[key]
	return v, ok, nil
}

func TestProbesAreCached(t *testing.T) {
	path, logDir := fakeFFprobe(t, `echo run >> "$LOG/runs"; `+printing(probeJSON))
	cache := &memCache{values: map[string][]byte{}}
	prober := newTestProber(t, path, cache)
	fs := mediaScope(t, "fake")
	probe := func() *Media {
		t.Helper()
		media, err := prober.Probe(context.Background(), fs, fileInfo(t, fs, "/clip.mp4"))
		if err != nil {
			t.Fatal(err)
		}
		return media
	}
	first, second := probe(), probe()
	if !reflect.DeepEqual(first, wantProbe) || !reflect.DeepEqual(second, wantProbe) {
		t.Errorf("got %+v and %+v", first, second)
	}
	if runs := strings.Count(readLog(t, logDir, "runs"), "run"); runs != 1 {
		t.Errorf("ffprobe ran %d times, want once", runs)
	}

	// A changed file is probed again.
	if err := afero.WriteFile(fs, "/clip.mp4", []byte("longer content"), 0o644); err != nil {
		t.Fatal(err)
	}
	probe()
	if runs := strings.Count(readLog(t, logDir, "runs"), "run"); runs != 2 {
		t.Errorf("ffprobe ran %d times, want twice", runs)
	}
}

func TestMediaUnavailableWithoutFFprobe(t *testing.T) {
	prober, err := NewProber(context.Background(), filepath.Join(t.TempDir(), "ffprobe"), nil)
	if err == nil || prober.Available() {
		t.Fatalf("want no ffprobe, got %q, %v", prober.Path(), err)
	}
	fs := mediaScope(t, "fake")
	got := extract(t, fs, "/clip.mp4", Options{Media: prober})
	if want := (Details{"unavailable": []string{"media"}}); !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}

	// Turned off, media files have no details at all.
	if got := extract(t, fs, "/clip.mp4", Options{}); len(got) != 0 {
		t.Errorf("disabled: got %v", got)
	}
}

// An ffprobe without the fd protocol would need a path, so it is not used.
func TestOldFFprobeIsNotUsed(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the fake ffprobe is a shell script")
	}
	path := filepath.Join(t.TempDir(), "ffprobe")
	script := "#!/bin/sh\nprintf 'Supported file protocols:\\nInput:\\n  file\\n  pipe\\nOutput:\\n  fd\\n'\n"
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	prober, err := NewProber(context.Background(), path, nil)
	if err == nil || prober.Available() {
		t.Errorf("want an ffprobe without fd input refused, got %v", err)
	}
}

func TestParseProbeBounds(t *testing.T) {
	long := strings.Repeat("é", maxTag)
	out := `{"streams":[{"codec_type":"audio","width":-5,"bit_rate":"-1","sample_rate":"N/A"}],` +
		`"format":{"format_name":"wav","duration":"N/A","tags":{"title":"` + long + `","artist":"\u0000ok"}}}`
	media, err := parseProbe([]byte(out))
	if err != nil {
		t.Fatal(err)
	}
	if media.Tags == nil || len(media.Tags.Title) > maxTag || !strings.HasPrefix(long, media.Tags.Title) {
		t.Errorf("title not clipped on a character: %d bytes", len(media.Tags.Title))
	}
	if s := media.Streams[0]; s.Width != 0 || s.BitRate != 0 || s.SampleRate != 0 || media.Duration != 0 {
		t.Errorf("bad numbers kept: %+v, duration %v", s, media.Duration)
	}
	if _, err := parseProbe([]byte(`{}`)); err == nil {
		t.Error("want an error for output without media")
	}
	if _, err := parseProbe([]byte(`not json`)); err == nil {
		t.Error("want an error for output that is not JSON")
	}
}

// realFFprobe returns a Prober for the ffprobe on PATH, and the ffmpeg
// next to it that makes the samples, or skips the test.
func realFFprobe(t *testing.T) *Prober {
	t.Helper()
	prober, err := NewProber(context.Background(), "", nil)
	if err != nil {
		t.Skipf("no usable ffprobe: %v", err)
	}
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("no ffmpeg to make the samples")
	}
	return prober
}

func ffmpeg(t *testing.T, args ...string) {
	t.Helper()
	out, err := exec.Command("ffmpeg", append([]string{"-v", "error", "-y"}, args...)...).CombinedOutput()
	if err != nil {
		t.Skipf("ffmpeg cannot make the sample: %v: %s", err, out)
	}
}

func TestRealFFprobe(t *testing.T) {
	prober := realFFprobe(t)
	dir := t.TempDir()
	// The MP4 index is written at the end, so reading it needs a seekable
	// input: the descriptor itself, not a pipe.
	ffmpeg(t, "-f", "lavfi", "-i", "testsrc=duration=1:size=64x48:rate=10",
		"-f", "lavfi", "-i", "sine=duration=1:sample_rate=8000",
		"-c:v", "mpeg4", "-c:a", "aac", "-metadata", "title=Test clip",
		filepath.Join(dir, "clip.mp4"))
	fs := files.NewFs(afero.NewOsFs(), dir, false)

	media, err := prober.Probe(context.Background(), fs, fileInfo(t, fs, "/clip.mp4"))
	if err != nil {
		t.Fatal(err)
	}
	if media.Container != "mov,mp4,m4a,3gp,3g2,mj2" || media.Duration < 0.9 || media.Tags == nil || media.Tags.Title != "Test clip" || len(media.Streams) != 2 {
		t.Fatalf("got %+v", media)
	}
	if v := media.Streams[0]; v.Kind != "video" || v.Codec != "mpeg4" || v.Width != 64 || v.Height != 48 || v.FrameRate != "10/1" {
		t.Errorf("video: %+v", v)
	}
	if a := media.Streams[1]; a.Kind != "audio" || a.Codec != "aac" || a.SampleRate != 8000 || a.Channels != 1 {
		t.Errorf("audio: %+v", a)
	}
}

// Security: a file that names other files, such as an HLS playlist or an
// ffconcat list given a video's name, does not make ffprobe read them.
//
// With the fd: input, FFmpeg itself already refuses these: HLS is not
// detected without a playlist extension, the concat demuxer's safe mode
// refuses absolute names, and a relative name resolves to "fd:secret.mp3".
// The protocol and format whitelists, which TestFFprobeInvocation pins, are
// the layer behind those checks. This test guards the whole invocation, for
// instance against a change to an input given by path.
func TestRealFFprobeReadsOnlyTheFile(t *testing.T) {
	prober := realFFprobe(t)
	root := t.TempDir()
	scope := filepath.Join(root, "user")
	if err := os.Mkdir(scope, 0o755); err != nil {
		t.Fatal(err)
	}
	outside := filepath.Join(root, "secret.mp3")
	ffmpeg(t, "-f", "lavfi", "-i", "sine=duration=1", "-metadata", "title=SECRET", outside)
	// ffprobe runs in the temporary folder, where a relative name would be
	// looked up if the input were a path.
	t.Setenv("TMPDIR", root)

	for name, content := range map[string]string{
		"playlist.mp4": "#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nsecret.mp3\n#EXTINF:1,\n" + outside + "\n#EXT-X-ENDLIST\n",
		"concat.mp4":   "ffconcat version 1.0\nfile 'secret.mp3'\nfile '" + outside + "'\n",
	} {
		if err := os.WriteFile(filepath.Join(scope, name), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
		fs := files.NewFs(afero.NewOsFs(), scope, false)
		media, err := prober.Probe(context.Background(), fs, fileInfo(t, fs, "/"+name))
		if err == nil {
			body, _ := json.Marshal(media)
			if bytes.Contains(body, []byte("SECRET")) || bytes.Contains(body, []byte("mp3")) {
				t.Errorf("%s: read the file it names: %s", name, body)
			}
		} else if errors.Is(err, context.DeadlineExceeded) {
			t.Errorf("%s: %v", name, err)
		}
	}
}
