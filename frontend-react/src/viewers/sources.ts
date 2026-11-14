import { files as api, pub } from "@/api";
import type { ShareAccess } from "@/api/pub";
import type { ViewerFile } from "./types";

/**
 * A user's file, from GET /api/resources: the raw, view, preview and
 * subtitle handlers. The preview handler resizes images only; a viewer that
 * uses it still honors EnableThumbs and ResizePreview.
 */
export function userFile(
  req: ResourceBase & { subtitles?: string[]; content?: string }
): ViewerFile {
  return {
    resource: req,
    inlineURL: api.getDownloadURL(req, true),
    downloadURL: api.getDownloadURL(req, false),
    viewURL: api.getViewURL(req),
    ...(req.type === "image" && {
      previewURL: (size: "thumb" | "big") => api.getPreviewURL(req, size),
    }),
    subtitleURLs: api.getSubtitlesURL(req),
    ...(req.url && { page: { url: req.url, root: "/files/" } }),
  };
}

/**
 * A file inside a share, from /api/public/share. Shares have no preview or
 * subtitle handler, so a viewer gets the full file and no subtitles.
 */
export function sharedFile(access: ShareAccess, req: Resource): ViewerFile {
  return {
    resource: { ...req, subtitles: undefined },
    inlineURL: pub.getDownloadURL(access, req.path, true),
    downloadURL: pub.getDownloadURL(access, req.path),
    viewURL: pub.getViewURL(access, req.path),
    subtitleURLs: [],
    ...(req.url && { page: { url: req.url, root: `/share/${access.hash}/` } }),
  };
}
