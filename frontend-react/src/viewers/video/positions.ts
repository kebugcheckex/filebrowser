import type { ViewerFile } from "@/viewers/types";

/**
 * Where each video was left, in localStorage, so that it opens there again.
 * An entry holds the file's modification time and is dropped when the file
 * changed. Only the most recent entries are kept.
 */
const STORAGE_KEY = "filebrowser:videoPositions";
const MAX_ENTRIES = 100;

/** A position this close to either end, in seconds, is not kept. */
export const EDGE = 10;

interface Entry {
  position: number;
  modified: string;
  /** When it was saved, to drop the oldest. */
  at: number;
}

/**
 * The key of a file: the path of its inline URL, without the query (the
 * `inline` flag, a share's token), which names it within the user's scope or
 * the share.
 */
export function positionKey(file: ViewerFile): string {
  try {
    return new URL(file.inlineURL, window.location.href).pathname;
  } catch {
    return file.inlineURL;
  }
}

function readAll(): Record<string, Entry> {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "{}"
    );
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, Entry>)
      : {};
  } catch {
    return {};
  }
}

function writeAll(entries: Record<string, Entry>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Storage is full or blocked; the position is simply not kept.
  }
}

/** Where to start the file, or null to start at the beginning. */
export function loadPosition(
  key: string,
  modified: string,
  duration: number
): number | null {
  const entries = readAll();
  const entry = Object.hasOwn(entries, key) ? entries[key] : undefined;
  if (
    typeof entry !== "object" ||
    entry === null ||
    entry.modified !== modified ||
    typeof entry.position !== "number" ||
    !Number.isFinite(duration) ||
    entry.position < EDGE ||
    entry.position >= duration - EDGE
  ) {
    return null;
  }
  return entry.position;
}

/**
 * Keeps the position of the file, or forgets it when it is near the start
 * or the end, or the length is unknown (a stream).
 */
export function savePosition(
  key: string,
  modified: string,
  position: number,
  duration: number
) {
  const entries = readAll();
  if (
    !Number.isFinite(duration) ||
    position < EDGE ||
    position >= duration - EDGE
  ) {
    if (!Object.hasOwn(entries, key)) return;
    delete entries[key];
  } else {
    entries[key] = { position, modified, at: Date.now() };
    const keys = Object.keys(entries);
    if (keys.length > MAX_ENTRIES) {
      keys
        .sort((a, b) => (entries[a].at || 0) - (entries[b].at || 0))
        .slice(0, keys.length - MAX_ENTRIES)
        .forEach((old) => delete entries[old]);
    }
  }
  writeAll(entries);
}
