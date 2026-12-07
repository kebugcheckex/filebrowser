import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import LoginIcon from "@mui/icons-material/Login";
import LogoutIcon from "@mui/icons-material/Logout";
import SettingsIcon from "@mui/icons-material/Settings";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link as RouterLink } from "react-router";
import SettingsDialog from "@/components/SettingsDialog";
import { useHeaderHeight } from "@/components/stickyOffsets";
import { useAuthStore } from "@/stores/auth";
import { logout } from "@/utils/auth";
import {
  hideLoginButton,
  loginPage,
  logoURL,
  logoutPage,
  name,
  noAuth,
} from "@/utils/constants";

// Same rule as canLogout in frontend/src/components/Sidebar.vue.
const canLogout = !noAuth && (loginPage || logoutPage !== "/login");

export default function HeaderBar() {
  const { t } = useTranslation();
  const user = useAuthStore((state) => state.user);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const headerRef = useHeaderHeight<HTMLElement>();

  return (
    <AppBar position="sticky" ref={headerRef}>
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
