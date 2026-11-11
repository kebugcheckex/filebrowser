import { createTheme, type Theme } from "@mui/material/styles";

// The primary color of the Vue UI (--blue in frontend/src/css/_variables.css).
export const defaultPrimary = "#2196f3";

export type ThemeMode = "system" | "light" | "dark";

/** Maps the Branding.Theme setting ("", "light" or "dark") to an MUI mode. */
export function themeMode(theme: UserTheme | undefined): ThemeMode {
  return theme === "light" || theme === "dark" ? theme : "system";
}

function themeWithPrimary(primary: string): Theme {
  return createTheme({
    cssVariables: { colorSchemeSelector: "class" },
    colorSchemes: {
      light: { palette: { primary: { main: primary } } },
      dark: { palette: { primary: { main: primary } } },
    },
  });
}

/**
 * Builds the MUI theme from the Branding.Color setting. The setting is free
 * text, and MUI throws on colors it cannot parse (such as named colors), so an
 * unusable value falls back to the default instead of breaking the UI.
 */
export function buildTheme(color: string | undefined): Theme {
  if (color) {
    try {
      return themeWithPrimary(color);
    } catch {
      console.warn(`unsupported branding color ${JSON.stringify(color)}`);
    }
  }
  return themeWithPrimary(defaultPrimary);
}
