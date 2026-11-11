// Copied from frontend/src/api/search.ts. The differences: results are typed
// as what http/search.go writes ({dir, path}) plus the URL, so a folder's URL
// ends in "/" (the Vue copy reads item.isDir, which the server never sends);
// a last line without a newline is not dropped; and a body that breaks off
// is reported like a failed fetch. Keep the copies in step.
import { encodePath } from "@/utils/url";
import { fetchURL, removePrefix, StatusError } from "./utils";

/** One line of the search response, with the `/files/...` URL it opens. */
export interface SearchResult {
  dir: boolean;
  /** Relative to the folder searched in, as the server sends it. */
  path: string;
  url: string;
}

/**
 * Searches the folder `base` (a `/files/...` URL) and calls `callback` for
 * each result as it arrives. The server streams one JSON object per line and
 * an empty line every few seconds to keep the connection open. Aborting
 * `signal` rejects with a canceled StatusError.
 */
export default async function search(
  base: string,
  query: string,
  signal: AbortSignal,
  callback: (item: SearchResult) => void
) {
  base = removePrefix(base);
  if (!base.endsWith("/")) {
    base += "/";
  }

  const res = await fetchURL(
    `/api/search${base}?query=${encodeURIComponent(query)}`,
    { signal }
  );
  if (!res.body) {
    throw new StatusError("000 No connection", 0);
  }

  const emit = (line: string) => {
    if (!line) return;
    const item = JSON.parse(line) as { dir: boolean; path: string };
    let url = `/files${base}` + encodePath(item.path);
    if (item.dir) url += "/";
    callback({ dir: item.dir, path: item.path, url });
  };

  try {
    // Streaming, where the browser supports it, shows results as they come.
    if (typeof res.body.pipeThrough === "function") {
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (value) buffer += value;
        const lines = buffer.split("\n");
        // Keep the incomplete last line for the next chunk.
        buffer = lines.pop() ?? "";
        lines.forEach(emit);
        if (done) break;
      }
      emit(buffer);
    } else {
      (await res.text()).split("\n").forEach(emit);
    }
  } catch (e) {
    if (signal.aborted) {
      throw new StatusError("000 No connection", 0, true);
    }
    // A connection that drops while reading fails with a TypeError.
    if (e instanceof TypeError) {
      throw new StatusError("000 No connection", 0);
    }
    throw e;
  }
}
