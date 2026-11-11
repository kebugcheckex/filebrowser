import { describe, expect, it, vi } from "vitest";
import { buildTheme, defaultPrimary, themeMode } from "@/theme";

type Schemes = Record<
  "light" | "dark",
  { palette: { primary: { main: string } } }
>;

const primary = (color: string) => {
  // createTheme with colorSchemes returns a CssVarsTheme, typed as Theme.
  const { colorSchemes } = buildTheme(color) as unknown as {
    colorSchemes: Schemes;
  };
  return [
    colorSchemes.light.palette.primary.main,
    colorSchemes.dark.palette.primary.main,
  ];
};

describe("themeMode", () => {
  it.each([
    ["", "system"],
    ["light", "light"],
    ["dark", "dark"],
  ] as const)("maps %j to %s", (setting, want) => {
    expect(themeMode(setting)).toBe(want);
  });
});

describe("buildTheme", () => {
  it("uses the branding color in both color schemes", () => {
    expect(primary("#ff5722")).toEqual(["#ff5722", "#ff5722"]);
    expect(primary("rgb(10, 20, 30)")).toEqual([
      "rgb(10, 20, 30)",
      "rgb(10, 20, 30)",
    ]);
  });

  it("uses the Vue UI blue without a branding color", () => {
    expect(primary("")).toEqual([defaultPrimary, defaultPrimary]);
  });

  it("falls back to the default for a color MUI cannot parse", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(primary("tomato")).toEqual([defaultPrimary, defaultPrimary]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
