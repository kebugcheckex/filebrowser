import { useEffect, useState, type MouseEvent } from "react";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Typography from "@mui/material/Typography";
import FolderIcon from "@mui/icons-material/Folder";
import SubdirectoryArrowLeftIcon from "@mui/icons-material/SubdirectoryArrowLeft";
import { useTranslation } from "react-i18next";
import { files as api } from "@/api";
import { useAuthStore } from "@/stores/auth";
import { showError } from "@/stores/notifications";
import { removeLastDir } from "@/utils/url";

interface Folder {
  name: string;
  url: string;
}

const decode = (url: string) => {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
};

/**
 * Lists the folders of `current` to pick a destination from, like
 * FileList.vue: a click selects a folder (or opens it with singleClick), a
 * double click opens it, and ".." goes up. `exclude` hides folders that
 * cannot be the destination, such as the ones being moved.
 *
 * `refresh` reloads the list when it changes, after a folder is created.
 */
export default function FolderPicker({
  current,
  selected,
  exclude,
  refresh = 0,
  onNavigate,
  onSelect,
}: {
  current: string;
  selected: string | null;
  exclude: string[];
  refresh?: number;
  onNavigate: (url: string) => void;
  onSelect: (url: string | null) => void;
}) {
  const { t } = useTranslation();
  const singleClick = useAuthStore((state) => state.user?.singleClick);
  const [loaded, setLoaded] = useState<{
    url: string;
    folders: Folder[];
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api.fetch(current, controller.signal).then(
      (req) =>
        setLoaded({
          url: current,
          folders: req.items
            .filter((item) => item.isDir && !exclude.includes(item.url))
            .map((item) => ({ name: item.name, url: item.url })),
        }),
      (error: unknown) => {
        showError(error);
        setLoaded({ url: current, folders: [] });
      }
    );
    return () => controller.abort();
    // exclude is fixed while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, refresh]);

  const folders = loaded?.url === current ? loaded.folders : null;
  const parent = current === "/files/" ? null : removeLastDir(current) + "/";

  const onClick = (event: MouseEvent, url: string) => {
    if (event.detail > 1 || singleClick) {
      onNavigate(url);
    } else {
      onSelect(selected === url ? null : url);
    }
  };

  return (
    <Box>
      <List
        dense
        aria-label={t("prompts.currentlyNavigating")}
        sx={{
          height: 280,
          overflowY: "auto",
          border: 1,
          borderColor: "divider",
          borderRadius: 1,
        }}
      >
        {parent !== null && (
          <ListItemButton onClick={() => onNavigate(parent)}>
            <ListItemIcon>
              <SubdirectoryArrowLeftIcon />
            </ListItemIcon>
            <ListItemText primary=".." />
          </ListItemButton>
        )}
        {folders === null ? (
          <Box sx={{ display: "flex", justifyContent: "center", p: 2 }}>
            <CircularProgress size={24} />
          </Box>
        ) : (
          folders.map((folder) => (
            <ListItemButton
              key={folder.url}
              selected={selected === folder.url}
              aria-selected={selected === folder.url}
              onClick={(event) => onClick(event, folder.url)}
            >
              <ListItemIcon>
                <FolderIcon color="primary" />
              </ListItemIcon>
              <ListItemText
                primary={folder.name}
                slotProps={{ primary: { noWrap: true } }}
              />
            </ListItemButton>
          ))
        )}
      </List>
      <Typography
        variant="body2"
        color="text.secondary"
        sx={{ mt: 1, overflowWrap: "anywhere" }}
      >
        {t("prompts.currentlyNavigating")} <code>{decode(current)}</code>
      </Typography>
    </Box>
  );
}
