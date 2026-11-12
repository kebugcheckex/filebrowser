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
import {
  Autoplay,
  autoplay,
  MEDIA_ERR_ABORTED,
  RATES,
  usePageKeys,
} from "@/viewers/media/controls";
import type { ViewerProps } from "@/viewers/types";
import { useSize } from "@/viewers/useSize";
import { canPlay, subtitleTracks } from "./media";
import { loadPosition, positionKey, savePosition } from "./positions";

/** How often, in seconds of playback, the position is saved while playing. */
const SAVE_EVERY = 5;

// The speed the user chose, which holds for the next videos.
let preferredRate = 1;

// The neighbors of a video that was playing when the viewer left it.
const autoplayNext = new Autoplay();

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
    if (autoplayNext.take(video.src)) autoplay(video);
    const onPageHide = () => latest.current.save(video);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      const { save, siblings } = latest.current;
      save(video);
      // Playing on into the next or previous video, like Preview.vue: a
      // video that was playing or played to its end.
      autoplayNext.leave(playing.current, siblings);
    };
  }, []);

  // The player's keys for the rest of the page; the arrows stay the page's.
  usePageKeys(videoRef, { fullscreen: true });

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
