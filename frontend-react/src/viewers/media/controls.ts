import { useEffect, useRef, type RefObject } from "react";
import type { Siblings, ViewerFile } from "@/viewers/types";
import { isForSomethingElse, isPlainKey } from "@/views/files/keys";

/** How far the skip buttons and the j and l keys move, in seconds. */
export const SKIP = 10;

/** The playback speeds offered, those of the Vue player and two more. */
export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

/** MediaError.MEDIA_ERR_ABORTED: the load stopped, which is no failure. */
export const MEDIA_ERR_ABORTED = 1;

/**
 * Whether the browser may play a file, from a table of the formats browsers
 * rarely play, by extension, with the type to ask canPlayType about. A file
 * of one of them is not loaded unless the browser claims the type. Every
 * other file is handed to the browser, which sniffs it, and an `error`
 * event gives up on it.
 */
export function canPlayExtension(
  kind: "audio" | "video",
  unplayable: Readonly<Record<string, string>>,
  extension: string
): boolean {
  const type = unplayable[extension.toLowerCase()];
  if (type === undefined) return true;
  return document.createElement(kind).canPlayType(type) !== "";
}

export function togglePlay(media: HTMLMediaElement) {
  if (media.paused) {
    Promise.resolve(media.play()).catch(() => {
      // Refused, by the autoplay policy or a source that cannot play; the
      // error event reports the latter.
    });
  } else {
    media.pause();
  }
}

export function seek(media: HTMLMediaElement, by: number) {
  if (media.readyState < HTMLMediaElement.HAVE_METADATA) return;
  const end = Number.isFinite(media.duration) ? media.duration : Infinity;
  media.currentTime = Math.min(end, Math.max(0, media.currentTime + by));
}

/** The next or previous speed of RATES, or normal speed from any other. */
export function stepRate(media: HTMLMediaElement, by: 1 | -1) {
  const index = RATES.indexOf(media.playbackRate);
  if (index === -1) media.playbackRate = 1;
  else if (RATES[index + by] !== undefined) {
    media.playbackRate = RATES[index + by];
  }
}

/**
 * The player's keys for the rest of the page. The player's own keys listen
 * on it, so they work once it has the focus; these do the same everywhere
 * else, where the page has no other use for them: k or space plays and
 * pauses, j and l skip, m mutes, < and > change the speed, and, with
 * `fullscreen`, f puts the player in fullscreen. The arrows stay the page's
 * (previous and next), and a space on a focused button or link is its own.
 */
export function usePageKeys(
  ref: RefObject<HTMLMediaElement | null>,
  { fullscreen = false }: { fullscreen?: boolean } = {}
) {
  const options = useRef({ fullscreen });
  useEffect(() => {
    options.current = { fullscreen };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const media = ref.current;
      if (
        media === null ||
        event.defaultPrevented ||
        !isPlainKey(event) ||
        isForSomethingElse(event.target)
      ) {
        return;
      }
      const player = media.closest<HTMLElement>("[data-player]");
      const target = event.target instanceof Element ? event.target : null;
      if (player === null || (target !== null && player.contains(target))) {
        return;
      }
      switch (event.key) {
        case " ":
          if (target?.closest("button, a") != null) return;
          togglePlay(media);
          break;
        case "k":
          togglePlay(media);
          break;
        case "j":
          seek(media, -SKIP);
          break;
        case "l":
          seek(media, SKIP);
          break;
        case "m":
          media.muted = !media.muted;
          break;
        case "f":
          if (!options.current.fullscreen) return;
          toggleFullscreen(player);
          break;
        case "<":
          stepRate(media, -1);
          break;
        case ">":
          stepRate(media, 1);
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ref]);
}

// The player goes fullscreen as a whole, with its controls, as its own
// button does.
function toggleFullscreen(player: HTMLElement) {
  const request =
    document.fullscreenElement === player
      ? document.exitFullscreen()
      : player.requestFullscreen?.();
  request?.catch(() => {});
}

/**
 * The files that start playing when their viewer opens: the neighbors of a
 * file that was playing when the viewer left it, as Preview.vue autoplays.
 * Each viewer keeps its own, at module level, because a viewer is gone by
 * the time the next one opens.
 */
export class Autoplay {
  private urls: string[] = [];

  /** Whether `src`, as the media element resolves it, starts playing. It
   *  forgets the list: only the first file opened after a leave starts. */
  take(src: string): boolean {
    const yes = this.urls.includes(src);
    this.urls = [];
    return yes;
  }

  /**
   * Called as a viewer leaves its file. The unmount cleanups of a commit run
   * before its mount effects, so the next viewer finds the list set.
   */
  leave(playing: boolean, siblings: Siblings | undefined) {
    this.urls = playing
      ? [siblings?.next, siblings?.previous]
          .filter((sibling): sibling is ViewerFile => sibling != null)
          .map((sibling) => new URL(sibling.inlineURL, location.href).href)
      : [];
  }
}

/** Starts playing, or leaves it to the user when the browser refuses. */
export function autoplay(media: HTMLMediaElement) {
  Promise.resolve(media.play()).catch(() => {
    // Refused by the autoplay policy: the user presses play.
  });
}
