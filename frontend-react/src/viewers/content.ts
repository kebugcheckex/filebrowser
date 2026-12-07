import { noDownloadPermission } from "@/api/files";
import { StatusError } from "@/api/utils";

/**
 * Fetches one of a ViewerFile's URLs for a viewer that reads the content
 * itself. The request authenticates with the auth cookie, like the media
 * elements and the downloads, or with the share token in the URL.
 *
 * The raw and view handlers answer 202 with an empty body when the user has
 * no download permission, so a 202 throws instead of reading as an empty
 * file, and so does any status outside 2xx. A 206 is the answer to a Range.
 */
export async function fetchContent(
  url: string,
  init: { signal?: AbortSignal; range?: string; cache?: RequestCache } = {}
): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      credentials: "same-origin",
      signal: init.signal,
      ...(init.cache !== undefined && { cache: init.cache }),
      ...(init.range !== undefined && { headers: { Range: init.range } }),
    });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      throw new StatusError("000 No connection", 0, true);
    }
    throw new StatusError("000 No connection", 0);
  }

  if (res.status === 202) {
    void res.body?.cancel();
    throw noDownloadPermission();
  }
  if (res.status < 200 || res.status > 299) {
    const body = await res.text();
    throw new StatusError(
      body.trim() || `${res.status} ${res.statusText}`,
      res.status
    );
  }
  return res;
}
