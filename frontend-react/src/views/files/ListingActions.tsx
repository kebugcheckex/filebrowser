import { useState, type ReactNode } from "react";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import { useTranslation } from "react-i18next";
import { ToolbarActions } from "@/components/files/FilesToolbar";

export interface Action {
  id: string;
  label: string;
  icon: ReactNode;
  run: () => void;
}

/** One button per action in the files toolbar. */
function ActionButton({ action }: { action: Action }) {
  return (
    <Tooltip title={action.label}>
      <IconButton aria-label={action.label} onClick={action.run}>
        {action.icon}
      </IconButton>
    </Tooltip>
  );
}

/** The actions as items of a menu, which closes before the action runs. */
export function ActionMenuItems({
  actions,
  onClose,
}: {
  actions: Action[];
  onClose: () => void;
}) {
  return actions.map((action) => (
    <MenuItem
      key={action.id}
      onClick={() => {
        onClose();
        action.run();
      }}
    >
      <ListItemIcon>{action.icon}</ListItemIcon>
      <ListItemText>{action.label}</ListItemText>
    </MenuItem>
  ));
}

/**
 * Puts the listing's actions in the files toolbar. On a phone only `pinned`
 * shows as it is, and the actions go in a "More" menu, like the header of
 * the Vue UI.
 */
export default function ListingActions({
  actions,
  pinned,
}: {
  actions: Action[];
  pinned?: ReactNode;
}) {
  const { t } = useTranslation();
  // useTheme from @mui/material falls back to the default theme without a
  // ThemeProvider, unlike the one useMediaQuery gets a callback from.
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down("sm"));
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);

  if (!phone) {
    return (
      <ToolbarActions>
        {actions.map((action) => (
          <ActionButton key={action.id} action={action} />
        ))}
        {pinned}
      </ToolbarActions>
    );
  }

  return (
    <ToolbarActions>
      {pinned}
      {actions.length > 0 && (
        <>
          <IconButton
            aria-label={t("buttons.more")}
            aria-haspopup="menu"
            onClick={(event) => setAnchor(event.currentTarget)}
          >
            <MoreVertIcon />
          </IconButton>
          <Menu
            anchorEl={anchor}
            open={anchor !== null}
            onClose={() => setAnchor(null)}
          >
            <ActionMenuItems
              actions={actions}
              onClose={() => setAnchor(null)}
            />
          </Menu>
        </>
      )}
    </ToolbarActions>
  );
}
