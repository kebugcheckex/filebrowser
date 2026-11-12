import { canPlayExtension } from "@/viewers/media/controls";
import type { ViewerFile } from "@/viewers/types";

/**
 * Formats that browsers do not play, by extension, with the type to ask
 * canPlayType about (see canPlayExtension). Every other video is handed to
 * the browser, which sniffs it: Chrome plays most Matroska files although it
 * denies the type.
 */
const UNPLAYABLE: Record<string, string> = {
  ".avi": "video/x-msvideo",
  ".wmv": "video/x-ms-wmv",
  ".asf": "video/x-ms-asf",
  ".flv": "video/x-flv",
  ".f4v": "video/x-f4v",
  ".mpg": "video/mpeg",
  ".mpeg": "video/mpeg",
  ".vob": "video/dvd",
  ".rm": "application/vnd.rn-realmedia",
  ".rmvb": "application/vnd.rn-realmedia-vbr",
  ".ts": "video/mp2t",
  ".m2ts": "video/mp2t",
  ".mts": "video/mp2t",
};

export function canPlay(file: ViewerFile): boolean {
  return canPlayExtension("video", UNPLAYABLE, file.resource.extension);
}

export interface Track {
  src: string;
  label: string;
  language?: string;
}

/**
 * The subtitle tracks of a video, labeled from the subtitle file's name
 * after the video's own: `movie.en.srt` next to `movie.mp4` is "en", in
 * English, and `Subs/English.srt` is "English".
 */
export function subtitleTracks(file: ViewerFile): Track[] {
  const paths = file.resource.subtitles ?? [];
  const base = file.resource.name.replace(/\.[^.]*$/, "");
  return file.subtitleURLs.map((src, index) => {
    const name = paths[index]?.split("/").pop() ?? "";
    const stem = name.replace(/\.[^.]*$/, "");
    const rest = stem.startsWith(base + ".") ? stem.slice(base.length + 1) : "";
    const language = rest
      .split(".")
      .find((part) => /^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})?$/i.test(part))
      ?.replace("_", "-");
    return {
      src,
      label: rest || stem || String(index + 1),
      ...(language !== undefined && { language }),
    };
  });
}
