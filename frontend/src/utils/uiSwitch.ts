// Prefix the React UI is served under. Must match ReactUIPrefix in
// http/static.go.
export const reactUIPrefix = "/v2";

type PageLocation = Pick<Location, "pathname" | "search" | "hash">;

/**
 * Returns the URL of the same page in the React UI. Both UIs use the same
 * route paths (/files/..., /settings/..., /share/..., /login), so only the
 * prefix changes. The path is kept encoded as the browser has it.
 */
export function reactUIURL(baseURL: string, location: PageLocation): string {
  const base = baseURL.replace(/\/+$/, "");
  let path = location.pathname;
  if (base !== "" && (path === base || path.startsWith(base + "/"))) {
    path = path.slice(base.length);
  }
  if (!path.startsWith("/")) {
    path = "/" + path;
  }
  return `${base}${reactUIPrefix}${path}${location.search}${location.hash}`;
}
