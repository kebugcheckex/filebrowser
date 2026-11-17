import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import LoginIcon from "@mui/icons-material/Login";
import LogoutIcon from "@mui/icons-material/Logout";
import SettingsIcon from "@mui/icons-material/Settings";
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link as RouterLink, useLocation } from "react-router";
import SettingsDialog from "@/components/SettingsDialog";
import { useAuthStore } from "@/stores/auth";
import { logout } from "@/utils/auth";
import {
  baseURL,
  hideLoginButton,
  loginPage,
  logoURL,
  logoutPage,
  name,
  noAuth,
  uiBaseURL,
} from "@/utils/constants";
import { classicUIURL, saveUIPreference } from "@/utils/uiSwitch";

// Same rule as canLogout in frontend/src/components/Sidebar.vue.
const canLogout = !noAuth && (loginPage || logoutPage !== "/login");

export default function HeaderBar() {
  const { t } = useTranslation();
  const user = useAuthStore((state) => state.user);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Subscribes to navigation so the link below follows the current page. The
  // URL is read from window.location to keep the path encoded as the browser
  // has it.
  useLocation();

  return (
    <AppBar position="sticky">
      <Toolbar sx={{ gap: 1.5 }}>
        <Box
          component="img"
          src={logoURL}
          alt=""
          sx={{ height: 32, width: 32 }}
        />
        <Typography variant="h6" component="h1" noWrap sx={{ flex: 1 }}>
          {name}
        </Typography>
        <Tooltip title={t("sidebar.settings")}>
          <IconButton
            color="inherit"
            aria-label={t("sidebar.settings")}
            onClick={() => setSettingsOpen(true)}
          >
            <SettingsIcon />
          </IconButton>
        </Tooltip>
        <Tooltip title={t("sidebar.classicUI")}>
          <IconButton
            color="inherit"
            aria-label={t("sidebar.classicUI")}
            href={classicUIURL(baseURL, uiBaseURL, window.location)}
            onClick={() => saveUIPreference("v1")}
          >
            <SwapHorizIcon />
          </IconButton>
        </Tooltip>
        {user !== null && canLogout && (
          <Tooltip title={t("sidebar.logout")}>
            <IconButton
              color="inherit"
              aria-label={t("sidebar.logout")}
              onClick={() => logout()}
            >
              <LogoutIcon />
            </IconButton>
          </Tooltip>
        )}
        {user === null && !hideLoginButton && (
          <Tooltip title={t("sidebar.login")}>
            <IconButton
              color="inherit"
              aria-label={t("sidebar.login")}
              component={RouterLink}
              to="/login"
            >
              <LoginIcon />
            </IconButton>
          </Tooltip>
        )}
      </Toolbar>
      {settingsOpen && (
        <SettingsDialog onClose={() => setSettingsOpen(false)} />
      )}
    </AppBar>
  );
}
