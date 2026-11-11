import { describe, expect, it } from "vitest";
import { routerBasename } from "../config";

describe("routerBasename", () => {
  it.each([
    [undefined, "/"],
    ["", "/"],
    ["/", "/"],
    ["/v2", "/v2"],
    ["/v2/", "/v2"],
    ["/filebrowser/v2", "/filebrowser/v2"],
  ])("maps %j to %j", (input, expected) => {
    expect(routerBasename(input)).toBe(expected);
  });
});
