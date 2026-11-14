import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadUIPreference,
  reactUIURL,
  saveUIPreference,
  uiPreferenceKey,
} from "@/utils/uiSwitch";

const at = (pathname: string, search = "", hash = "") => ({
  pathname,
  search,
  hash,
});

describe("reactUIURL", () => {
  it.each([
    ["", at("/files/a%20b/"), "/v2/files/a%20b/"],
    ["", at("/"), "/v2/"],
    [
      "",
      at("/login", "?redirect=%2Ffiles%2F"),
      "/v2/login?redirect=%2Ffiles%2F",
    ],
    ["/fb", at("/fb/files/x%23y", "", "#top"), "/fb/v2/files/x%23y#top"],
    ["/fb", at("/fb"), "/fb/v2/"],
    ["/fb/", at("/fb/settings/shares"), "/fb/v2/settings/shares"],
  ])("base %j maps %j", (base, location, expected) => {
    expect(reactUIURL(base, location)).toBe(expected);
  });
});

describe("UI preference", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const stubStorage = () => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
    });
    return items;
  };

  it("is null until the user switches", () => {
    stubStorage();
    expect(loadUIPreference()).toBeNull();
  });

  it("remembers the last switch", () => {
    const items = stubStorage();
    saveUIPreference("v2");
    expect(items.get(uiPreferenceKey)).toBe("v2");
    expect(loadUIPreference()).toBe("v2");
    saveUIPreference("v1");
    expect(loadUIPreference()).toBe("v1");
  });

  it("ignores unknown values", () => {
    stubStorage().set(uiPreferenceKey, "v3");
    expect(loadUIPreference()).toBeNull();
  });

  it("survives blocked storage", () => {
    const blocked = () => {
      throw new Error("SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    expect(() => saveUIPreference("v2")).not.toThrow();
    expect(loadUIPreference()).toBeNull();
  });
});
