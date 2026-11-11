import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import CreateNewFolderIcon from "@mui/icons-material/CreateNewFolder";
import { useTranslation } from "react-i18next";
import { files as api } from "@/api";
import FolderPicker from "@/components/files/FolderPicker";
import NewFolderDialog from "@/components/files/NewFolderDialog";
import { useAuthStore } from "@/stores/auth";
import { showError } from "@/stores/notifications";

/**
 * Picks the folder to copy or move `items` into, like Copy.vue and Move.vue.
 * `current` is the encoded URL of the folder they are in. The destination is
 * the selected folder, or the one being shown when none is selected. Moving
 * into the folder they are in already is not offered.
 */
export default function CopyMoveDialog({
  action,
  items,
  current,
  onConfirm,
  onCancel,
}: {
  action: "copy" | "move";
  items: ResourceItem[];
  current: string;
  onConfirm: (dest: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const canCreate = useAuthStore((state) => state.user?.perm.create === true);
  const [browsing, setBrowsing] = useState(current);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [refresh, setRefresh] = useState(0);
  // A folder cannot go into itself.
  const [exclude] = useState(() =>
    items.filter((item) => item.isDir).map((item) => item.url)
  );
  const dest = selected ?? browsing;
  const disabled = action === "move" && dest === current;

  const navigate = (url: string) => {
    setBrowsing(url);
    setSelected(null);
  };

  const createFolder = (name: string) => {
    setCreating(false);
    const url = browsing + encodeURIComponent(name) + "/";
    api.post(url).then(() => {
      setRefresh((value) => value + 1);
      setSelected(url);
    }, showError);
  };

  return (
    <Dialog open onClose={onCancel} fullWidth maxWidth="sm">
      <DialogTitle>
        {action === "copy" ? t("prompts.copy") : t("prompts.move")}
      </DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ mb: 2 }}>
          {action === "copy"
            ? t("prompts.copyMessage")
            : t("prompts.moveMessage")}
        </DialogContentText>
        <FolderPicker
          current={browsing}
          selected={selected}
          exclude={exclude}
          refresh={refresh}
          onNavigate={navigate}
          onSelect={setSelected}
        />
      </DialogContent>
      <DialogActions>
        {canCreate && (
          <Button
            startIcon={<CreateNewFolderIcon />}
            onClick={() => setCreating(true)}
          >
            {t("sidebar.newFolder")}
          </Button>
        )}
        <Box sx={{ flex: 1 }} />
        <Button onClick={onCancel}>{t("buttons.cancel")}</Button>
        <Button
          variant="contained"
          disabled={disabled}
          onClick={() => onConfirm(dest)}
        >
          {action === "copy" ? t("buttons.copy") : t("buttons.move")}
        </Button>
      </DialogActions>
      {creating && (
        <NewFolderDialog
          onConfirm={createFolder}
          onCancel={() => setCreating(false)}
        />
      )}
    </Dialog>
  );
}
