import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import "@/i18n";
import { routerBasename } from "@/config";
import { createAppRouter } from "@/router";
import { buildTheme, themeMode } from "@/theme";
import { baseURL, color, theme, uiBaseURL } from "@/utils/constants";
import { classicUIURL, loadUIPreference } from "@/utils/uiSwitch";

// The user last switched to the classic UI: open the same page there instead.
// Checked before the router is created, as it starts navigating right away.
if (loadUIPreference() === "v1") {
  window.location.replace(classicUIURL(baseURL, uiBaseURL, window.location));
} else {
  const router = createAppRouter(routerBasename(uiBaseURL));

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ThemeProvider
        theme={buildTheme(color)}
        defaultMode={themeMode(theme)}
        noSsr
      >
        <CssBaseline />
        <RouterProvider router={router} />
      </ThemeProvider>
    </StrictMode>
  );
}
