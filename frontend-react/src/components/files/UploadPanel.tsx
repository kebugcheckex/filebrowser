import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Collapse from "@mui/material/Collapse";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CancelIcon from "@mui/icons-material/Cancel";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import KeyboardArrowUpIcon from "@mui/icons-material/KeyboardArrowUp";
import { useTranslation } from "react-i18next";
import { formatEta } from "@/components/files/format";
import { abortUploads, useUploadStore } from "@/stores/upload";
import { filesize } from "@/utils";

const percent = (sent: number, total: number) =>
  total > 0 ? Math.min(100, (sent / total) * 100) : 0;

/**
 * The progress of the uploads, like UploadFiles.vue: shown while any are
 * left, in the corner of every page, so the user can keep browsing.
 */
export default function UploadPanel() {
  const { t } = useTranslation();
  const pending = useUploadStore((state) => state.pending);
  const active = useUploadStore((state) => state.active);
  const sentBytes = useUploadStore((state) => state.sentBytes);
  const totalBytes = useUploadStore((state) => state.totalBytes);
  const speed = useUploadStore((state) => state.speed);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  if (pending === 0) return null;

  const done = percent(sentBytes, totalBytes);
  const eta = speed > 0 ? (totalBytes - sentBytes) / speed : Infinity;

  return (
    <Paper
      elevation={6}
      role="region"
      aria-label={t("prompts.upload")}
      sx={{
        position: "fixed",
        right: 16,
        bottom: 16,
        width: { xs: "calc(100% - 32px)", sm: 380 },
        zIndex: (theme) => theme.zIndex.snackbar - 1,
        overflow: "hidden",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, pl: 2, pr: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0, py: 1 }}>
          <Typography variant="subtitle2" noWrap>
            {t("prompts.uploadFiles", { files: pending })}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap>
            {`${filesize(sentBytes)} / ${filesize(totalBytes)} · ${filesize(
              speed
            )}/s · ${t("upload.remaining", { time: formatEta(eta) })}`}
          </Typography>
        </Box>
        <Tooltip title={t("upload.abort")}>
          <IconButton
            aria-label={t("upload.abort")}
            onClick={() => setConfirming(true)}
          >
            <CancelIcon />
          </IconButton>
        </Tooltip>
        <Tooltip title={t("upload.toggleList")}>
          <IconButton
            aria-label={t("upload.toggleList")}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <KeyboardArrowDownIcon /> : <KeyboardArrowUpIcon />}
          </IconButton>
        </Tooltip>
      </Box>
      <LinearProgress
        variant="determinate"
        value={done}
        aria-label={`${done.toFixed(0)}%`}
      />
      <Collapse in={open}>
        <Box
          component="ul"
          sx={{ m: 0, px: 2, py: 1, listStyle: "none", maxHeight: 240 }}
          style={{ overflowY: "auto" }}
        >
          {active.map((upload) => (
            <Box component="li" key={upload.id} sx={{ py: 0.5 }}>
              <Typography variant="body2" noWrap title={upload.name}>
                {upload.name}
              </Typography>
              <LinearProgress
                variant="determinate"
                value={percent(upload.sentBytes, upload.totalBytes)}
                sx={{ mt: 0.5 }}
              />
            </Box>
          ))}
        </Box>
      </Collapse>
      <Dialog open={confirming} onClose={() => setConfirming(false)}>
        <DialogContent>
          <DialogContentText>{t("upload.abortUpload")}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(false)}>
            {t("buttons.cancel")}
          </Button>
          <Button
            color="error"
            onClick={() => {
              setConfirming(false);
              setOpen(false);
              abortUploads();
            }}
          >
            {t("buttons.ok")}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
