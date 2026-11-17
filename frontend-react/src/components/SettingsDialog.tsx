import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormHelperText from "@mui/material/FormHelperText";
import Switch from "@mui/material/Switch";
import { useTranslation } from "react-i18next";
import { usePreferencesStore } from "@/stores/preferences";

/** The settings of this UI, which apply at once and stay in the browser. */
export default function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const showCheckboxes = usePreferencesStore((state) => state.showCheckboxes);
  const update = usePreferencesStore((state) => state.update);

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t("sidebar.settings")}</DialogTitle>
      <DialogContent>
        <FormControlLabel
          control={
            <Switch
              checked={showCheckboxes}
              onChange={(event) =>
                update({ showCheckboxes: event.target.checked })
              }
              slotProps={{
                input: { "aria-describedby": "show-checkboxes-help" },
              }}
            />
          }
          label={t("settings.showCheckboxes")}
        />
        <FormHelperText id="show-checkboxes-help">
          {t("settings.showCheckboxesHelp")}
        </FormHelperText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("buttons.close")}</Button>
      </DialogActions>
    </Dialog>
  );
}
