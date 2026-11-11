import Alert from "@mui/material/Alert";
import Snackbar from "@mui/material/Snackbar";
import { useNotificationStore } from "@/stores/notifications";

/** Shows the message from the notification store as a toast. */
export default function Notifications() {
  const current = useNotificationStore((state) => state.current);
  const dismiss = useNotificationStore((state) => state.dismiss);

  return (
    <Snackbar
      key={current?.id}
      open={current !== null}
      autoHideDuration={current?.severity === "error" ? null : 5000}
      anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      onClose={(_event, reason) => {
        if (reason !== "clickaway") dismiss();
      }}
    >
      {current !== null ? (
        <Alert
          severity={current.severity}
          variant="filled"
          onClose={dismiss}
          sx={{ width: "100%" }}
        >
          {current.message}
        </Alert>
      ) : undefined}
    </Snackbar>
  );
}
