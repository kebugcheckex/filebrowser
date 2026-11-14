import { describe, expect, it } from "vitest";
import {
  UI_PREFERENCE_KEY,
  classicUIURL,
  loadUIPreference,
  saveUIPreference,
} from "../utils/uiSwitch";

const at = (pathname: string, search = "", hash = "") => ({
  pathname,
  search,
  hash,
});

describe("classicUIURL", () => {
  it.each([
    ["", "/v2", at("/v2/files/a%20b/"), "/files/a%20b/"],
    ["", "/v2", at("/v2"), "/"],
    ["", "/v2", at("/v2/"), "/"],
    [
      "",
      "/v2",
      at("/v2/login", "?redirect=%2Ffiles%2F"),
      "/login?redirect=%2Ffiles%2F",
    ],
    [
      "/fb",
      "/fb/v2",
      at("/fb/v2/files/x%23y", "", "#top"),
      "/fb/files/x%23y#top",
    ],
    ["/fb/", "/fb/v2/", at("/fb/v2/share/abc"), "/fb/share/abc"],
  ])("base %j ui %j maps %j", (base, uiBase, location, expected) => {
    expect(classicUIURL(base, uiBase, location)).toBe(expected);
  });
});

describe("UI preference", () => {
  it("is null until the user switches", () => {
    expect(loadUIPreference()).toBeNull();
  });

  it("remembers the last switch", () => {
    saveUIPreference("v1");
    expect(localStorage.getItem(UI_PREFERENCE_KEY)).toBe("v1");
    expect(loadUIPreference()).toBe("v1");
    saveUIPreference("v2");
    expect(loadUIPreference()).toBe("v2");
  });

  it("ignores unknown values", () => {
    localStorage.setItem(UI_PREFERENCE_KEY, "v3");
    expect(loadUIPreference()).toBeNull();
  });
});
