import { useRef, useState, type FormEvent, type ReactNode } from "react";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import TextField from "@mui/material/TextField";

/**
 * A dialog that asks for a name, as Rename.vue and NewDir.vue do.
 * `selectTo` selects that many characters of the initial value when the
 * field gets focus, so typing replaces the name but keeps the extension.
 */
export default function NameDialog({
  title,
  message,
  label,
  submitLabel,
  cancelLabel,
  initial = "",
  selectTo,
  error,
  canSubmit = (value) => value !== "",
  onConfirm,
  onCancel,
}: {
  title: string;
  message: ReactNode;
  label: string;
  submitLabel: string;
  cancelLabel: string;
  initial?: string;
  selectTo?: number;
  /** Why the current value cannot be used, if it cannot. */
  error?: (value: string) => string | undefined;
  canSubmit?: (value: string) => boolean;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const selectedOnce = useRef(false);
  const problem = error?.(value);
  const disabled = problem !== undefined || !canSubmit(value);

  return (
    <Dialog
      open
      onClose={onCancel}
      fullWidth
      maxWidth="xs"
      slotProps={{
        paper: {
          component: "form",
          onSubmit: (event: FormEvent) => {
            event.preventDefault();
            if (!disabled) onConfirm(value);
          },
        },
      }}
    >
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ mb: 2, overflowWrap: "anywhere" }}>
          {message}
        </DialogContentText>
        <TextField
          autoFocus
          fullWidth
          size="small"
          label={label}
          value={value}
          error={problem !== undefined}
          helperText={problem}
          onChange={(event) => setValue(event.target.value)}
          onFocus={(event) => {
            if (selectedOnce.current) return;
            selectedOnce.current = true;
            event.target.setSelectionRange(0, selectTo ?? value.length);
          }}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>{cancelLabel}</Button>
        <Button type="submit" variant="contained" disabled={disabled}>
          {submitLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
