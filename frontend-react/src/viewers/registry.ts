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
];
