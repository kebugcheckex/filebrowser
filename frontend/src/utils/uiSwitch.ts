// Prefix the React UI is served under. Must match ReactUIPrefix in
// http/static.go.
export const reactUIPrefix = "/v2";

// localStorage key holding the UI the user last switched to: "v1" for this
// classic UI, "v2" for the React UI. Both UIs share the origin and read the
// same key; must match UI_PREFERENCE_KEY in frontend-react/src/utils/uiSwitch.ts.
export const uiPreferenceKey = "filebrowser:ui";

export type UIVersion = "v1" | "v2";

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

/** The UI the user last switched to, or null if they never switched. */
export function loadUIPreference(): UIVersion | null {
  try {
    const value = localStorage.getItem(uiPreferenceKey);
    return value === "v1" || value === "v2" ? value : null;
  } catch {
    return null;
  }
}

export function saveUIPreference(version: UIVersion) {
  try {
    localStorage.setItem(uiPreferenceKey, version);
  } catch {
    // Storage is blocked; the switch still happens, it is just not remembered.
  }
}
