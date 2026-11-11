// Copied from frontend/src/api/share.ts. remove takes the hash as it is; the
// rest is the same. Keep the copies in step.
import { createURL, fetchJSON, fetchURL, removePrefix } from "./utils";

/** The shares of the user, or of every user for an admin. */
export async function list() {
  return fetchJSON<Share[]>("/api/shares");
}

/** The shares of one `/files/...` URL. */
export async function get(url: string) {
  url = removePrefix(url);
  return fetchJSON<Share[]>(`/api/share${url}`);
}

export async function remove(hash: string) {
  await fetchURL(`/api/share/${hash}`, {
    method: "DELETE",
  });
}

/** The units the server reads a share duration in, see http/share.go. */
export type ShareUnit = "seconds" | "minutes" | "hours" | "days";

/**
 * Shares a `/files/...` URL. Without `expires` the share is permanent; the
 * server reads `expires` as a decimal string.
 */
export async function create(
  url: string,
  password = "",
  expires = "",
  unit: ShareUnit = "hours"
) {
  url = removePrefix(url);
  url = `/api/share${url}`;
  if (expires !== "") {
    url += `?expires=${expires}&unit=${unit}`;
  }
  let body = "{}";
  if (password != "" || expires !== "" || unit !== "hours") {
    body = JSON.stringify({
      password: password,
      expires: expires.toString(), // backend expects string not number
      unit: unit,
    });
  }
  return fetchJSON<Share>(url, {
    method: "POST",
    body: body,
  });
}

/**
 * The link handed to other people. It is the canonical /share/<hash> path,
 * not the one under this UI's prefix, so it opens in whichever UI serves the
 * root path.
 */
export function getShareURL(share: Pick<Share, "hash">) {
  return createURL("share/" + share.hash, {});
}
