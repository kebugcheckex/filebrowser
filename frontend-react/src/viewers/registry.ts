import type { ViewerEntry } from "./types";

/**
 * The viewers, in the order they are tried. findViewer picks the first one
 * that claims the file's extension, then the first that takes its server
 * type. A viewer is added here with `load: () => import("./<type>/...")`, so
 * that it stays out of the entry chunk.
 *
 * Without a viewer for a file, the page shows the download card.
 */
export const viewers: readonly ViewerEntry[] = [
  {
    id: "image",
    // What browsers decode, the HEIC and JPEG XL a few of them do (the
    // others fall back to the download card), and the TIFF family that the
    // viewer decodes itself.
    extensions: [
      ".jpg",
      ".jpeg",
      ".jpe",
      ".jfif",
      ".pjpeg",
      ".pjp",
      ".png",
      ".apng",
      ".gif",
      ".webp",
      ".avif",
      ".bmp",
      ".ico",
      ".cur",
      ".svg",
      ".heic",
      ".heif",
      ".jxl",
      ".tif",
      ".tiff",
      ".dng",
      ".cr2",
      ".nef",
    ],
    types: ["image"],
    load: () => import("./image/ImageViewer"),
  },
  {
    id: "video",
    // The containers browsers play, also when the host's MIME table does
    // not know them (Matroska often), which the server then sends as `blob`.
    // The others arrive as `video` from their MIME type; `.ts` is left to
    // that type, because it is more often TypeScript than MPEG-TS.
    extensions: [
      ".mp4",
      ".m4v",
      ".webm",
      ".ogv",
      ".mov",
      ".mkv",
      ".3gp",
      ".3g2",
    ],
    types: ["video"],
    load: () => import("./video/VideoViewer"),
  },
  {
    id: "audio",
    // What browsers play, also where the host's MIME table does not know it
    // and the server sniffs the content instead (an `.m4a` then arrives as
    // `video`, an `.ogg` as `blob`). `.webm` is the video viewer's above,
    // which plays an audio-only file too.
    extensions: [
      ".mp3",
      ".m4a",
      ".m4b",
      ".aac",
      ".flac",
      ".wav",
      ".ogg",
      ".oga",
      ".opus",
      ".weba",
    ],
    types: ["audio"],
    load: () => import("./audio/AudioViewer"),
  },
  {
    id: "pdf",
    extensions: [".pdf"],
    types: ["pdf"],
    load: () => import("./pdf/PdfViewer"),
  },
  {
    id: "markdown",
    // Above the text viewer, which takes `.md` too. The others arrive as
    // `text` or, where the host's MIME table does not know them, `blob`.
    extensions: [".md", ".markdown", ".mdown", ".mkd", ".mkdn"],
    load: () => import("./markdown/MarkdownViewer"),
  },
  {
    id: "html",
    // Above the text viewer, which takes the `text` type HTML arrives as.
    // The same extensions the download card opens through the view handler.
    extensions: [".html", ".htm", ".htmls", ".htx"],
    load: () => import("./html/HtmlViewer"),
  },
  {
    id: "text",
    // Text that may not arrive as `text`: a file over the server's 10 MiB
    // limit comes as `blob`, a TypeScript `.ts` or `.mts` file as `video`
    // (MPEG-TS) and a playlist as `audio` from the host's MIME table. The
    // viewer checks the start for binary content and gives up on it, so an
    // MPEG-TS video shows the download card. Viewers of item 8 that take one
    // of these (CSV, Markdown, JSON) go above this entry.
    extensions: [
      ".txt",
      ".log",
      ".csv",
      ".tsv",
      ".json",
      ".jsonl",
      ".ndjson",
      ".geojson",
      ".xml",
      ".sql",
      ".md",
      ".yaml",
      ".yml",
      ".srt",
      ".vtt",
      ".diff",
      ".patch",
      ".ts",
      ".mts",
      ".cts",
      ".m3u",
      ".m3u8",
      ".pls",
    ],
    types: ["text", "textImmutable"],
    load: () => import("./text/TextViewer"),
  },
];
