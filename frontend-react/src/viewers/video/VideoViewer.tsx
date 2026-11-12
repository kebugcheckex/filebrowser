import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type SyntheticEvent,
  type TouchEvent,
} from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";
import { Video, VideoPlayer, VideoSkin } from "@videojs/react/video";
import "@videojs/react/video/skin.css";
import { useTranslation } from "react-i18next";
import type { ViewerFile, ViewerProps } from "@/viewers/types";
import { useSize } from "@/viewers/useSize";
import { isForSomethingElse, isPlainKey } from "@/views/files/keys";
import { canPlay, RATES, SKIP, subtitleTracks } from "./media";
import { loadPosition, positionKey, savePosition } from "./positions";

/** How often, in seconds of playback, the position is saved while playing. */
const SAVE_EVERY = 5;

/** MediaError.MEDIA_ERR_ABORTED: the load stopped, which is no failure. */
const MEDIA_ERR_ABORTED = 1;

// The speed the user chose, which holds for the next videos.
let preferredRate = 1;

// The files that start playing when they open: the neighbors of a video
// that was playing when the viewer left it, as Preview.vue autoplays.
let autoplayURLs: string[] = [];

const stopTouch = (event: TouchEvent) => event.stopPropagation();

/**
 * Videos in the Video.js player: its controls, gestures, keys, speed,
 * subtitle, picture-in-picture, and fullscreen controls, with the server's
 * subtitles as tracks, a speed that holds for the next videos, and the
 * position remembered per file. A format the browser cannot play falls back
 * to the download.
 *
 * The player renders no text of its own outside its English labels: without
 * an I18nProvider it neither loads a locale pack nor asks the browser's
 * translation model for one.
 */
export default function VideoViewer({ file, onFail, siblings }: ViewerProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playable] = useState(() => canPlay(file));
  const [noPicture, setNoPicture] = useState(false);
  // The picture's width over its height, once known, to size the player to
  // it, so that its controls sit on the picture.
  const [ratio, setRatio] = useState<number | null>(null);
  const [stageElement, setStageElement] = useState<HTMLDivElement | null>(null);
  const stage = useSize(stageElement);
  const tracks = subtitleTracks(file);
  const key = positionKey(file);
  const modified = file.resource.modified;

  useEffect(() => {
    if (!playable) onFail(new Error(`${file.resource.extension}: unsupported`));
  }, [playable, onFail, file.resource.extension]);

  // Saving waits for the length, so that a video left before it loaded
  // does not forget where it was.
  const ready = useRef(false);
  const lastSaved = useRef(0);
  const save = (element: HTMLVideoElement) => {
    if (!ready.current) return;
    lastSaved.current = element.currentTime;
    savePosition(key, modified, element.currentTime, element.duration);
  };

  const metadataLoaded = (element: HTMLVideoElement) => {
    if (ready.current) return;
    element.playbackRate = preferredRate;
    const position = loadPosition(key, modified, element.duration);
    if (position !== null) element.currentTime = position;
    lastSaved.current = element.currentTime;
    ready.current = true;
    const picture = element.videoWidth > 0 && element.videoHeight > 0;
    setNoPicture(!picture);
    setRatio(picture ? element.videoWidth / element.videoHeight : null);
  };

  const onTimeUpdate = (event: SyntheticEvent<HTMLVideoElement>) => {
    const element = event.currentTarget;
    if (Math.abs(element.currentTime - lastSaved.current) >= SAVE_EVERY) {
      save(element);
    }
  };

  const failed = (element: HTMLVideoElement) => {
    const error = element.error;
    if (error?.code === MEDIA_ERR_ABORTED) return;
    onFail(new Error(error?.message || "The video cannot be played"));
  };

  // Whether the video is playing, or played to its end, which the cleanup
  // reads: by then the element is out of the page and may be paused.
  const playing = useRef(false);
  const latest = useRef({ save, siblings, metadataLoaded, failed });
  useEffect(() => {
    latest.current = { save, siblings, metadataLoaded, failed };
  });

  useEffect(() => {
    const video = videoRef.current;
    if (video === null) return;
    video.defaultPlaybackRate = preferredRate;
    video.playbackRate = preferredRate;
    // The element exists, and loads, before React puts it in the page (a
    // Suspense boundary holds a revealed tree back for a moment), and React
    // drops the events it fires until then.
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      latest.current.metadataLoaded(video);
    } else if (video.error != null) {
      latest.current.failed(video);
    }
    // The unmount cleanups of a commit run before its mount effects, so the
    // video this one replaces has set the list by now.
    if (autoplayURLs.includes(video.src)) {
      Promise.resolve(video.play()).catch(() => {
        // Refused by the autoplay policy: the user presses play.
      });
    }
    autoplayURLs = [];
    const onPageHide = () => latest.current.save(video);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      const { save, siblings } = latest.current;
      save(video);
      // Playing on into the next or previous video, like Preview.vue: a
      // video that was playing or played to its end.
      autoplayURLs = playing.current
        ? [siblings?.next, siblings?.previous]
            .filter((sibling): sibling is ViewerFile => sibling != null)
            .map((sibling) => new URL(sibling.inlineURL, location.href).href)
        : [];
    };
  }, []);

  // The player's own keys listen on it, so they work once it has the focus.
  // These are the same keys for the rest of the page, which has no other use
  // for them: k or space plays and pauses, j and l skip, m mutes, f goes
  // fullscreen, < and > change the speed. The arrows stay the page's
  // (previous and next), and a space on a focused button or link is its own.
  const onKeyDown = (event: KeyboardEvent) => {
    const video = videoRef.current;
    if (
      video === null ||
      event.defaultPrevented ||
      !isPlainKey(event) ||
      isForSomethingElse(event.target)
    ) {
      return;
    }
    const player = video.closest<HTMLElement>("[data-player]");
    const target = event.target instanceof Element ? event.target : null;
    if (player === null || (target !== null && player.contains(target))) {
      return;
    }
    const index = RATES.indexOf(video.playbackRate);
    const setRate = (value: number) => {
      video.playbackRate = value;
    };
    switch (event.key) {
      case " ":
        if (target?.closest("button, a") != null) return;
        togglePlay(video);
        break;
      case "k":
        togglePlay(video);
        break;
      case "j":
        seek(video, -SKIP);
        break;
      case "l":
        seek(video, SKIP);
        break;
      case "m":
        video.muted = !video.muted;
        break;
      case "f":
        toggleFullscreen(player);
        break;
      case "<":
        if (index > 0) setRate(RATES[index - 1]);
        else if (index === -1) setRate(1);
        break;
      case ">":
        if (index !== -1 && index < RATES.length - 1) {
          setRate(RATES[index + 1]);
        } else if (index === -1) setRate(1);
        break;
      default:
        return;
    }
    event.preventDefault();
  };
  const keyRef = useRef(onKeyDown);
  useEffect(() => {
    keyRef.current = onKeyDown;
  });
  useEffect(() => {
    const key = (event: KeyboardEvent) => keyRef.current(event);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  if (!playable) return null;

  const fit =
    ratio === null || stage.width <= 0 || stage.height <= 0
      ? { width: "100%", height: "100%" }
      : {
          width: Math.min(stage.width, stage.height * ratio),
          height: Math.min(stage.height, stage.width / ratio),
        };

  const skinStyle: CSSProperties = {
    position: "absolute",
    inset: 0,
    margin: "auto",
    ...fit,
    // The skin's public settings: the app's color and font.
    ...({
      "--media-accent-color": theme.palette.primary.main,
      "--media-accent-text-color": theme.palette.primary.contrastText,
      "--media-font-family": theme.typography.fontFamily,
    } as CSSProperties),
  };

  return (
    <Box
      sx={{
        alignSelf: "stretch",
        width: "100%",
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        gap: 1,
        p: 1,
      }}
    >
      {noPicture && <Alert severity="info">{t("files.noVideoPicture")}</Alert>}
      <Box
        ref={setStageElement}
        // A drag along the timeline is not a swipe to the next file.
        onTouchStart={stopTouch}
        onTouchEnd={stopTouch}
        sx={{ position: "relative", flex: "1 1 auto", minHeight: 0 }}
      >
        <VideoPlayer defaultPlaybackRates={RATES}>
          <VideoSkin data-player="" style={skinStyle}>
            <Video
              ref={videoRef}
              src={file.inlineURL}
              aria-label={file.resource.name}
              playsInline
              preload="metadata"
              onLoadedMetadata={(event) => metadataLoaded(event.currentTarget)}
              onTimeUpdate={onTimeUpdate}
              onPlay={() => {
                playing.current = true;
              }}
              onPause={(event) => {
                // A video that ended pauses too, and plays on into the next.
                playing.current = event.currentTarget.ended;
                save(event.currentTarget);
              }}
              onSeeked={(event) => save(event.currentTarget)}
              onEnded={(event) => save(event.currentTarget)}
              onRateChange={(event) => {
                // Also the player's speed menu and keys.
                const value = event.currentTarget.playbackRate;
                if (value > 0) preferredRate = value;
              }}
              onError={(event) => failed(event.currentTarget)}
            >
              {tracks.map((track, index) => (
                <track
                  key={track.src}
                  kind="subtitles"
                  src={track.src}
                  label={track.label}
                  srcLang={track.language}
                  default={index === 0}
                />
              ))}
            </Video>
          </VideoSkin>
        </VideoPlayer>
      </Box>
    </Box>
  );
}

function togglePlay(video: HTMLVideoElement) {
  if (video.paused) {
    Promise.resolve(video.play()).catch(() => {
      // Refused, by the autoplay policy or a source that cannot play; the
      // error event reports the latter.
    });
  } else {
    video.pause();
  }
}

function seek(video: HTMLVideoElement, by: number) {
  if (video.readyState < HTMLMediaElement.HAVE_METADATA) return;
  const end = Number.isFinite(video.duration) ? video.duration : Infinity;
  video.currentTime = Math.min(end, Math.max(0, video.currentTime + by));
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
