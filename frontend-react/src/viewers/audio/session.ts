import { useEffect, useRef, type RefObject } from "react";
import { seek, SKIP, togglePlay } from "@/viewers/media/controls";
import type { Siblings, ViewerFile } from "@/viewers/types";

/**
 * What the system's media controls (the lock screen, the notification, the
 * media keys, a headset's buttons) show and do for the playing file: its
 * name, its folder as the album, the cover, play and pause, seeking, and the
 * previous and next files of the folder.
 *
 * The metadata and handlers are cleared when the viewer goes, so a page
 * without audio does not keep them.
 */
export function useMediaSession(
  ref: RefObject<HTMLMediaElement | null>,
  {
    file,
    coverURL,
    siblings,
  }: { file: ViewerFile; coverURL: string | null; siblings?: Siblings }
) {
  const latest = useRef(siblings);
  useEffect(() => {
    latest.current = siblings;
  });

  const hasNext = siblings?.next != null;
  const title =
    file.resource.name.replace(/\.[^.]*$/, "") || file.resource.name;
  const album = file.resource.path.split("/").slice(-2, -1)[0] ?? "";

  useEffect(() => {
    const session = sessionOf();
    if (session === null) return;
    const metadata =
      typeof MediaMetadata === "undefined"
        ? null
        : new MediaMetadata({
            title,
            album,
            artwork:
              coverURL === null
                ? []
                : [{ src: new URL(coverURL, location.href).href }],
          });
    session.metadata = metadata;
    return () => {
      if (session.metadata === metadata) session.metadata = null;
    };
  }, [title, album, coverURL]);

  useEffect(() => {
    const session = sessionOf();
    if (session === null) return;
    const media = () => ref.current;
    const handlers: [MediaSessionAction, MediaSessionActionHandler | null][] = [
      [
        "play",
        () => {
          const element = media();
          if (element?.paused === true) togglePlay(element);
        },
      ],
      ["pause", () => media()?.pause()],
      [
        "seekbackward",
        (details) => {
          const element = media();
          if (element) seek(element, -(details.seekOffset ?? SKIP));
        },
      ],
      [
        "seekforward",
        (details) => {
          const element = media();
          if (element) seek(element, details.seekOffset ?? SKIP);
        },
      ],
      [
        "seekto",
        (details) => {
          const element = media();
          if (element === null || details.seekTime === undefined) return;
          if (details.fastSeek === true && "fastSeek" in element) {
            element.fastSeek(details.seekTime);
          } else {
            element.currentTime = details.seekTime;
          }
        },
      ],
      [
        "previoustrack",
        () => {
          const element = media();
          // Like a music player: the start of the file first, then the file
          // before it.
          if (element !== null && element.currentTime > 3) {
            element.currentTime = 0;
          } else if (latest.current?.previous != null) {
            latest.current.openPrevious();
          } else if (element !== null) {
            element.currentTime = 0;
          }
        },
      ],
      // Without a next file, no handler greys the button out.
      ["nexttrack", hasNext ? () => latest.current?.openNext() : null],
    ];
    for (const [action, handler] of handlers) setHandler(action, handler);
    return () => {
      for (const [action] of handlers) setHandler(action, null);
    };
  }, [ref, hasNext]);
}

/**
 * Tells the system where the file is, for its seek bar. Call it when the
 * length, the position, or the speed changes.
 */
export function updatePosition(media: HTMLMediaElement) {
  const session = sessionOf();
  if (session === null || typeof session.setPositionState !== "function") {
    return;
  }
  const { duration, currentTime, playbackRate } = media;
  try {
    if (!Number.isFinite(duration) || duration <= 0) {
      session.setPositionState();
    } else {
      session.setPositionState({
        duration,
        position: Math.min(Math.max(0, currentTime), duration),
        playbackRate: playbackRate > 0 ? playbackRate : 1,
      });
    }
  } catch {
    // A state the browser refuses; the seek bar is left as it was.
  }
}

function sessionOf(): MediaSession | null {
  return typeof navigator !== "undefined" && "mediaSession" in navigator
    ? navigator.mediaSession
    : null;
}

function setHandler(
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null
) {
  try {
    sessionOf()?.setActionHandler(action, handler);
  } catch {
    // An action this browser does not know.
  }
}
