import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import { useTranslation } from "react-i18next";

/** Asks before deleting `count` items, like Delete.vue. */
export default function DeleteDialog({
  count,
  onConfirm,
  onCancel,
}: {
  count: number;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open onClose={onCancel} fullWidth maxWidth="xs">
      <DialogTitle>{t("prompts.deleteTitle")}</DialogTitle>
      <DialogContent>
        <DialogContentText>
          {count === 1
            ? t("prompts.deleteMessageSingle")
            : t("prompts.deleteMessageMultiple", { count })}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>{t("buttons.cancel")}</Button>
        <Button variant="contained" color="error" onClick={onConfirm} autoFocus>
          {t("buttons.delete")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
