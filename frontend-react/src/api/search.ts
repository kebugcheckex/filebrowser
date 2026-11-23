// Results are typed as what http/search.go writes ({dir, path}) plus the
// URL, so a folder's URL ends in "/".
import { encodePath } from "@/utils/url";
import { readLines } from "./lines";
import { fetchURL, removePrefix } from "./utils";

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
  await readLines(res, signal, (line) => {
    const item = JSON.parse(line) as { dir: boolean; path: string };
    let url = `/files${base}` + encodePath(item.path);
    if (item.dir) url += "/";
    callback({ dir: item.dir, path: item.path, url });
  });
}
