import type { ComponentType } from "react";

/**
 * A file as a viewer gets it: the resource the server returned and the URLs
 * to load it from. The page that shows the file builds the URLs, from
 * /api/raw and /api/view for a user's file or from /api/public/dl and
 * /api/public/view for a shared one, so a viewer never builds a path and the
 * same viewer works in both places.
 */
export interface ViewerFile {
  resource: ResourceBase & {
    subtitles?: string[];
    /** A text file's content, when the server sent it with the resource. */
    content?: string;
  };
  /** The content, served inline. Supports Range requests. */
  inlineURL: string;
  /** The content, served as an attachment. */
  downloadURL: string;
  /**
   * The content, served inline with its own type, so that relative links in
   * an HTML page resolve next to it.
   */
  viewURL: string;
  /** A resized image, when the server can make one for this file. */
  previewURL?: (size: "thumb" | "big") => string;
  /** The subtitles of a video. */
  subtitleURLs: string[];
  /**
   * The file's page in the app, for a viewer that opens the relative links
   * of a document in the app: `url` is its route (`/files/...` or
   * `/share/<hash>/...`), and `root` the route a link has to stay inside
   * (`/files/` or `/share/<hash>/`).
   */
  page?: { url: string; root: string };
}

export interface ViewerProps {
  file: ViewerFile;
  /**
   * Gives up on the file, for a decode error, a codec the browser cannot
   * play, or a refused request. The page shows the download card instead.
   * An error thrown while rendering does the same.
   */
  onFail: (error?: unknown) => void;
  /** The files around this one, where the page has its folder. */
  siblings?: Siblings;
  /**
   * The folder's cover image (`cover.jpg`, `folder.png`, and so on), where
   * the page has the folder, for a viewer that shows the art of what it
   * plays.
   */
  cover?: ViewerFile | null;
}

/**
 * The closest files before and after a file in its folder's listing order
 * that the same viewer shows, for a viewer that preloads them or plays a
 * slideshow through them.
 */
export interface Siblings {
  previous: ViewerFile | null;
  next: ViewerFile | null;
  /** Opens `next`. */
  openNext: () => void;
  /** Opens `previous`. */
  openPrevious: () => void;
  /** Whether a slideshow is playing. It goes on through the files it opens
   *  and stops when the page is left. */
  slideshow: boolean;
  setSlideshow: (playing: boolean) => void;
}

/** One viewer in the registry. */
export interface ViewerEntry {
  id: string;
  /** Lowercase extensions with the dot, as the server sends `extension`. */
  extensions?: readonly string[];
  /** The server types the viewer takes when no extension matched. */
  types?: readonly ResourceType[];
  /** Loads the viewer's chunk. Every viewer is a lazy chunk of its own. */
  load: () => Promise<{ default: ComponentType<ViewerProps> }>;
}
