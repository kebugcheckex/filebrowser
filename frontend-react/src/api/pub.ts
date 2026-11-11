// Copied from frontend/src/api/pub.ts. fetch takes an AbortSignal and sets
// `hash`; download is split into one file (download) and archives
// (downloadArchive) as in ./files, and both encode the paths, which the Vue
// copy puts in the URL as they are. Keep the copies in step.
import { baseURL } from "@/utils/constants";
import { encodePath } from "@/utils/url";
import type { ArchiveFormat } from "./files";
import { createURL, fetchURL, removePrefix, StatusError } from "./utils";

/**
 * Fetches a `/share/<hash>/...` location without the session: the share is
 * authenticated by its password, sent encoded as the server unescapes it.
 * Returns the resource with `url` set to the location and `hash` to the share
 * hash, and each item's `url` to its own location.
 */
export async function fetch(url: string, password = "", signal?: AbortSignal) {
  url = removePrefix(url);

  const res = await fetchURL(
    `/api/public/share${url}`,
    {
      signal,
      headers: { "X-SHARE-PASSWORD": encodeURIComponent(password) },
    },
    false
  );

  let data: Resource;
  try {
    data = (await res.json()) as Resource;
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      throw new StatusError("000 No connection", 0, true);
    }
    throw e;
  }
  data.url = `/share${url}`;
  data.hash = url.split("/")[1];

  if (data.isDir) {
    if (!data.url.endsWith("/")) data.url += "/";
    data.items = data.items.map((item, index) => {
      item.index = index;
      item.url = `${data.url}${encodeURIComponent(item.name)}`;

      if (item.isDir) {
        item.url += "/";
      }

      return item;
    });
  }

  return data;
}

/** What the download URLs of a share need: its hash and token. */
export interface ShareAccess {
  hash: string;
  /** Lets a password-protected share through without the password. */
  token?: string;
}

/**
 * The download URL of `path`, a path the server listed inside the share. A
 * folder downloads as a zip archive.
 */
export function getDownloadURL(
  share: ShareAccess,
  path: string,
  inline = false
) {
  const params = {
    ...(inline && { inline: "true" }),
    ...(share.token && { token: share.token }),
  };

  return createURL("api/public/dl/" + share.hash + path, params);
}

/** The URL that serves `path` inline with its own type, for HTML files. */
export function getViewURL(share: ShareAccess, path: string) {
  const params = {
    ...(share.token && { token: share.token }),
  };

  return createURL("api/public/view/" + share.hash + path, params);
}

function clickLink(href: string, name: string) {
  const link = document.createElement("a");
  link.href = href;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

const tokenParam = (share: ShareAccess) =>
  share.token ? `token=${encodeURIComponent(share.token)}` : "";

/**
 * Downloads one file of the share. As in files.download, a one-byte ranged
 * request checks the response first, so an error shows a message instead of
 * a blank page.
 */
export async function download(share: ShareAccess, path: string, name: string) {
  const url = `/api/public/dl/${share.hash}${encodePath(path)}?${tokenParam(share)}`;
  let res: Response;
  try {
    res = await fetchURL(url, { headers: { Range: "bytes=0-0" } }, false);
  } catch (e) {
    // An empty file cannot satisfy any range, but it exists and downloads.
    if (!(e instanceof StatusError && e.status === 416)) throw e;
    res = new Response(null, { status: 416 });
  }
  void res.body?.cancel();

  clickLink(`${baseURL}${url}`, name);
}

/**
 * Downloads `paths` (paths the server listed inside the share) as one
 * archive. A single folder is archived on its own path; several items go in
 * the files parameter, each encoded, which the server splits on "," and
 * unescapes one by one. There is no check first, because a request would make
 * the server build the archive.
 */
export function downloadArchive(
  format: ArchiveFormat,
  share: ShareAccess,
  ...paths: string[]
) {
  let url = `${baseURL}/api/public/dl/${share.hash}`;

  if (paths.length === 1) {
    url += encodePath(paths[0]) + "?";
  } else {
    const arg = paths.map((path) => encodePath(path)).join(",");
    url += `/?files=${encodeURIComponent(arg)}&`;
  }

  url += `algo=${format}`;
  const token = tokenParam(share);
  if (token) url += `&${token}`;

  clickLink(url, "");
}
