import { describe, expect, it } from "vitest";
import {
  PREFERENCES_KEY,
  loadPreferences,
  usePreferencesStore,
} from "@/stores/preferences";
import { clickOpens } from "@/views/files/selection";

describe("preferences", () => {
  it("hides checkboxes by default", () => {
    expect(loadPreferences()).toEqual({ showCheckboxes: false });
  });

  it("ignores stored values it cannot use", () => {
    for (const raw of ["not json", "null", "[]", '{"showCheckboxes":"yes"}']) {
      localStorage.setItem(PREFERENCES_KEY, raw);
      expect(loadPreferences()).toEqual({ showCheckboxes: false });
    }
  });

  it("stores the changes", () => {
    usePreferencesStore.getState().update({ showCheckboxes: true });
    expect(usePreferencesStore.getState().showCheckboxes).toBe(true);
    expect(JSON.parse(localStorage.getItem(PREFERENCES_KEY)!)).toEqual({
      showCheckboxes: true,
    });
    expect(loadPreferences()).toEqual({ showCheckboxes: true });
  });
});

describe("clickOpens", () => {
  const click = (changes: Partial<MouseEvent> = {}) => ({
    detail: 1,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...changes,
  });
  const hidden = { checkboxes: false, singleClick: false };
  const shown = { checkboxes: true, singleClick: false };

  it("selects on a click and opens on a double click without checkboxes", () => {
    expect(clickOpens(click(), hidden)).toBe(false);
    expect(clickOpens(click({ detail: 2 }), hidden)).toBe(true);
  });

  it("opens on a click with checkboxes or single clicks", () => {
    expect(clickOpens(click(), shown)).toBe(true);
    expect(clickOpens(click(), { ...hidden, singleClick: true })).toBe(true);
  });

  it("selects on a Ctrl, Cmd or Shift click", () => {
    for (const key of ["ctrlKey", "metaKey", "shiftKey"] as const) {
      expect(clickOpens(click({ [key]: true }), shown)).toBe(false);
    }
  });
});
