import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import { useTranslation } from "react-i18next";
import type { ArchiveFormat } from "@/api/files";

const formats: [ArchiveFormat, string][] = [
  ["zip", "zip"],
  ["tar", "tar"],
  ["targz", "tar.gz"],
  ["tarbz2", "tar.bz2"],
  ["tarxz", "tar.xz"],
  ["tarlz4", "tar.lz4"],
  ["tarsz", "tar.sz"],
  ["tarbr", "tar.br"],
  ["tarzst", "tar.zst"],
];

/** Asks which archive format to download in, like Download.vue. */
export default function DownloadDialog({
  onPick,
  onCancel,
}: {
  onPick: (format: ArchiveFormat) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open onClose={onCancel} fullWidth maxWidth="xs">
      <DialogTitle>{t("prompts.download")}</DialogTitle>
      <DialogContent>
        <DialogContentText>{t("prompts.downloadMessage")}</DialogContentText>
        <List
          dense
          sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)" }}
        >
          {formats.map(([format, label], index) => (
            <ListItemButton
              key={format}
              autoFocus={index === 0}
              onClick={() => onPick(format)}
              sx={{ justifyContent: "center" }}
            >
              <ListItemText
                primary={label}
                slotProps={{ primary: { sx: { textAlign: "center" } } }}
              />
            </ListItemButton>
          ))}
        </List>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>{t("buttons.cancel")}</Button>
      </DialogActions>
    </Dialog>
  );
}
