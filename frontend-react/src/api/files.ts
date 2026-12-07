// Copied from frontend/src/api/files.ts. fetch is the same apart from the 202
// check, download is split into one file (download) and archives
// (downloadArchive), post takes an AbortSignal (see below), put takes a
// string only, moveCopy leaves closing the dialog to the caller, and the URL
// getters take any resource, not only a listing item. The rest of that
// module comes over with the features that use it. Keep the copies in step.
import { useAuthStore } from "@/stores/auth";
import { baseURL } from "@/utils/constants";
import { isEncodableResponse, makeRawResource } from "@/utils/encodings";
import { canUseTus, upload as postTus, UPLOAD_ABORTED } from "./tus";
import { readLines } from "./lines";
import {
  createURL,
  fetchJSON,
  fetchURL,
  removePrefix,
  StatusError,
} from "./utils";

/**
 * The raw, view and resource handlers answer 202 with an empty body when the
 * user has no download permission. That is a refusal, not an empty file.
 */
export function noDownloadPermission(): StatusError {
  return new StatusError("403 Forbidden", 403);
}

export async function fetch(url: string, signal?: AbortSignal) {
  const encoding = isEncodableResponse(url);
  url = removePrefix(url);
  const res = await fetchURL(`/api/resources${url}`, {
    signal,
    headers: {
      "X-Encoding": encoding ? "true" : "false",
    },
  });

  if (res.status === 202) {
    throw noDownloadPermission();
  }

  let data: Resource;
  try {
    if (res.headers.get("Content-Type") == "application/octet-stream") {
      data = await makeRawResource(res, url);
    } else {
      data = (await res.json()) as Resource;
    }
  } catch (e) {
    // Check if the error is an intentional cancellation
    if (e instanceof Error && e.name === "AbortError") {
      throw new StatusError("000 No connection", 0, true);
    }
    throw e;
  }
  data.url = `/files${url}`;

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

/**
 * Downloads one file, given its `/files/...` URL from a listing.
 *
 * The Vue UI calls window.open on the raw URL, so a refusal (202 without
 * download permission) or an error opens a blank or plain-text page. Here a
 * one-byte ranged request checks the response first and its body is dropped.
 * Only then does a link click start the real download, which authenticates
 * with the auth cookie like the Vue one.
 */
export async function download(url: string, name: string) {
  const path = removePrefix(url);
  let res: Response;
  try {
    res = await fetchURL(`/api/raw${path}`, {
      headers: { Range: "bytes=0-0" },
    });
  } catch (e) {
    // An empty file cannot satisfy any range, but it exists and downloads.
    if (!(e instanceof StatusError && e.status === 416)) throw e;
    res = new Response(null, { status: 416 });
  }
  void res.body?.cancel();
  if (res.status === 202) {
    throw noDownloadPermission();
  }

  const link = document.createElement("a");
  link.href = `${baseURL}/api/raw${path}`;
  // Keeps the page if the second response is not an attachment after all.
  // The Content-Disposition filename takes precedence over this one.
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** The archive formats the raw handler builds, see http/raw.go. */
export type ArchiveFormat =
  | "zip"
  | "tar"
  | "targz"
  | "tarbz2"
  | "tarxz"
  | "tarlz4"
  | "tarsz"
  | "tarbr"
  | "tarzst";

/**
 * Downloads `urls` (`/files/...` URLs from a listing) as one archive. A single
 * folder is archived on its own path; several items go in the files
 * parameter, which the server splits on "," and unescapes one by one.
 *
 * There is no check first as for one file: a request would make the server
 * build the archive. The callers offer it only with the download permission.
 */
export function downloadArchive(format: ArchiveFormat, ...urls: string[]) {
  let url = `${baseURL}/api/raw`;

  if (urls.length === 1) {
    url += removePrefix(urls[0]) + "?";
  } else {
    const arg = urls.map((file) => removePrefix(file)).join(",");
    url += `/?files=${encodeURIComponent(arg)}&`;
  }

  url += `algo=${format}`;

  const link = document.createElement("a");
  link.href = url;
  link.download = "";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** The raw URL of `file`, served inline with `inline` or as an attachment. */
export function getDownloadURL(file: ResourceBase, inline: boolean) {
  const params = {
    ...(inline && { inline: "true" }),
  };

  return createURL("api/raw" + file.path, params);
}

/** The URL that serves `file` inline with its own type, for HTML files. */
export function getViewURL(file: ResourceBase) {
  return createURL("api/view" + file.path, {});
}

/** A resized image of `file`; the key changes when the file does. */
export function getPreviewURL(
  file: Pick<ResourceBase, "path" | "modified">,
  size: "thumb" | "big"
) {
  const params = {
    inline: "true",
    key: String(Date.parse(file.modified)),
  };

  return createURL("api/preview/" + size + file.path, params);
}

/** The URLs of the subtitle files the server found next to a video. */
export function getSubtitlesURL(file: { subtitles?: string[] }) {
  const params = {
    inline: "true",
  };

  return (file.subtitles ?? []).map((d) =>
    createURL("api/subtitle" + d, params)
  );
}

/** Asks the server for the `algo` checksum of the file at `url`. */
export async function checksum(url: string, algo: ChecksumAlg) {
  const data = await resourceAction(`${url}?checksum=${algo}`, "GET");
  return ((await data.json()) as { checksums: Record<string, string> })
    .checksums[algo];
}

/** The stat-level properties of one item, for the properties dialog. */
export function properties(url: string, signal?: AbortSignal) {
  return fetchJSON<ResourceProperties>(`/api/properties${removePrefix(url)}`, {
    signal,
  });
}

/** What the content of the file at `url` says about it, for the dialog. */
export function details(url: string, signal?: AbortSignal) {
  return fetchJSON<ResourceDetails>(`/api/details${removePrefix(url)}`, {
    signal,
  });
}

async function resourceAction(url: string, method: ApiMethod) {
  url = removePrefix(url);
  return fetchURL(`/api/resources${url}`, { method });
}

export async function remove(url: string) {
  return resourceAction(url, "DELETE");
}

/**
 * Replaces the content of the existing file at the `/files/...` URL `url`
 * with `content`, encoded as UTF-8.
 */
export async function put(url: string, content: string) {
  return fetchURL(`/api/resources${removePrefix(url)}`, {
    method: "PUT",
    body: content,
  });
}

/** One item to copy or move: both URLs are encoded `/files/...` URLs. */
export interface MoveCopyItem {
  from: string;
  to: string;
  /** Overrides the overwrite and rename arguments for this item. */
  overwrite?: boolean;
  rename?: boolean;
}

function moveCopy(
  items: MoveCopyItem[],
  copy = false,
  overwrite = false,
  rename = false
) {
  const promises = [];

  for (const item of items) {
    const from = item.from;
    const to = encodeURIComponent(removePrefix(item.to ?? ""));
    const finalOverwrite =
      item.overwrite == undefined ? overwrite : item.overwrite;
    const finalRename = item.rename == undefined ? rename : item.rename;
    const url = `${from}?action=${
      copy ? "copy" : "rename"
    }&destination=${to}&override=${finalOverwrite}&rename=${finalRename}`;
    promises.push(resourceAction(url, "PATCH"));
  }
  return Promise.all(promises);
}

export function move(items: MoveCopyItem[], overwrite = false, rename = false) {
  return moveCopy(items, false, overwrite, rename);
}

export function copy(items: MoveCopyItem[], overwrite = false, rename = false) {
  return moveCopy(items, true, overwrite, rename);
}

export async function fetchAll(url: string): Promise<RecursiveEntry[]> {
  url = removePrefix(url);
  const res = await fetchURL(`/api/resources/recursive${url}`, {});
  return (await res.json()) as RecursiveEntry[];
}

type OnUpload = (event: { loaded: number }) => void;

const isHttp = () => ["http:", "https:"].includes(window.location.protocol);

/**
 * Creates a folder (a URL ending in "/") or uploads a file, with TUS when the
 * browser supports it. An aborted `signal` rejects with UPLOAD_ABORTED.
 */
export async function post(
  url: string,
  content: ApiContent = "",
  overwrite = false,
  onupload?: OnUpload,
  signal?: AbortSignal
) {
  // Use the pre-existing API if:
  const useResourcesApi =
    // a folder is being created
    url.endsWith("/") ||
    // We're not using http(s)
    (content instanceof Blob && !isHttp()) ||
    // Tus is disabled / not applicable
    !(await canUseTus(content));
  return useResourcesApi
    ? postResources(url, content, overwrite, onupload, signal)
    : postTus(url, content, overwrite, onupload, signal);
}

async function postResources(
  url: string,
  content: ApiContent = "",
  overwrite = false,
  onupload?: OnUpload,
  signal?: AbortSignal
) {
  url = removePrefix(url);

  let bufferContent: ArrayBuffer | undefined;
  if (content instanceof Blob && !isHttp()) {
    bufferContent = await new Response(content).arrayBuffer();
  }
  if (signal?.aborted) {
    throw new Error(UPLOAD_ABORTED);
  }

  return new Promise<string>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(
      "POST",
      `${baseURL}/api/resources${url}?override=${overwrite}`,
      true
    );
    request.setRequestHeader("X-Auth", useAuthStore.getState().jwt);

    if (onupload !== undefined) {
      request.upload.onprogress = onupload;
    }

    const onAbort = () => request.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const settle = () => signal?.removeEventListener("abort", onAbort);

    request.onload = () => {
      settle();
      if (request.status === 200) {
        resolve(request.responseText);
      } else {
        // The Vue copy rejects a 409 with the bare status, which tells the
        // user nothing. The server's body says "409 Conflict".
        reject(
          new StatusError(
            request.responseText.trim() || String(request.status),
            request.status
          )
        );
      }
    };

    request.onerror = () => {
      settle();
      reject(new Error("001 Connection aborted"));
    };

    request.onabort = () => {
      settle();
      reject(new Error(UPLOAD_ABORTED));
    };

    request.send(bufferContent ?? (content === "" ? null : (content as Blob)));
  });
}

/**
 * Walks the folder at `url` on the server and calls `onProgress` with its
 * totals about four times a second. Resolves with the last totals, which
 * have `done` set unless the stream was cut off.
 */
export async function dirSize(
  url: string,
  signal: AbortSignal,
  onProgress: (totals: DirSize) => void
): Promise<DirSize | undefined> {
  const res = await fetchURL(`/api/dirsize${removePrefix(url)}`, { signal });
  let last: DirSize | undefined;
  await readLines(res, signal, (line) => {
    last = JSON.parse(line) as DirSize;
    onProgress(last);
  });
  return last;
}

/** The size and use of the volume the folder at `url` is on. */
export function usage(url: string, signal?: AbortSignal) {
  return fetchJSON<DiskUsage>(`/api/usage${removePrefix(url)}`, { signal });
}
