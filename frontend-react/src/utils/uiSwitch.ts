// localStorage key holding the UI the user last switched to: "v1" for the
// classic Vue UI, "v2" for this UI. Both UIs share the origin and read the
// same key; must match uiPreferenceKey in frontend/src/utils/uiSwitch.ts.
export const UI_PREFERENCE_KEY = "filebrowser:ui";

export type UIVersion = "v1" | "v2";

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

/** The UI the user last switched to, or null if they never switched. */
export function loadUIPreference(): UIVersion | null {
  try {
    const value = localStorage.getItem(UI_PREFERENCE_KEY);
    return value === "v1" || value === "v2" ? value : null;
  } catch {
    return null;
  }
}

export function saveUIPreference(version: UIVersion) {
  try {
    localStorage.setItem(UI_PREFERENCE_KEY, version);
  } catch {
    // Storage is blocked; the switch still happens, it is just not remembered.
  }
}
