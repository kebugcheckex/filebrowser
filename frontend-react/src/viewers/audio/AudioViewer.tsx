import { useEffect, useRef, useState, type CSSProperties } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import AudiotrackIcon from "@mui/icons-material/Audiotrack";
import { Audio, AudioPlayer, AudioSkin } from "@videojs/react/audio";
import "@videojs/react/audio/skin.css";
import {
  Autoplay,
  autoplay,
  canPlayExtension,
  MEDIA_ERR_ABORTED,
  RATES,
  usePageKeys,
} from "@/viewers/media/controls";
import type { ViewerFile, ViewerProps } from "@/viewers/types";
import { updatePosition, useMediaSession } from "./session";

/**
 * Formats that browsers rarely play, with the type to ask canPlayType about
 * (see canPlayExtension). MIDI is a score, not a recording, and no browser
 * plays it; Safari plays AIFF.
 */
const UNPLAYABLE: Record<string, string> = {
  ".wma": "audio/x-ms-wma",
  ".ra": "audio/vnd.rn-realaudio",
  ".ram": "audio/vnd.rn-realaudio",
  ".ape": "audio/x-ape",
  ".wv": "audio/x-wavpack",
  ".mid": "audio/midi",
  ".midi": "audio/midi",
  ".amr": "audio/amr",
  ".aif": "audio/aiff",
  ".aiff": "audio/aiff",
  ".aifc": "audio/aiff",
  ".ac3": "audio/ac3",
  ".dts": "audio/vnd.dts",
};

// The speed the user chose, which holds for the next files.
let preferredRate = 1;

// The neighbors of a file that was playing, or played to its end, when the
// viewer left it.
const autoplayNext = new Autoplay();

/**
 * Audio in the Video.js audio player, with the folder's cover and the file's
 * name above it. A file that plays to its end opens the next audio file of
 * the folder, which starts playing, and so does any neighbor opened while a
 * file plays, like the Vue autoplay. The system's media controls show the
 * file and its cover and move through the folder.
 */
export default function AudioViewer({
  file,
  onFail,
  siblings,
  cover,
}: ViewerProps) {
  const theme = useTheme();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playable] = useState(() =>
    canPlayExtension("audio", UNPLAYABLE, file.resource.extension)
  );
  const coverURL = cover == null ? null : coverSource(cover);
  const [coverFailed, setCoverFailed] = useState<string | null>(null);
  const showCover = coverURL !== null && coverFailed !== coverURL;

  useEffect(() => {
    if (!playable) onFail(new Error(`${file.resource.extension}: unsupported`));
  }, [playable, onFail, file.resource.extension]);

  useMediaSession(audioRef, {
    file,
    coverURL: showCover ? coverURL : null,
    siblings,
  });
  usePageKeys(audioRef);

  const failed = (element: HTMLAudioElement) => {
    const error = element.error;
    if (error?.code === MEDIA_ERR_ABORTED) return;
    onFail(new Error(error?.message || "The audio cannot be played"));
  };

  // Whether the file is playing, or played to its end, which the cleanup
  // reads: by then the element is out of the page and may be paused.
  const playing = useRef(false);
  const latest = useRef({ siblings, failed });
  useEffect(() => {
    latest.current = { siblings, failed };
  });

  useEffect(() => {
    const audio = audioRef.current;
    if (audio === null) return;
    audio.defaultPlaybackRate = preferredRate;
    audio.playbackRate = preferredRate;
    // The element exists, and loads, before React puts it in the page (a
    // Suspense boundary holds a revealed tree back for a moment), and React
    // drops the events it fires until then.
    if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
      updatePosition(audio);
    } else if (audio.error != null) {
      latest.current.failed(audio);
    }
    if (autoplayNext.take(audio.src)) autoplay(audio);
    return () => autoplayNext.leave(playing.current, latest.current.siblings);
  }, []);

  if (!playable) return null;

  const skinStyle: CSSProperties = {
    width: "100%",
    // The skin's public settings: the app's color and font.
    ...({
      "--media-accent-color": theme.palette.primary.main,
      "--media-accent-text-color": theme.palette.primary.contrastText,
      "--media-font-family": theme.typography.fontFamily,
    } as CSSProperties),
  };
  const artSize = "min(100%, 20rem, 40dvh)";

  return (
    <Box
      sx={{
        width: "100%",
        maxWidth: 560,
        p: 2,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 2,
      }}
    >
      {showCover ? (
        <Box
          component="img"
          src={coverURL}
          // The name under it says what it is.
          alt=""
          onError={() => setCoverFailed(coverURL)}
          sx={{
            width: artSize,
            aspectRatio: "1",
            objectFit: "contain",
            borderRadius: 1,
          }}
        />
      ) : (
        <Box
          aria-hidden
          sx={{
            width: artSize,
            aspectRatio: "1",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 1,
            bgcolor: "action.hover",
          }}
        >
          <AudiotrackIcon color="action" sx={{ fontSize: "6rem" }} />
        </Box>
      )}
      <Typography
        variant="h6"
        component="h2"
        sx={{ textAlign: "center", overflowWrap: "anywhere" }}
      >
        {file.resource.name}
      </Typography>
      <AudioPlayer defaultPlaybackRates={RATES}>
        <AudioSkin data-player="" style={skinStyle}>
          <Audio
            ref={audioRef}
            src={file.inlineURL}
            aria-label={file.resource.name}
            preload="metadata"
            onLoadedMetadata={(event) => updatePosition(event.currentTarget)}
            onDurationChange={(event) => updatePosition(event.currentTarget)}
            onSeeked={(event) => updatePosition(event.currentTarget)}
            onPlay={(event) => {
              playing.current = true;
              updatePosition(event.currentTarget);
            }}
            onPause={(event) => {
              // A file that ended pauses too, and plays on into the next.
              playing.current = event.currentTarget.ended;
              updatePosition(event.currentTarget);
            }}
            onEnded={() => {
              playing.current = true;
              const { siblings } = latest.current;
              if (siblings?.next != null) siblings.openNext();
            }}
            onRateChange={(event) => {
              // Also the player's speed menu and keys.
              const value = event.currentTarget.playbackRate;
              if (value > 0) preferredRate = value;
              updatePosition(event.currentTarget);
            }}
            onError={(event) => failed(event.currentTarget)}
          />
        </AudioSkin>
      </AudioPlayer>
    </Box>
  );
}

/** The cover, reduced by the preview handler where it can. */
function coverSource(cover: ViewerFile): string {
  return cover.previewURL?.("big") ?? cover.inlineURL;
}
