import { create } from "zustand";

/**
 * Settings of this UI that live in the browser rather than on the server,
 * changed in the settings dialog of the header bar.
 */
export interface Preferences {
  /**
   * Whether each listing item shows a checkbox. With checkboxes, a click
   * opens an item and the checkbox selects it; without them, a click selects
   * and a double click opens.
   */
  showCheckboxes: boolean;
}

// localStorage key holding the preferences as JSON. Only this UI reads it.
export const PREFERENCES_KEY = "filebrowser:v2:preferences";

export const defaultPreferences: Preferences = { showCheckboxes: false };

/** The stored preferences, with the defaults for anything missing or bad. */
export function loadPreferences(): Preferences {
  try {
    const raw = localStorage.getItem(PREFERENCES_KEY);
    const stored: unknown = raw === null ? null : JSON.parse(raw);
    if (typeof stored !== "object" || stored === null) {
      return defaultPreferences;
    }
    const { showCheckboxes } = stored as Partial<
      Record<keyof Preferences, unknown>
    >;
    return {
      showCheckboxes:
        typeof showCheckboxes === "boolean"
          ? showCheckboxes
          : defaultPreferences.showCheckboxes,
    };
  } catch {
    return defaultPreferences;
  }
}

interface PreferencesState extends Preferences {
  update: (changes: Partial<Preferences>) => void;
}

export const usePreferencesStore = create<PreferencesState>()((set, get) => ({
  ...loadPreferences(),
  update: (changes) => {
    set(changes);
    const { showCheckboxes } = get();
    try {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ showCheckboxes }));
    } catch {
      // Storage is blocked; the change lasts until the page is reloaded.
    }
  },
}));
