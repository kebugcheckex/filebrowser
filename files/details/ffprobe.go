package details

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/spf13/afero"

	"github.com/filebrowser/filebrowser/v2/files"
)

// ErrUnavailable is what an extractor returns when it applies to the file
// but the server cannot run it, such as the media details without ffprobe.
// The response then lists the extractor under "unavailable".
var ErrUnavailable = errors.New("unavailable on this server")

// Media is what ffprobe says about an audio or video file. Only these
// fields are copied out of its output, so a newer ffprobe cannot add
// anything to the API by accident.
type Media struct {
	// Duration is in seconds.
	Duration  float64    `json:"duration,omitempty"`
	Container string     `json:"container,omitempty"`
	BitRate   int64      `json:"bitRate,omitempty"`
	Streams   []Stream   `json:"streams"`
	Tags      *MediaTags `json:"tags,omitempty"`
	Chapters  int        `json:"chapters,omitempty"`
}

// Stream is one stream of a media file.
type Stream struct {
	// Kind is video, audio, subtitle, data or attachment.
	Kind    string `json:"kind"`
	Codec   string `json:"codec,omitempty"`
	Profile string `json:"profile,omitempty"`
	Width   int    `json:"width,omitempty"`
	Height  int    `json:"height,omitempty"`
	// FrameRate is a fraction, such as "30000/1001".
	FrameRate     string `json:"frameRate,omitempty"`
	PixelFormat   string `json:"pixelFormat,omitempty"`
	BitRate       int64  `json:"bitRate,omitempty"`
	Channels      int    `json:"channels,omitempty"`
	ChannelLayout string `json:"channelLayout,omitempty"`
	SampleRate    int    `json:"sampleRate,omitempty"`
	Language      string `json:"language,omitempty"`
	// Cover marks a picture attached to the file, such as an album cover,
	// which ffprobe lists as a video stream.
	Cover bool `json:"cover,omitempty"`
}

// MediaTags are the container's tags that describe the content.
type MediaTags struct {
	Title  string `json:"title,omitempty"`
	Artist string `json:"artist,omitempty"`
	Album  string `json:"album,omitempty"`
	Date   string `json:"date,omitempty"`
	Track  string `json:"track,omitempty"`
}

const (
	// maxProbes is how many ffprobe processes the server runs at once.
	maxProbes = 2
	// maxProbeOutput caps what is read from ffprobe's stdout.
	maxProbeOutput = 4 << 20
	// maxStderr caps what is kept of ffprobe's stderr, for the log only.
	maxStderr = 4 << 10
	// maxTag caps the length of a tag, in bytes.
	maxTag = 1 << 10
	// mediaCacheVersion changes when Media does, so old entries are not read.
	mediaCacheVersion = 1
)

// ffprobeFormats are the demuxers ffprobe may use. It leaves out the ones
// that open other files or URLs named inside the file, such as hls, dash,
// concat, image2 and imf; the protocol whitelist would refuse those reads
// anyway, and this keeps the demuxers from being tried. Keep it in step
// with DEMUXERS in docker/ffprobe/build.sh.
const ffprobeFormats = "mov,matroska,avi,asf,flv,live_flv,mpegts,mpegps,mpegvideo,m4v,h264,hevc,vvc,obu,ivf," +
	"mp3,aac,ac3,eac3,dts,dtshd,truehd,mlp,flac,ogg,wav,w64,aiff,ape,wv,tta,mpc,mpc8,amr,amrnb,amrwb," +
	"au,caf,dsf,iff,rm,mxf,nut,gxf,dv,wtv,yuv4mpegpipe,xwma,loas,tak,voc"

// ffprobeEntries are the only fields ffprobe is asked to print.
const ffprobeEntries = "format=format_name,duration,bit_rate:format_tags" +
	":stream=codec_type,codec_name,profile,width,height,avg_frame_rate,pix_fmt,bit_rate,channels,channel_layout,sample_rate" +
	":stream_tags=language:stream_disposition=attached_pic:chapter=id"

// Cache stores what was probed, keyed by the file's real path, size and
// modification time. diskcache.Interface is one.
type Cache interface {
	Store(ctx context.Context, key string, value []byte) error
	Load(ctx context.Context, key string) ([]byte, bool, error)
}

// Prober runs ffprobe, a few at a time. It is shared by the whole server.
// A Prober without a binary is one where ffprobe was not found: the media
// details are then unavailable.
type Prober struct {
	path    string
	slots   chan struct{}
	cache   Cache
	timeout time.Duration
}

// NewProber finds ffprobe: the binary at path, or the one named ffprobe on
// the PATH when path is empty. It checks that the binary can read a file
// descriptor, which needs FFmpeg 6.0 or later. When it cannot be used, the
// Prober it returns has no binary and the error says why. cache may be nil.
func NewProber(ctx context.Context, path string, cache Cache) (*Prober, error) {
	p := &Prober{slots: make(chan struct{}, maxProbes), cache: cache, timeout: Timeout}
	if path == "" {
		path = "ffprobe"
	}
	found, err := exec.LookPath(path)
	if err != nil {
		return p, err
	}
	ok, err := readsDescriptors(ctx, found)
	if err != nil {
		return p, fmt.Errorf("%s: %w", found, err)
	}
	if !ok {
		return p, fmt.Errorf("%s has no fd protocol; FFmpeg 6.0 or later is needed", found)
	}
	p.path = found
	return p, nil
}

// Path is the ffprobe binary, or "" when there is none.
func (p *Prober) Path() string { return p.path }

// Available tells whether there is an ffprobe to run.
func (p *Prober) Available() bool { return p != nil && p.path != "" }

// readsDescriptors tells whether ffprobe lists fd among its input protocols.
func readsDescriptors(ctx context.Context, path string) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, path, "-hide_banner", "-protocols")
	cmd.Env = []string{}
	cmd.Dir = os.TempDir()
	cmd.WaitDelay = time.Second
	var out limitedBuffer
	out.limit = 64 << 10
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return false, err
	}
	input := false
	for _, line := range strings.Split(out.String(), "\n") {
		switch line = strings.TrimSpace(line); {
		case strings.HasPrefix(line, "Input:"):
			input = true
		case strings.HasPrefix(line, "Output:"):
			input = false
		case input && line == "fd":
			return true, nil
		}
	}
	return false, nil
}

type mediaExtractor struct {
	prober *Prober
}

func (mediaExtractor) Name() string { return "media" }

func (mediaExtractor) Applies(fi *files.FileInfo) bool {
	return fi.Type == "video" || fi.Type == "audio"
}

func (e mediaExtractor) Extract(ctx context.Context, fs afero.Fs, fi *files.FileInfo) (any, error) {
	if !e.prober.Available() {
		return nil, ErrUnavailable
	}
	return e.prober.Probe(ctx, fs, fi)
}

// Probe describes the media file fi. The file is opened here, through the
// user's fs, and ffprobe reads it from its standard input: it is never given
// a path, so it cannot be pointed at another file, and the protocol
// whitelist keeps it from opening anything else.
func (p *Prober) Probe(ctx context.Context, fs afero.Fs, fi *files.FileInfo) (*Media, error) {
	f, err := fs.Open(fi.Path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	// What was opened, which a link or a rename may have changed since
	// fi was made.
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("not a regular file")
	}

	key := fmt.Sprintf("media/v%d/%s/%d/%d", mediaCacheVersion, fi.RealPath(), info.Size(), info.ModTime().UnixNano())
	if media, ok := p.cached(ctx, key); ok {
		return media, nil
	}

	select {
	case p.slots <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	defer func() { <-p.slots }()

	out, err := p.run(ctx, f)
	if err != nil {
		return nil, err
	}
	media, err := parseProbe(out)
	if err != nil {
		return nil, err
	}
	if p.cache != nil {
		if value, err := json.Marshal(media); err == nil {
			// The request may be gone; the result is still worth keeping.
			_ = p.cache.Store(context.WithoutCancel(ctx), key, value)
		}
	}
	return media, nil
}

func (p *Prober) cached(ctx context.Context, key string) (*Media, bool) {
	if p.cache == nil {
		return nil, false
	}
	value, ok, err := p.cache.Load(ctx, key)
	if err != nil || !ok {
		return nil, false
	}
	var media Media
	if json.Unmarshal(value, &media) != nil {
		return nil, false
	}
	return &media, true
}

// run runs ffprobe on f and returns its JSON. The process gets no
// environment, no shell, and nothing on its command line that comes from
// the user. It is killed after Timeout, or when it prints more than
// maxProbeOutput.
func (p *Prober) run(ctx context.Context, f afero.File) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, p.timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, p.path,
		"-v", "error", "-hide_banner",
		"-protocol_whitelist", "fd",
		"-format_whitelist", ffprobeFormats,
		"-print_format", "json=compact=1",
		"-show_entries", ffprobeEntries,
		"-i", "fd:",
	)
	cmd.Env = []string{}
	cmd.Dir = os.TempDir()
	cmd.WaitDelay = time.Second
	// An *os.File is handed over as the descriptor itself, so ffprobe can
	// seek, which a file whose index is at the end needs. Anything else is
	// copied through a pipe.
	if osFile, ok := osFile(f); ok {
		cmd.Stdin = osFile
	} else {
		cmd.Stdin = f
	}
	var stderr limitedBuffer
	stderr.limit = maxStderr
	cmd.Stderr = &stderr
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	out, readErr := io.ReadAll(io.LimitReader(stdout, maxProbeOutput+1))
	if len(out) > maxProbeOutput {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		return nil, errors.New("ffprobe printed too much")
	}
	if err := cmd.Wait(); err != nil {
		if ctx.Err() != nil {
			return nil, fmt.Errorf("ffprobe: %w", ctx.Err())
		}
		// stderr names nothing but "fd:", and goes to the log only.
		return nil, fmt.Errorf("ffprobe: %w: %s", err, strings.TrimSpace(stderr.String()))
	}
	if readErr != nil {
		return nil, readErr
	}
	return out, nil
}

// osFile finds the *os.File under the files of the user filesystems, which
// wrap it once per base path.
func osFile(f afero.File) (*os.File, bool) {
	for range 16 {
		switch v := f.(type) {
		case *os.File:
			return v, true
		case *afero.BasePathFile:
			f = v.File
		default:
			return nil, false
		}
	}
	return nil, false
}

// probeOutput is the part of ffprobe's JSON that is read.
type probeOutput struct {
	Format struct {
		FormatName string            `json:"format_name"`
		Duration   string            `json:"duration"`
		BitRate    string            `json:"bit_rate"`
		Tags       map[string]string `json:"tags"`
	} `json:"format"`
	Streams []struct {
		CodecType     string            `json:"codec_type"`
		CodecName     string            `json:"codec_name"`
		Profile       string            `json:"profile"`
		Width         int               `json:"width"`
		Height        int               `json:"height"`
		AvgFrameRate  string            `json:"avg_frame_rate"`
		PixFmt        string            `json:"pix_fmt"`
		BitRate       string            `json:"bit_rate"`
		Channels      int               `json:"channels"`
		ChannelLayout string            `json:"channel_layout"`
		SampleRate    string            `json:"sample_rate"`
		Tags          map[string]string `json:"tags"`
		Disposition   map[string]int    `json:"disposition"`
	} `json:"streams"`
	Chapters []json.RawMessage `json:"chapters"`
}

func parseProbe(out []byte) (*Media, error) {
	var probe probeOutput
	if err := json.Unmarshal(out, &probe); err != nil {
		return nil, fmt.Errorf("ffprobe output: %w", err)
	}
	if probe.Format.FormatName == "" && len(probe.Streams) == 0 {
		return nil, errors.New("ffprobe found no media")
	}
	media := &Media{
		Container: short(probe.Format.FormatName),
		BitRate:   positiveInt(probe.Format.BitRate),
		Streams:   []Stream{},
		Chapters:  len(probe.Chapters),
	}
	tags := MediaTags{
		Title:  tag(probe.Format.Tags, "title"),
		Artist: tag(probe.Format.Tags, "artist"),
		Album:  tag(probe.Format.Tags, "album"),
		Date:   tag(probe.Format.Tags, "date"),
		Track:  tag(probe.Format.Tags, "track"),
	}
	if tags != (MediaTags{}) {
		media.Tags = &tags
	}
	if d, err := strconv.ParseFloat(probe.Format.Duration, 64); err == nil && d > 0 && d < 1e12 {
		media.Duration = d
	}
	for _, s := range probe.Streams {
		stream := Stream{
			Kind:          short(s.CodecType),
			Codec:         short(s.CodecName),
			Profile:       short(s.Profile),
			Width:         max(s.Width, 0),
			Height:        max(s.Height, 0),
			FrameRate:     frameRate(s.AvgFrameRate),
			PixelFormat:   short(s.PixFmt),
			BitRate:       positiveInt(s.BitRate),
			Channels:      max(s.Channels, 0),
			ChannelLayout: short(s.ChannelLayout),
			SampleRate:    int(positiveInt(s.SampleRate)),
			Cover:         s.Disposition["attached_pic"] == 1,
		}
		if lang := tag(s.Tags, "language"); lang != "und" {
			stream.Language = short(lang)
		}
		if stream.Kind == "" {
			stream.Kind = "data"
		}
		media.Streams = append(media.Streams, stream)
	}
	return media, nil
}

// tag finds a tag whatever its case: Matroska writes TITLE, MP4 title.
func tag(tags map[string]string, name string) string {
	if v, ok := tags[name]; ok {
		return clip(v, maxTag)
	}
	for k, v := range tags {
		if strings.EqualFold(k, name) {
			return clip(v, maxTag)
		}
	}
	return ""
}

func short(s string) string { return clip(s, 128) }

// clip cuts s to at most n bytes without splitting a character.
func clip(s string, n int) string {
	s = strings.ToValidUTF8(s, "�")
	if len(s) <= n {
		return s
	}
	for n > 0 && !utf8.RuneStart(s[n]) {
		n--
	}
	return s[:n]
}

func positiveInt(s string) int64 {
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil || n < 0 {
		return 0
	}
	return n
}

// frameRate keeps a fraction such as "30000/1001", and drops "0/0".
func frameRate(s string) string {
	num, den, ok := strings.Cut(s, "/")
	if !ok || positiveInt(num) == 0 || positiveInt(den) == 0 {
		return ""
	}
	return s
}

// limitedBuffer keeps the first limit bytes written to it and drops the
// rest, without failing the writer.
type limitedBuffer struct {
	bytes.Buffer
	limit int
}

func (b *limitedBuffer) Write(p []byte) (int, error) {
	if room := b.limit - b.Len(); room > 0 {
		b.Buffer.Write(p[:min(len(p), room)])
	}
	return len(p), nil
}
