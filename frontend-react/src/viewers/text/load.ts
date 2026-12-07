import { fetchContent } from "@/viewers/content";
import type { ViewerFile } from "@/viewers/types";

/**
 * The size above which the server stops reading a text file into `content`
 * and sends it as `blob` (files.FileInfo.detectType).
 */
export const SERVER_TEXT_LIMIT = 10 * 1024 * 1024;

/** How much of each end of a larger file is shown. */
export const PART = 1024 * 1024;

/** How much of the start is checked for binary content. */
const SNIFF = 8 * 1024;

/** What the viewer shows of a file. */
export type LoadedText =
  | { kind: "whole"; text: string }
  | {
      kind: "ends";
      /** The first lines, ending with a newline. */
      head: string;
      /** The last lines. */
      tail: string;
      /** The bytes between the two, with the partial lines cut off. */
      omitted: number;
    };

/** The content is not text, so the viewer gives up on it. */
export class BinaryContentError extends Error {
  constructor() {
    super("binary content");
    this.name = "BinaryContentError";
  }
}

/**
 * Whether bytes look like binary content, by the test of the server's
 * isBinary (files/utils.go): a control character up to backspace. Invalid
 * UTF-8, which the server also counts, is decoded with replacement
 * characters instead, so a Latin-1 log still shows.
 */
export function isBinary(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, SNIFF);
  for (let i = 0; i < end; i++) {
    if (bytes[i] <= 8) return true;
  }
  return false;
}

/** isBinary for content the server already decoded. */
function isBinaryText(text: string): boolean {
  const end = Math.min(text.length, SNIFF);
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) <= 8) return true;
  }
  return false;
}

/**
 * Reads a response body up to `max` bytes and cancels the rest, so a server
 * that ignores the Range still sends no more than needed. With `sniff`, the
 * start is checked as soon as it arrives, so a video with a code extension
 * (an MPEG-TS `.ts`) is not downloaded whole before the viewer gives up.
 */
async function readBytes(
  res: Response,
  max: number,
  sniff: boolean
): Promise<Uint8Array> {
  if (res.body === null) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  let sniffed = !sniff;
  try {
    while (length < max) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      length += value.length;
      if (!sniffed && length >= SNIFF) {
        sniffed = true;
        if (isBinary(join(chunks, length))) throw new BinaryContentError();
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  const bytes = join(chunks, Math.min(length, max));
  if (!sniffed && isBinary(bytes)) throw new BinaryContentError();
  return bytes;
}

function join(chunks: Uint8Array[], length: number): Uint8Array {
  if (chunks.length === 1 && chunks[0].length === length) return chunks[0];
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    if (offset >= length) break;
    bytes.set(chunk.subarray(0, length - offset), offset);
    offset += chunk.length;
  }
  return bytes;
}

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

const NEWLINE = 0x0a;

/**
 * Loads what the text viewer shows of a file.
 *
 * A `text` or `textImmutable` file comes from its `content` when the
 * resource has it (a user's file), else whole from the inline URL (a shared
 * one). Any other type reached the viewer by its extension. Up to the
 * server's 10 MiB limit it is read whole; above it, only its first and last
 * MiB are fetched with Range requests and cut to whole lines.
 *
 * The start is always checked for binary content: the server tests only
 * files without a `text/` MIME type, and the host's table can give one to a
 * binary file (Debian's maps `.ts` to Qt Linguist, so an MPEG-TS video
 * arrives as `text` with its bytes in `content`).
 */
export async function loadText(
  file: ViewerFile,
  signal?: AbortSignal
): Promise<LoadedText> {
  const { resource } = file;
  if (resource.type === "text" || resource.type === "textImmutable") {
    if (resource.content !== undefined) {
      if (isBinaryText(resource.content)) throw new BinaryContentError();
      return { kind: "whole", text: resource.content };
    }
    const res = await fetchContent(file.inlineURL, { signal });
    return {
      kind: "whole",
      text: decode(await readBytes(res, Infinity, true)),
    };
  }

  if (resource.size <= SERVER_TEXT_LIMIT) {
    const res = await fetchContent(file.inlineURL, { signal });
    return {
      kind: "whole",
      text: decode(await readBytes(res, Infinity, true)),
    };
  }

  const headRes = await fetchContent(file.inlineURL, {
    signal,
    range: `bytes=0-${PART - 1}`,
  });
  let head = await readBytes(headRes, PART, true);
  const tailRes = await fetchContent(file.inlineURL, {
    signal,
    range: `bytes=-${PART}`,
  });
  // A server that ignores the Range sends the start of the file again, so
  // there is no tail to show then.
  let tail =
    tailRes.status === 206
      ? await readBytes(tailRes, PART, false)
      : (void tailRes.body?.cancel(), new Uint8Array());

  // Keep whole lines, which also keeps a character split by the cut out.
  const lastNewline = head.lastIndexOf(NEWLINE);
  if (lastNewline !== -1) head = head.subarray(0, lastNewline + 1);
  const firstNewline = tail.indexOf(NEWLINE);
  if (firstNewline !== -1 && firstNewline < tail.length - 1) {
    tail = tail.subarray(firstNewline + 1);
  }
  return {
    kind: "ends",
    head: decode(head),
    tail: decode(tail),
    omitted: Math.max(0, resource.size - head.length - tail.length),
  };
}

/** The content is not valid UTF-8, so saving it would change its bytes. */
export class NotUtf8Error extends Error {
  constructor() {
    super("not UTF-8");
    this.name = "NotUtf8Error";
  }
}

/**
 * Loads a file to edit: its current bytes from the inline URL, not the
 * `content` of the resource, which the server's JSON encoding turned invalid
 * UTF-8 into replacement characters in (a Latin-1 file it serves as
 * `text/plain`), and which may be older than the file. Saving writes the
 * text back as UTF-8, so the file has to be UTF-8 already for that to keep
 * every byte; a byte order mark stays in the text and is written back too.
 */
export async function loadEditableText(
  file: ViewerFile,
  signal?: AbortSignal
): Promise<string> {
  const res = await fetchContent(file.inlineURL, { signal, cache: "no-store" });
  const bytes = await readBytes(res, Infinity, true);
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes
    );
  } catch {
    throw new NotUtf8Error();
  }
}
