// Copied from frontend/src/api/files.ts. fetch is the same apart from the 202
// check, and download is reworked for one file (see below). The rest of that
// module comes over with the features that use it. Keep the copies in step.
import { baseURL } from "@/utils/constants";
import { isEncodableResponse, makeRawResource } from "@/utils/encodings";
import { fetchURL, removePrefix, StatusError } from "./utils";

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
