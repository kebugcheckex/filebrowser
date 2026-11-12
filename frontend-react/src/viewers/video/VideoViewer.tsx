import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
  type TouchEvent,
} from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Tooltip from "@mui/material/Tooltip";
import Forward10Icon from "@mui/icons-material/Forward10";
import PictureInPictureAltIcon from "@mui/icons-material/PictureInPictureAlt";
import Replay10Icon from "@mui/icons-material/Replay10";
import SpeedIcon from "@mui/icons-material/Speed";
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

/** A button of the bar under the video, which waits for its length. */
function ControlButton({
  label,
  icon,
  onClick,
  disabled,
  pressed,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled: boolean;
  pressed?: boolean;
}) {
  return (
    <Tooltip title={label}>
      <span>
        <IconButton
          size="small"
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
          disabled={disabled}
          color={pressed === true ? "primary" : "default"}
        >
          {icon}
        </IconButton>
      </span>
    </Tooltip>
  );
}

/**
 * Videos with the browser's own player: its controls, fullscreen and
 * subtitle menu, the server's subtitles as tracks, a playback speed that
 * holds for the next videos, picture-in-picture, and the position remembered
 * per file. A format the browser cannot play falls back to the download.
 */
export default function VideoViewer({ file, onFail, siblings }: ViewerProps) {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playable] = useState(() => canPlay(file));
  const [loaded, setLoaded] = useState(false);
  const [noPicture, setNoPicture] = useState(false);
  // The picture's width over its height, once known, to size the element
  // to it, so that the browser's controls sit on the picture.
  const [ratio, setRatio] = useState<number | null>(null);
  const [stageElement, setStageElement] = useState<HTMLDivElement | null>(null);
  const stage = useSize(stageElement);
  const [rate, setRate] = useState(preferredRate);
  const [pip, setPip] = useState(false);
  const [rateMenu, setRateMenu] = useState<HTMLElement | null>(null);
  const tracks = subtitleTracks(file);
  const key = positionKey(file);
  const modified = file.resource.modified;
  const pipSupported =
    typeof document !== "undefined" &&
    document.pictureInPictureEnabled === true;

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

  // Whether the video is playing, or played to its end, which the cleanup
  // reads: by then the element is out of the page and may be paused.
  const playing = useRef(false);
  const latest = useRef({ save, siblings });
  useEffect(() => {
    latest.current = { save, siblings };
  });

  useEffect(() => {
    const video = videoRef.current;
    if (video === null) return;
    video.defaultPlaybackRate = preferredRate;
    video.playbackRate = preferredRate;
    // The unmount cleanups of a commit run before its mount effects, so the
    // video this one replaces has set the list by now.
    if (autoplayURLs.includes(video.src)) {
      Promise.resolve(video.play()).catch(() => {
        // Refused by the autoplay policy: the user presses play.
      });
    }
    autoplayURLs = [];
    const onPageHide = () => latest.current.save(video);
    const onEnterPip = () => setPip(true);
    const onLeavePip = () => setPip(false);
    window.addEventListener("pagehide", onPageHide);
    video.addEventListener("enterpictureinpicture", onEnterPip);
    video.addEventListener("leavepictureinpicture", onLeavePip);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      video.removeEventListener("enterpictureinpicture", onEnterPip);
      video.removeEventListener("leavepictureinpicture", onLeavePip);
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

  const onLoadedMetadata = (event: SyntheticEvent<HTMLVideoElement>) => {
    const element = event.currentTarget;
    element.playbackRate = preferredRate;
    const position = loadPosition(key, modified, element.duration);
    if (position !== null) element.currentTime = position;
    lastSaved.current = element.currentTime;
    ready.current = true;
    setLoaded(true);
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

  const onError = (event: SyntheticEvent<HTMLVideoElement>) => {
    const error = event.currentTarget.error;
    if (error?.code === MEDIA_ERR_ABORTED) return;
    onFail(new Error(error?.message || "The video cannot be played"));
  };

  const changeRate = (value: number) => {
    const video = videoRef.current;
    preferredRate = value;
    setRate(value);
    if (video === null) return;
    video.defaultPlaybackRate = value;
    video.playbackRate = value;
  };

  const seek = (by: number) => {
    const video = videoRef.current;
    if (video === null || !loaded) return;
    const end = Number.isFinite(video.duration) ? video.duration : Infinity;
    video.currentTime = Math.min(end, Math.max(0, video.currentTime + by));
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (video === null) return;
    if (video.paused) {
      Promise.resolve(video.play()).catch(() => {
        // Refused, by the autoplay policy or a source that cannot play;
        // the error event reports the latter.
      });
    } else {
      video.pause();
    }
  };

  const togglePip = () => {
    const video = videoRef.current;
    if (video === null) return;
    const request =
      document.pictureInPictureElement === video
        ? document.exitPictureInPicture()
        : video.requestPictureInPicture();
    request.catch(() => {});
  };

  const toggleFullscreen = () => {
    const video = videoRef.current;
    if (video === null) return;
    const request =
      document.fullscreenElement === video
        ? document.exitFullscreen()
        : video.requestFullscreen?.();
    request?.catch(() => {});
  };

  // Keys like the players of the web: k or space plays and pauses, j and l
  // skip, m mutes, f goes fullscreen, < and > change the speed. The arrows
  // are the page's (previous and next) unless the video has the focus, and
  // so is a space on a focused button or link.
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
    const inControl =
      event.target instanceof Element &&
      event.target.closest("video, button, a") !== null;
    const index = RATES.indexOf(rate);
    switch (event.key) {
      case " ":
        if (inControl) return;
        togglePlay();
        break;
      case "k":
        togglePlay();
        break;
      case "j":
        seek(-SKIP);
        break;
      case "l":
        seek(SKIP);
        break;
      case "m":
        video.muted = !video.muted;
        break;
      case "f":
        toggleFullscreen();
        break;
      case "<":
        if (index > 0) changeRate(RATES[index - 1]);
        else if (index === -1) changeRate(1);
        break;
      case ">":
        if (index !== -1 && index < RATES.length - 1) {
          changeRate(RATES[index + 1]);
        } else if (index === -1) changeRate(1);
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

  return (
    <Box
      sx={{
        alignSelf: "stretch",
        width: "100%",
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 1,
        p: 1,
      }}
    >
      {noPicture && (
        <Alert severity="info" sx={{ alignSelf: "stretch" }}>
          {t("files.noVideoPicture")}
        </Alert>
      )}
      <Box
        ref={setStageElement}
        sx={{
          position: "relative",
          flex: "1 1 auto",
          minHeight: 0,
          width: "100%",
        }}
      >
        <video
          ref={videoRef}
          src={file.inlineURL}
          aria-label={file.resource.name}
          controls
          playsInline
          preload="metadata"
          onLoadedMetadata={onLoadedMetadata}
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
            // Also the speed menu of the browser's own controls.
            const value = event.currentTarget.playbackRate;
            if (value > 0) {
              preferredRate = value;
              setRate(value);
            }
          }}
          onError={onError}
          // A drag along the timeline is not a swipe to the next file.
          onTouchStart={stopTouch}
          onTouchEnd={stopTouch}
          style={{
            position: "absolute",
            inset: 0,
            margin: "auto",
            ...fit,
            objectFit: "contain",
            display: "block",
          }}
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
        </video>
      </Box>
      <Paper
        variant="outlined"
        onTouchStart={stopTouch}
        onTouchEnd={stopTouch}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.25,
          px: 0.5,
          py: 0.25,
          flexShrink: 0,
          flexWrap: "wrap",
          justifyContent: "center",
          maxWidth: "100%",
        }}
      >
        <ControlButton
          label={t("buttons.skipBack", { seconds: SKIP })}
          icon={<Replay10Icon />}
          onClick={() => seek(-SKIP)}
          disabled={!loaded}
        />
        <ControlButton
          label={t("buttons.skipForward", { seconds: SKIP })}
          icon={<Forward10Icon />}
          onClick={() => seek(SKIP)}
          disabled={!loaded}
        />
        <Tooltip title={t("buttons.playbackSpeed")}>
          <Button
            size="small"
            color="inherit"
            startIcon={<SpeedIcon />}
            aria-label={`${t("buttons.playbackSpeed")}: ${rate}×`}
            aria-haspopup="menu"
            aria-expanded={rateMenu !== null}
            onClick={(event) => setRateMenu(event.currentTarget)}
            sx={{ minWidth: "5em", textTransform: "none" }}
          >
            {`${rate}×`}
          </Button>
        </Tooltip>
        <Menu
          anchorEl={rateMenu}
          open={rateMenu !== null}
          onClose={() => setRateMenu(null)}
        >
          {RATES.map((value) => (
            <MenuItem
              key={value}
              selected={value === rate}
              onClick={() => {
                changeRate(value);
                setRateMenu(null);
              }}
            >
              {`${value}×`}
            </MenuItem>
          ))}
        </Menu>
        {pipSupported && (
          <ControlButton
            label={t("buttons.pictureInPicture")}
            icon={<PictureInPictureAltIcon />}
            onClick={togglePip}
            disabled={!loaded}
            pressed={pip}
          />
        )}
      </Paper>
    </Box>
  );
}
