# File and folder properties

| | |
| --- | --- |
| Author | _unassigned_ |
| Date | 2026-11-22 |
| Status | Draft |
| Module | `frontend-react/`, `http/`, `files/` |
| Audience | Engineers working in this fork |

## Overview

Right-clicking a file or folder in the listing offers **Properties**. It opens a dialog like the Windows Properties dialog or the macOS Get Info window. The dialog shows:

- the name, the full path with a button to copy it, the type, and the size;
- the created, modified, and accessed times;
- for a folder, the total size and the number of files and folders inside it, counted recursively, with live progress while the count runs;
- for files the server understands, details for that type: width, height, and camera data for images, duration and codecs for video and audio (from `ffprobe`), page count for PDFs, line count for text files, and so on;
- checksums, as the current info dialog already does.

The work is split into [milestones](#milestones). The first one is frontend-only and uses data the client already has. Each later milestone adds one backend capability and can ship alone.

## Background

Measured at commit `f09ddb39`.

- **An info dialog exists, but only on the file page.** `components/files/InfoDialog.tsx` is a port of the Vue `Info.vue`. It shows the name, the size, the image resolution, the modified time, and four checksums that the server computes on request (`GET /api/resources/<path>?checksum=<algo>`). `views/files/FilePage.tsx` opens it from its `info` action. It cannot be opened from the listing, and it has nothing for folders.
- **The listing already has a context menu.** `FileListing.tsx` handles `onContextMenu` by selecting the row under the pointer and opening an MUI `Menu` at the pointer, which lists `actions` (share, rename, copy, move, delete, download) and `newFolder`. Adding an entry to it is an `Action` like any other (`ListingActions.tsx`).
- **`GET /api/resources/<path>` is the wrong source for properties.** For a text file of 10 MB or less, and for a user who may download, it reads the whole file into `content`. For a folder it reads every child and runs type detection on each one. A properties dialog wants a cheap `stat` and must not pay for either of those.
- **What `files.FileInfo` knows.** `stat()` fills `name`, `size`, `modified`, `mode`, `isDir`, and `isSymlink` from `Lstat`/`Stat` through the user's `Fs`. `detectType` computes a MIME type and maps it to one of eight coarse `type` values, then drops the MIME type. Image resolution comes from `image.DecodeConfig` and can be disabled with `--disableImageResolutionCalc`. No birth, access, or change time, owner, link count, or allocated size is read, although `os.FileInfo.Sys()` already holds most of them on Unix.
- **There is a recursive walk, and it is not suitable.** `GET /api/resources/recursive/<path>` walks with `afero.Walk`, respects `d.Check`, and returns every entry in one JSON array. A folder with a million files produces a response of a hundred megabytes, with no progress and no way to stop it early. As a side effect, a top-level folder named `recursive` cannot be fetched through `/api/resources`, so new endpoints should not repeat that pattern.
- **There is a streaming pattern to copy.** `GET /api/search/<path>` writes one JSON object per line, flushes after each, sends an empty line every 5 seconds as a heartbeat, and stops when the request context is canceled. `frontend-react/src/api/search.ts` reads such a stream line by line from `fetch`.
- **Media tooling.** Nothing in the backend runs `ffmpeg` or `ffprobe`. Neither the `Dockerfile` (busybox) nor the s6 image contains them. `github.com/dsoprea/go-exif/v3` is already a dependency, used by `img/` for orientation. `pdfjs-dist` is already a frontend dependency, used by the PDF viewer. `/api/raw` serves through `http.ServeContent`, so it answers Range requests.
- **Disk usage.** `GET /api/usage/<path>` returns the total and used bytes of the volume that holds a path (gopsutil).

## Goals and non-goals

**Goals**

- Properties for any file or folder the user can see, reached from the context menu, from the toolbar, and with a keyboard shortcut.
- The general section appears at once. Slow parts (folder size, media probing) load afterwards without blocking it, show their progress, and stop when the dialog closes.
- Folder size works on trees with millions of entries without a large response, without unbounded server memory, and without leaving work running after the dialog closes.
- Every value respects the user's scope, the rules (`d.Check`), and the permission flags exactly as the listing and the download do. The dialog reveals nothing that the user could not already learn by browsing and downloading.
- The server never requires `ffprobe`. Without it, the media details are simply not shown.

**Non-goals**

- Changing anything from the dialog: no chmod, chown, touch, or "read-only" checkbox. Renaming stays a separate action. Editing would turn a read-only view into a new write path that needs its own security review.
- Folder sizes in the listing's Size column. That means a walk for every folder on every listing, which needs a persistent index. See [Later ideas](#later-ideas).
- An index or database of sizes that persists across requests.
- Generating thumbnails or previews of video. That is a separate feature, even though it would use the same `ffmpeg` installation.
- Properties in the retired Vue UI.

## User experience

### Entry points

| Where | How | Opens |
| --- | --- | --- |
| Listing, on an item | Right-click (long-press on touch) → **Properties** | The selection: one item, or several |
| Listing, on empty space | Right-click → **Properties** | The current folder |
| Listing toolbar | **Properties** button (`InfoOutlined`), in the "More" menu on phones | The selection, or the current folder if nothing is selected |
| Keyboard | <kbd>Alt</kbd>+<kbd>Enter</kbd>, the Windows shortcut | Same as the toolbar button |
| File page | The existing **Info** action | The open file. This replaces `InfoDialog` |
| Search results | Right-click on a result | The result (milestone 6) |

**Properties** is the last entry of the context menu, after a divider, as it is in Explorer and Finder. It is always present, because reading properties needs no permission beyond seeing the item.

### Layout

One dialog (`maxWidth="sm"`, full screen below the `sm` breakpoint), with a header and up to three tabs. A tab without content is not shown, so a plain folder shows no tab bar at all.

```
┌──────────────────────────────────────────────────────────┐
│ [thumb]  holiday.mp4                                 [×] │
│          MP4 video · video/mp4                           │
├──────────────────────────────────────────────────────────┤
│  General │ Details │ Checksums                           │
├──────────────────────────────────────────────────────────┤
│ Location   /Videos/2026                           [⧉]    │
│ Full path  /Videos/2026/holiday.mp4               [⧉]    │
│ Size       1.2 GB (1,288,490,188 bytes)                  │
│ On disk    1.2 GB                                        │
│ ──────────                                               │
│ Created    12 March 2026, 14:03                          │
│ Modified   12 March 2026, 14:05 (8 months ago)           │
│ Accessed   20 November 2026, 09:12                       │
│ ──────────                                               │
│ Attributes -rw-r--r--   · symlink → /Media/real.mp4      │
├──────────────────────────────────────────────────────────┤
│                                                  [ OK ]  │
└──────────────────────────────────────────────────────────┘
```

- **Header.** The thumbnail where the listing shows one (`Thumbnail.tsx`), otherwise the `FileIcon`. Then the name, which can be selected and has a copy button, and a type line: a human-readable kind ("PNG image", "Folder") and the MIME type.
- **General.** Location (the parent folder, as a link that navigates there and closes the dialog), full path, size, size on disk, contents (folders only), the dates, and the attributes. Every path value has a copy button.
- **Details.** The type-specific details, in groups with headings such as "Image", "Camera", "Video stream", or "Audio stream". While they load, the tab shows a spinner. If they fail, it shows the error inline, and the other tabs still work.
- **Checksums.** MD5, SHA-1, SHA-256, and SHA-512, each with a **Calculate** button as today, a copy button once calculated, and (milestone 6) a field to paste an expected value and compare it.

Values that the server cannot provide are left out rather than shown as "unknown". For example, the created time is missing on filesystems that do not record it, and the size on disk is missing on Windows.

Dates follow the user's `dateFormat` preference like the listing does: the absolute time, with the relative time in parentheses, or the other way round. Hovering over either shows the full timestamp (`fullTime`). Sizes show the human-readable value followed by the exact byte count, as Explorer does.

### Folders

```
│ Contents   1,204 files, 87 folders              ⟳        │
│ Size       3.4 GB (3,650,722,816 bytes)         [Stop]   │
│ On disk    3.5 GB                                        │
│ ▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░░░░░░░ (indeterminate)          │
```

- The count starts when the dialog opens. The numbers count up as progress messages arrive (about four times a second), under an indeterminate `LinearProgress`. The total is unknown until the walk ends, so a percentage would be false.
- **Stop** cancels the walk and keeps the partial numbers, marked "at least". Closing the dialog cancels as well.
- When the walk finishes, the bar is removed. If some subfolders could not be read, a note says how many ("3 folders could not be read").
- "Contents" first shows the direct children (`numDirs`/`numFiles`, which are cheap), labeled "directly inside". The recursive count replaces them as soon as it reports.
- **Count again** follows a stopped, timed out, cut off, or failed count.
- The root of the user's scope shows the volume as well: "Free space: 120 GB of 2 TB", from `/api/usage`.

### Several items

With more than one item selected, the dialog shows what Explorer shows for a multiple selection: "12 files, 3 folders", "All in /Photos/2026" (or "In several folders"), and a total size. The sizes of the files are summed on the client from the listing data at once. The selected folders are walked through the same stream, at most two at a time, and their totals are added as they arrive. There are no Details or Checksums tabs.

## API

Three new endpoints, all `GET`, all wrapped in `withUser`, and all registered under their own top-level prefix so that no path in the user's tree can collide with them (see the `recursive` problem in [Background](#background)).

| Endpoint | Purpose | Cost | Milestone |
| --- | --- | --- | --- |
| `/api/properties/<path>` | Stat-level properties of one item | One `lstat`, plus `statx` and `readlink` where needed | 2 |
| `/api/details/<path>` | Type-specific details of one file | Reads part of the file, or runs `ffprobe` | 4, 5 |
| `/api/dirsize/<path>` | Recursive size of a folder, streamed | Walks the tree | 3 |

### `GET /api/properties/<path>`

```jsonc
{
  "path": "/Videos/2026/holiday.mp4",   // scope-relative, as in every other response
  "name": "holiday.mp4",
  "isDir": false,
  "isSymlink": true,
  "type": "video",                      // the existing coarse type
  "mime": "video/mp4",                  // new: what detectType computed
  "size": 1288490188,
  "sizeOnDisk": 1288495104,             // st_blocks * 512; omitted where unknown
  "modified": "2026-03-12T14:05:00Z",
  "created": "2026-03-12T14:03:10Z",    // omitted where the fs or OS has no birth time
  "accessed": "2026-11-20T09:12:00Z",
  "changed": "2026-03-12T14:05:00Z",    // Unix ctime (metadata change); omitted elsewhere
  "mode": 420,                          // the client renders it like ls -l
  "links": 1,
  "symlink": {                          // only for symlinks
    "target": "/Media/real.mp4",        // scope-relative; omitted if outside the scope
    "outsideScope": false,
    "broken": false
  },
  "owner": { "uid": 1000, "user": "media", "gid": 1000, "group": "media" }, // admins only
  "numDirs": 0, "numFiles": 0,          // folders only: direct children that pass Check
  "resolution": { "width": 1920, "height": 1080 } // images, with download permission only
}
```

- A symlink is described by its target, as the listing does: size, times, and mode are the target's, `isSymlink` is set, and `symlink` says where it points. A link whose target is outside the scope, including a dangling one, is refused (`403`) by the scoped fs, as the listing leaves it out. `outsideScope` is therefore only seen with `--followExternalSymlinks`. A target hidden by a rule is left out without a flag, so the link does not reveal that it exists.
- The resolution is decoded from the content, so it needs `Perm.Download`, like the checksums.

- No `content`, and no listing of children. For a folder, the children are counted (`Readdirnames` plus `Check`) and not described.
- Fields come from `os.FileInfo.Sys()` where the platform provides them: `*syscall.Stat_t` on Unix (atime, ctime, nlink, blocks, uid, gid) and `*syscall.Win32FileAttributeData` on Windows (creation and access times). The birth time needs an extra call on Linux (`unix.Statx` with `STATX_BTIME` and `AT_SYMLINK_NOFOLLOW`) and comes from `Stat_t.Birthtimespec` on macOS and the BSDs. Platform code lives in `files/stat_{linux,darwin,freebsd,netbsd,openbsd,windows,other}.go` behind one function, `extendedStat(fi os.FileInfo, realPath string, follow bool)`. On Linux, the `statx` result is used only when its device and inode match `fi`, so a file swapped in between is not described. In tests the `MemMapFs` has no `Sys()`, so those fields are left out.
- `golang.org/x/sys` changes from an indirect to a direct dependency, for `Statx`.

### `GET /api/details/<path>`

```jsonc
{
  "image": {
    "width": 4032, "height": 3024, "format": "jpeg", "colorModel": "YCbCr",
    "exif": {
      "make": "…", "model": "…", "lens": "…", "taken": "2026-03-12T14:03:10",
      "exposure": "1/250", "fNumber": 2.8, "iso": 200, "focalLength": 35,
      "orientation": 6, "gps": { "lat": 0, "lon": 0, "alt": 0 }
    }
  },
  "media": {                    // video and audio, from ffprobe
    "duration": 5025.4, "bitRate": 2051000, "container": "mov,mp4,m4a,3gp,3g2,mj2",
    "streams": [
      { "kind": "video", "codec": "h264", "profile": "High", "width": 1920, "height": 1080,
        "frameRate": "30000/1001", "pixelFormat": "yuv420p", "bitRate": 1800000 },
      { "kind": "audio", "codec": "aac", "channels": 2, "channelLayout": "stereo",
        "sampleRate": 48000, "language": "eng" },
      { "kind": "subtitle", "codec": "mov_text", "language": "eng" },
      { "kind": "video", "codec": "mjpeg", "width": 500, "height": 500, "cover": true }
    ],
    "tags": { "title": "…", "artist": "…", "album": "…", "date": "…", "track": "…" },
    "chapters": 12
  },
  "text":    { "lines": 1204, "lineEnding": "lf", "bom": false, "encoding": "utf-8", "truncated": false },
  "archive": { "format": "zip", "entries": 311, "uncompressedSize": 90210000, "encrypted": false },
  "unavailable": ["media"]      // details that apply but cannot be computed here, e.g. no ffprobe
}
```

- At most one of the type objects is present. An empty object means the server has no details for this type.
- `unavailable` lets the UI say "Install ffprobe on the server to see video details" instead of showing nothing. The message is shown only to admins, and other users see nothing.
- `cover` marks a picture attached to the file, such as an album cover, which ffprobe reports as a video stream. `tags` is left out when the file has none of the five tags.
- Requires `Perm.Download`, because these values come from the content: EXIF, GPS, tags, line counts. Without the permission the response is `403`, and the UI hides the Details tab.
- **PDF details are computed in the browser**, not here. The Details tab loads `pdfjs-dist` lazily (it is already split into the PDF viewer's chunk), opens the file through `/api/raw` with Range requests, and reads `numPages`, `getMetadata()` (title, author, subject, producer, creator, creation and modification dates, PDF version), and whether the file is encrypted. This keeps a PDF parser out of the Go binary. The same Download permission applies, because `/api/raw` enforces it.

### `GET /api/dirsize/<path>`

A stream of newline-delimited JSON, using the framing of `/api/search`:

```
{"files":1204,"dirs":87,"size":3650722816,"sizeOnDisk":3758096384}
{"files":2410,"dirs":160,"size":7340032000,"sizeOnDisk":7516192768}
…
{"files":9120,"dirs":611,"size":21474836480,"sizeOnDisk":21990232064,"errors":3,"done":true}
```

- A progress line is written every 250 ms, also when nothing changed, so it doubles as the heartbeat. The last line has `"done": true`, also when the server's time limit stopped the walk, in which case it has `"timedOut": true` as well. A stream that ends without a done line was interrupted. The client shows the partial numbers as "at least" in both cases.
- `sizeOnDisk` is left out where the platform does not say (Windows), and `"approx": true` marks a walk that saw more hard links than it could remember.
- A path that is not a folder answers `400`, and a path the rules hide answers `404`. Both are checked before the stream starts.
- `errors` counts folders the OS refused to read (`EACCES` and the like). It is a count and never a list of paths.
- Requires only what listing requires. Sizes are visible in listings already.

## Backend design

### Properties (`http/properties.go`, `files/properties.go`)

1. `stat` through `d.user.Fs`, as `NewFileInfo` does, after `d.Check(path)`. An item hidden by a rule answers `404`, not `403`, the same as the listing, which does not show it.
2. MIME type: change `detectType` to keep the MIME type it already computes in a new unexported field, and expose it. Reading the header follows `--disableTypeDetectionByHeader`.
3. `extendedStat` for the times, links, blocks, and owner.
4. Symlinks: resolve the target through the scoped fs. If the resolved target is inside the scope, return it as a scope-relative path. If it is outside, return only `outsideScope: true`. **The raw text of the link is never returned**, because an absolute link discloses server paths outside the scope. A share's rebased fs (`checkerPrefix`) is handled the same way, relative to the share root.
5. Owner and group names (`os/user.LookupId`) are returned only to admins. They name accounts on the server, which ordinary users do not need to know.

### Recursive size (`files/dirsize.go`, `http/dirsize.go`)

- Walk with `Lstat` through the user's `Fs`, and never follow symlinks below the folder. A link counts as its own size. This avoids cycles, double counting, and escapes from the scope. It is also what `du` does by default. The folder asked for may itself be a link to a folder, as in the listing.
- Count what the listing shows: a link the scoped fs refuses to follow (one that leaves the scope) is left out, as the listing omits it.
- Apply `d.Check` to every path. A denied folder is skipped entirely (`SkipDir`), and denied entries are neither counted nor reported. This matches `resourceGetRecursiveHandler` and `search`. Dotfiles follow the hide-dotfiles setting through `Check`.
- Iterate with `Readdir(n)` in batches of 1,024 instead of `afero.Walk`, which reads and sorts each folder in full. Memory then stays bounded for flat folders with millions of entries.
- Hard links are counted once in `sizeOnDisk`, using a set keyed by (device, inode) that only holds entries with `nlink > 1`, as `du` does. `size` counts every link, as Explorer does. The set is capped at 1 million entries. Past the cap, the walk stops deduplicating and sets `"approx": true`.
- **Bounds.** Cancel on `r.Context()` (the dialog closed or Stop was pressed). Stop after `--dirSizeTimeout` (default `10m`, also `FB_DIR_SIZE_TIMEOUT` or `config set`) and send the partial result with `"timedOut": true`. Allow at most 2 concurrent walks per user and 4 per server. A request over the limit gets `429` with `Retry-After: 1`, and the client retries once after a second.
- Pending folders are kept on a stack of paths rather than open, so a deep tree does not hold a file descriptor per level.
- Walk sequentially in milestone 3. A bounded parallel walk (for example 4 workers over a channel of folders) helps on network filesystems and SSDs and is an optional change in milestone 6, measured first.

### Type details (`files/details/`)

One package with a small registry, so each type can be added and tested alone:

```go
type Extractor interface {
    Applies(fi *files.FileInfo) bool               // by coarse type and MIME
    Extract(ctx context.Context, fs afero.Fs, fi *files.FileInfo) (any, error)
}
```

| Extractor | How | Limits |
| --- | --- | --- |
| `image` | `image.DecodeConfig` (resolution, format, color model). `go-exif/v3` on the first 128 KiB for JPEG, TIFF, and HEIC EXIF, which leaves room for the maker notes that some cameras write before the GPS block | No full decode. Respects `--disableImageResolutionCalc`, which also skips the format and color model |
| `text` | Stream the file: count `\n`, detect CRLF and LF, BOM, and UTF-8 validity | At most 10 MiB, the text viewer's limit. Beyond that, `truncated: true` |
| `archive` | Streams the zip central directory (end record, zip64 records, then one header at a time): entry count, sum of uncompressed sizes, encryption flag. Not `archive/zip`, which holds every entry in memory | Never decompresses, so a zip bomb costs nothing. Memory stays bounded for millions of entries. Tar formats need a full read and are left out |
| `media` | `ffprobe` (next section) | Timeout, concurrency cap, output cap |

The extractor runs with a 15 s context. A failure, or a panic in a parser, returns `200` with that section left out and the error logged. One broken file must not turn the Details tab into an error page. Pipes, sockets and devices answer `{}` without being opened, because reading a pipe blocks.

### `ffprobe` (`files/details/ffprobe.go`)

Configuration, following the existing flag style (also as `FB_*` environment variables and in the config file):

- `--ffprobe` (string, default `""`). The path to the binary. When it is empty, the server looks up `ffprobe` in `PATH` once at startup and logs whether it found it.
- `--disableMediaInfo` (bool, default `false`). Turns the feature off even if `ffprobe` exists.

These are startup flags of the root command, like `--cacheDir`. They are not `settings.Server` fields stored in the database, because the binary path belongs to the host and not to the configuration that the UI edits.

At startup the server runs `ffprobe -hide_banner -protocols` once and uses the binary only if it lists the `fd` input protocol, which FFmpeg added in 6.0. An older or missing binary is logged, and media is then reported as `unavailable`.

The invocation, which is the security-sensitive part:

```go
cmd := exec.CommandContext(ctx, ffprobePath,
    "-v", "error", "-hide_banner",
    "-protocol_whitelist", "fd",
    "-format_whitelist", ffprobeFormats, // the demuxers below
    "-print_format", "json=compact=1",
    "-show_entries", ffprobeEntries,     // only the fields of the API shape
    "-i", "fd:")
cmd.Stdin = f                 // the *os.File opened through the user's Fs
cmd.Env = []string{}          // nothing from the server's environment
cmd.Dir = os.TempDir()
cmd.WaitDelay = time.Second
```

- **The file is opened by the server, through the user's `Fs`, and handed to `ffprobe` as its standard input.** The input is `fd:`, which reads (and seeks in) standard input, so a file whose `moov` atom is at the end works. `ffprobe` never receives a path chosen by the user, so it cannot follow a symlink that was swapped in after the check (a race between check and use), and it cannot be steered to another protocol. The `*os.File` is unwrapped from the `afero.BasePathFile` layers of the scoped filesystem; a filesystem that is not on disk has no descriptor, and the section is left out.
- **References inside a file go nowhere.** `-protocol_whitelist fd` means an HLS playlist, a `.ffconcat` list, or a QuickTime reference cannot open another file or URL, and `-format_whitelist` limits the demuxers to plain media containers (no `hls`, `concat`, `image2` or `tee`). FFmpeg already refuses the known vectors for `fd:` input by itself (HLS needs an extension, concat's safe mode rejects absolute names, and relative names resolve against `fd:`); the whitelists are the second guard, and `TestFFprobeInvocation` pins them.
- No shell. Arguments are passed as an argv list. The path never appears in an argument, so every platform uses the same invocation (Windows is untested).
- A 15 s timeout (`CommandContext` kills the process, and `WaitDelay` bounds the wait for its pipes), at most 2 concurrent probes per server, stdout read through `io.LimitReader` at 4 MiB (more kills the process), and stderr kept to 4 KiB for the server log. Probing a file that is not a media file fails quickly and leaves the section out.
- Only the fields in the API shape above are asked for with `-show_entries` and copied out of the `ffprobe` JSON, so new `ffprobe` versions cannot leak extra fields (file names, comments, encoder strings, handler names) into the API by accident. Strings are clipped (tags to 1 KiB, the rest to 128 bytes) and made valid UTF-8.
- **Cache.** Results are stored in the existing `diskcache` under `media/v1/<real path>/<size>/<mtime>`, taken from the opened file, so reopening the dialog on a large file over network storage is instant. A failed probe is not cached. Without `--cacheDir`, nothing is cached.
- **Packaging.** Both Docker images include a minimal static `ffprobe` (about 8 MB) built by `docker/ffprobe/build.sh` from the FFmpeg source with a pinned checksum: only the `fd` protocol, the parsers, the demuxers in `ffprobeFormats`, and the common audio and video decoders (needed for profiles, pixel formats and channel layouts), with no network, devices, filters or encoders. It is cross-compiled with `tonistiigi/xx` on the build platform, so the ARM images do not compile FFmpeg under QEMU. A binary installation uses whatever `ffprobe` is in `PATH`, or `--ffprobe`.

## Frontend design

```
src/api/properties.ts               getProperties(url), getDetails(url), dirSize(url, signal, onProgress)
src/api/ndjson.ts                   readLines(): the line reader extracted from api/search.ts, shared by both
src/components/files/properties/
  PropertiesDialog.tsx              header, tabs, one item or several
  GeneralTab.tsx
  DetailsTab.tsx                    picks a section by details key
  details/ImageDetails.tsx  details/MediaDetails.tsx  details/TextDetails.tsx
  details/ArchiveDetails.tsx  details/PdfDetails.tsx (lazy, pdf.js)
  ChecksumsTab.tsx                  the checksum part of today's InfoDialog
  FolderSize.tsx                    the stream, the progress bar, Stop
  MultiSummary.tsx
  PropertyRow.tsx                   label, value, optional copy button
src/hooks/useDirSize.ts             owns the AbortController and cancels on unmount
```

- **Data flow.** The dialog opens with the `ResourceItem` the listing already has, so the header and basic fields render with no wait. It then fetches `/api/properties` and fills in the rest. If the user may download, it fetches `/api/details` in parallel. For folders, `useDirSize` starts the stream. Every request is tied to an `AbortController` that is aborted when the dialog unmounts.
- **Copying** calls `copy` from `utils/clipboard.ts` with the same retry that `utils/copyLink.ts` does (ask for the clipboard permission and try once more). It confirms with a short "Copied" tooltip on the button instead of `copyLink`'s "Link copied" notification. The retry moves into a shared helper. The full path copied is the scope-relative path that the user sees in the breadcrumbs, and never a server path. A second copy action, "Copy link", copies the app URL of the item (`/files/...`), which is often what people want to paste into chat.
- **Context menu.** `FileListing.tsx` adds `{ id: "properties", … }` after a `Divider`, and the empty-space handler no longer returns early when `menuActions` is empty, because Properties is always available. Alt+Enter is handled in the listing's key handler, guarded by `isForSomethingElse`, like the other shortcuts.
- **File page.** `FilePage.tsx` opens `PropertiesDialog` from its `info` action. `InfoDialog.tsx` and its test are deleted at the end of milestone 1.
- **i18n.** New keys under `properties.*` in `frontend/src/i18n/en.json` only. The existing `prompts.fileInfo`, `prompts.resolution`, and `prompts.lastModified` are reused where the wording fits. Units and numbers use `Intl.NumberFormat` with the current locale. Durations use `hh:mm:ss`, the same helper as `formatEta`, generalized.

## Security

This feature adds three read endpoints that touch paths, so it falls under the security-sensitive rules in `AGENTS.md`.

| Risk | Mitigation |
| --- | --- |
| Reading outside the scope through a symlink | Every access goes through `d.user.Fs` (`ScopedFs`). `dirsize` does not follow links. `ffprobe` gets a descriptor opened by the scoped fs |
| Disclosing server paths | Never return link text, real paths, or `ffprobe` error output (it contains paths). Errors are logged on the server, and the client gets a generic message |
| Disclosing hidden items | `Check` on the item and on every path in the walk. Denied entries are not counted, so totals do not reveal that something hidden exists |
| Content-derived data without download permission | `/api/details` requires `Perm.Download`. PDF metadata goes through `/api/raw`, which enforces it as well |
| Server account names | `owner` only for admins |
| Resource exhaustion (deep trees, many dialogs, slow probes) | Per-user and global semaphores, timeouts, cancellation on disconnect, bounded memory in the walk, capped `ffprobe` output |
| Argument or protocol injection into `ffprobe` | argv without a shell, `file:` input, `-protocol_whitelist`, an empty environment |

**Gap found while writing this doc.** `GET /api/resources/<path>?checksum=…` computes a checksum without checking `Perm.Download`, although a checksum is derived from the content. The Checksums tab should be hidden without download permission, and the handler should check it. That fix is small, separate from this feature, and should land on its own with a regression test.

Regression tests go next to the existing ones: `http/properties_test.go`, `http/dirsize_test.go`, and symlink cases in `http/properties_symlink_test.go`, modeled on `public_symlink_test.go`.

## Testing

- **Go.**
  - Properties: a denied path answers 404. A symlink to a file inside the scope reports a scope-relative target. A symlink pointing outside reports `outsideScope` and no target text. A broken symlink. `owner` is present for an admin and absent otherwise. Birth time where the test filesystem supports it, skipped elsewhere.
  - Dirsize: totals on a fixture tree. Denied subtrees are excluded from the counts. Links are not followed, including a link to `/` outside the scope. Hard links are counted once in `sizeOnDisk`. Cancellation stops the walk (a slow fs wrapper plus a canceled context). The per-user limit answers 429. Progress lines arrive before `done`.
  - Details: an EXIF fixture (`img/testdata` already has images). Text line endings and BOM. A zip fixture, including a "bomb" central directory that is not decompressed. `ffprobe` through a fake binary (a shell script in a temp dir, passed with `--ffprobe`) that checks its argv, emits fixed JSON, sleeps past the timeout, or prints too much output. One integration test runs only when a real `ffprobe` is on `PATH`.
- **Frontend (vitest).** The dialog renders the listing data before `/api/properties` answers. The copy buttons. The folder stream: counters increase, Stop keeps the partial numbers, and unmounting aborts the fetch. Multiple selection sums the files and the folders. The Details tab is hidden without download permission. `unavailable: ["media"]` shows the admin hint. The context menu entry and Alt+Enter.

## Milestones

Each milestone ships on its own, in this order. The easy and common cases come first.

### 1. The dialog and its entry points (frontend only) — done

- `PropertiesDialog` with the header, the General tab, and the Checksums tab, built only from data the client already has: name, icon or thumbnail, type, location and full path with copy buttons, size with the exact byte count, modified time, image resolution, the permission bits (from the listing's `mode`, shown like `ls -l`), the direct child counts for the current folder, and the checksums moved from `InfoDialog`. The tabs appear only for a single file the user may download; otherwise the General content stands alone.
- Entry points: the context menu (on an item and on empty space), the toolbar button, Alt+Enter, and the file page's Info action. Delete `InfoDialog`.
- Several items: count, location, and the total of the file sizes (the folders are shown as "not counted" until milestone 3).
- Separately, the checksum permission fix from [Security](#security).

### 2. Stat-level properties (`/api/properties`) — done

- The endpoint, `extendedStat` for every platform, the MIME type, created, accessed, and changed times, size on disk, mode, link count, the scoped symlink target, and the owner for admins.
- The General tab fetches it and fills in the extra rows.

### 3. Folder size with progress (`/api/dirsize`) — done

- The streaming walk with its limits and cancellation, hard-link deduplication, and the error count.
- `useDirSize`, the progress bar, Stop, and the "at least" state. The recursive file and folder counts replace the direct ones.
- Multiple selection includes folder totals. The scope root shows free space from `/api/usage`.

### 4. Details without external tools (`/api/details`) — done

- The extractor registry. Image (format, color model, EXIF including the date taken and GPS), text (lines, line endings, BOM, encoding), and zip archives.
- PDF details in the browser through the lazily loaded pdf.js.
- The Details tab and its permission gating.

As built: `DetailsTab.tsx` renders every server section, `PdfDetails.tsx` is the lazy pdf.js part, and `useNumbers.ts` holds the number and size formatting the tabs share, instead of one component per section. The tab is offered for images, text, PDFs, and zip files, and for any other file once the server describes it. It is rendered when first opened and kept, so a PDF is read once, and a password-protected PDF is not opened. The server is not asked about a PDF.

### 5. Audio and video through `ffprobe` — done

- The flags, startup detection, and the hardened invocation (descriptor passing, timeout, concurrency, output cap).
- Media details: duration, container, overall bit rate, streams (codec, resolution, frame rate, channels, sample rate, language), tags (title, artist, album, year, track), and the chapter count.
- The `diskcache` cache, the admin hint when `ffprobe` is missing, and `ffprobe` in the Docker images.

As built: the file is passed as standard input (`fd:`) rather than as descriptor 3, which needs FFmpeg 6.0 and removes the Windows path case. Both images include a minimal static `ffprobe` instead of documenting how to add one (open question 2). `mediaSections.ts` builds the Details tab's Media, Tags and per-stream sections; data and attachment streams are not shown, and cover art is labeled as such.

### 6. Extras

Independent, small items. Pick any of them in any order.

- **What takes the space.** The walk already visits everything. It can also keep the 10 largest files (a min-heap) and the size of each direct child, and send them in the final line. The dialog shows them as a sorted bar list, and clicking a row navigates to it. This is a small built-in version of tools like WinDirStat.
- **Breakdown by kind.** Totals by coarse type (images, video, audio, documents, other), from the extension only, collected in the same walk.
- **Shares of this item.** List the existing share links for the path (`GET /api/share/<path>`, already available) with their expiry, and a button to copy each link. Shown only to users with the share permission.
- **Verify a checksum.** Paste an expected hash. The dialog detects the algorithm by its length, calculates that checksum, and shows a match or a mismatch.
- **Search results.** Properties from the search dialog's results.
- **Public shares.** A reduced dialog on the share page: name, size, modified time, folder size, and the image or media details. Paths are relative to the share root, with no owner and no symlink targets. It goes through the public handlers and `checkerPrefix`, and needs its own security tests.
- **Parallel walk,** if measurements on network storage show that it pays.

## Later ideas

Not planned, and recorded so that they are not rediscovered:

- **Folder sizes in the listing.** This needs a persistent size index kept current by filesystem notifications or periodic scans. It is a large feature in its own right.
- **Editing attributes** (permissions, modified time) from the dialog. This needs a new permission flag and a write path that goes through the hooks (`before_*`/`after_*`).
- **A "Copy as" menu** for paths: POSIX path, URL-encoded app link, `curl` command against `/api/raw`.
- **Comparing properties** of two selected files: size, dates, checksum equality.

## Open questions

1. **Should the server root's real path ever be shown, for example to admins?** The proposal never shows it. Admins can see it in the server settings anyway.
2. ~~**Should there be a published image variant with `ffprobe`?**~~ Resolved: both images include a minimal static `ffprobe` of about 8 MB (a distribution `ffmpeg` package would add about 70 MB). `--disableMediaInfo` turns it off.
3. **Should GPS coordinates be shown?** They are the user's own data and require download permission, so the proposal shows them as numbers, without a map link, since the app makes no external requests. A per-instance switch could hide them if someone wants that.
4. **Alt+Enter or Ctrl/Cmd+I?** Alt+Enter matches Windows. Cmd+I matches Finder but conflicts with "italic" habits and with Safari. The proposal uses Alt+Enter only.
