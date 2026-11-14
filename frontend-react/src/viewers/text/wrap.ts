const WRAP_KEY = "filebrowser:textWrap";

/** Whether lines wrap, as last chosen. They do by default, as in Editor.vue. */
export function loadWrap(): boolean {
  try {
    return localStorage.getItem(WRAP_KEY) !== "false";
  } catch {
    return true;
  }
}

export function saveWrap(wrap: boolean) {
  try {
    localStorage.setItem(WRAP_KEY, String(wrap));
  } catch {
    // Storage is blocked; the choice lasts for this file only.
  }
}
