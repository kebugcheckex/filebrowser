import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import "@/i18n";
import { routerBasename } from "@/config";
import { createAppRouter } from "@/router";
import { buildTheme, themeMode } from "@/theme";
import { color, theme, uiBaseURL } from "@/utils/constants";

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
