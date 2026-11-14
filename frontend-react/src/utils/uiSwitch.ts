type PageLocation = Pick<Location, "pathname" | "search" | "hash">;

/**
 * Returns the URL of the same page in the classic Vue UI, which is served at
 * baseURL while this UI is served at uiBaseURL (baseURL plus /v2). Both UIs
 * use the same route paths, so only the prefix changes. The path is kept
 * encoded as the browser has it.
 */
export function classicUIURL(
  baseURL: string,
  uiBaseURL: string,
  location: PageLocation
): string {
  const base = baseURL.replace(/\/+$/, "");
  const uiBase = uiBaseURL.replace(/\/+$/, "");
  let path = location.pathname;
  if (uiBase !== "" && (path === uiBase || path.startsWith(uiBase + "/"))) {
    path = path.slice(uiBase.length);
  }
  if (!path.startsWith("/")) {
    path = "/" + path;
  }
  return `${base}${path}${location.search}${location.hash}`;
}
