import { describe, expect, it } from "vitest";
import { reactUIURL } from "@/utils/uiSwitch";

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
