import type { TFunction } from "i18next";
import type { Property } from "@/components/files/properties/PropertyList";

type NumberFormat = (
  value: number,
  options?: Intl.NumberFormatOptions
) => string;

interface Section {
  title: string;
  rows: Property[];
}

/** Leaves out the rows whose value is missing. */
function rows(...list: (Property | false | undefined | "")[]): Property[] {
  return list.filter(
    (row): row is Property => row !== false && row !== undefined && row !== ""
  );
}

/** "1:02:03", or "2:03" under an hour. */
export function clock(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

// ffprobe names a demuxer by every format it reads; these read better.
const containers: Record<string, string> = {
  "mov,mp4,m4a,3gp,3g2,mj2": "MP4 / QuickTime",
  "matroska,webm": "Matroska / WebM",
};

function container(names: string): string {
  return (
    containers[names] ??
    names
      .split(",")
      .map((name) => name.toUpperCase())
      .join(" / ")
  );
}

/** "eng" as "English", in the UI's language; the code when unknown. */
function languageName(code: string, locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: "language" }).of(code);
    if (name !== undefined && name !== code) return name;
  } catch {
    // Not a code Intl knows.
  }
  return code;
}

/** The sections of the Details tab for an audio or video file. */
export default function mediaSections(
  media: MediaDetails,
  t: TFunction,
  number: NumberFormat,
  locale: string
): Section[] {
  const bitRate = (bps: number) =>
    bps >= 10_000_000
      ? t("properties.megabitsPerSecond", {
          value: number(bps / 1_000_000, { maximumFractionDigits: 1 }),
        })
      : t("properties.kilobitsPerSecond", {
          value: number(Math.round(bps / 1000)),
        });

  const sections: Section[] = [
    {
      title: t("properties.media"),
      rows: rows(
        media.duration !== undefined && {
          label: t("properties.duration"),
          value: clock(media.duration),
        },
        media.container !== undefined && {
          label: t("properties.container"),
          value: container(media.container),
        },
        media.bitRate !== undefined && {
          label: t("properties.bitRate"),
          value: bitRate(media.bitRate),
        },
        media.chapters !== undefined && {
          label: t("properties.chapters"),
          value: number(media.chapters),
        }
      ),
    },
  ];

  const tags = media.tags ?? {};
  sections.push({
    title: t("properties.tags"),
    rows: rows(
      tags.title && { label: t("properties.mediaTitle"), value: tags.title },
      tags.artist && { label: t("properties.artist"), value: tags.artist },
      tags.album && { label: t("properties.album"), value: tags.album },
      tags.date && { label: t("properties.date"), value: tags.date },
      tags.track && { label: t("properties.track"), value: tags.track }
    ),
  });

  // Data and attachment streams, such as timecodes and fonts, say nothing
  // a person looks for.
  const kindOf = (stream: MediaStreamDetails) =>
    stream.cover ? "cover" : stream.kind;
  const shown = media.streams.filter((stream) =>
    ["video", "audio", "subtitle", "cover"].includes(kindOf(stream))
  );
  const counts = new Map<string, number>();
  for (const stream of shown) {
    counts.set(kindOf(stream), (counts.get(kindOf(stream)) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  for (const stream of shown) {
    const kind = kindOf(stream);
    const n = (seen.get(kind) ?? 0) + 1;
    seen.set(kind, n);
    const name = t(`properties.streams.${kind}`);
    const [num, den] = (stream.frameRate ?? "").split("/").map(Number);
    const fps = num > 0 && den > 0 ? num / den : undefined;
    sections.push({
      title:
        (counts.get(kind) ?? 0) > 1
          ? t("properties.streamNumber", { kind: name, n: number(n) })
          : name,
      rows: rows(
        stream.codec !== undefined && {
          label: t("properties.codec"),
          value:
            stream.codec.toUpperCase() +
            (stream.profile ? ` (${stream.profile})` : ""),
        },
        stream.width !== undefined &&
          stream.height !== undefined && {
            label: t("properties.dimensions"),
            value: t("properties.pixels", {
              width: number(stream.width),
              height: number(stream.height),
            }),
          },
        fps !== undefined &&
          !stream.cover && {
            label: t("properties.frameRate"),
            value: t("properties.framesPerSecond", {
              value: number(fps, { maximumFractionDigits: 3 }),
            }),
          },
        stream.pixelFormat !== undefined && {
          label: t("properties.pixelFormat"),
          value: stream.pixelFormat,
        },
        (stream.channelLayout !== undefined ||
          stream.channels !== undefined) && {
          label: t("properties.channels"),
          value:
            stream.channelLayout ??
            t("properties.channelCount", {
              count: stream.channels,
              n: number(stream.channels ?? 0),
            }),
        },
        stream.sampleRate !== undefined && {
          label: t("properties.sampleRate"),
          value: t("properties.kilohertz", {
            value: number(stream.sampleRate / 1000, {
              maximumFractionDigits: 3,
            }),
          }),
        },
        stream.bitRate !== undefined && {
          label: t("properties.bitRate"),
          value: bitRate(stream.bitRate),
        },
        stream.language !== undefined && {
          label: t("properties.language"),
          value: languageName(stream.language, locale),
        }
      ),
    });
  }
  return sections;
}
