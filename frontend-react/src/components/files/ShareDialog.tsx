import { useEffect, useRef, useState, type FormEvent } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import ContentPasteIcon from "@mui/icons-material/ContentPaste";
import ContentPasteGoIcon from "@mui/icons-material/ContentPasteGo";
import DeleteIcon from "@mui/icons-material/Delete";
import { useTranslation } from "react-i18next";
import { pub, share as api } from "@/api";
import type { ShareUnit } from "@/api/share";
import { showError } from "@/stores/notifications";
import { copyLink } from "@/utils/copyLink";
import { shareExpiry, sortShares } from "@/utils/shares";

/** The largest duration the Vue prompt accepts, the server's int32 maximum. */
const MAX_DURATION = 2147483647;

const units: ShareUnit[] = ["seconds", "minutes", "hours", "days"];

/**
 * Lists the shares of `url` (a `/files/...` URL) and creates and deletes
 * them, like components/prompts/Share.vue. Without shares it opens on the
 * form for a new one.
 */
export default function ShareDialog({
  url,
  onClose,
}: {
  url: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [links, setLinks] = useState<Share[] | null>(null);
  const [listing, setListing] = useState(true);
  const [time, setTime] = useState("");
  const [unit, setUnit] = useState<ShareUnit>("hours");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // onClose is a new function on every render of the listing, so the effect
  // below reads the latest one instead of reloading for it.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    let current = true;
    api.get(url).then(
      (found) => {
        if (!current) return;
        setLinks(sortShares(found));
        if (found.length === 0) setListing(false);
      },
      (error: unknown) => {
        if (!current) return;
        showError(error);
        closeRef.current();
      }
    );
    return () => {
      current = false;
    };
  }, [url]);

  const duration = Number(time);
  const validTime =
    time === "" ||
    (Number.isInteger(duration) && duration >= 0 && duration <= MAX_DURATION);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!validTime || busy) return;
    setBusy(true);
    try {
      // A duration of 0 is a permanent share, as in Share.vue.
      const created = duration
        ? await api.create(url, password.trim(), String(duration), unit)
        : await api.create(url, password.trim());
      setLinks((value) => sortShares([...(value ?? []), created]));
      setTime("");
      setUnit("hours");
      setPassword("");
      setListing(true);
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (link: Share) => {
    try {
      await api.remove(link.hash);
    } catch (error) {
      showError(error);
      return;
    }
    const remaining = (links ?? []).filter((item) => item.hash !== link.hash);
    setLinks(remaining);
    if (remaining.length === 0) setListing(false);
  };

  const cancelForm = () => {
    if (links === null || links.length === 0) {
      onClose();
    } else {
      setListing(true);
    }
  };

  let content;
  if (links === null) {
    content = (
      <DialogContent sx={{ display: "flex", justifyContent: "center" }}>
        <CircularProgress aria-label={t("files.loading")} />
      </DialogContent>
    );
  } else if (listing) {
    content = (
      <>
        <DialogContent>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>#</TableCell>
                <TableCell>{t("settings.shareDuration")}</TableCell>
                <TableCell padding="none" />
              </TableRow>
            </TableHead>
            <TableBody>
              {links.map((link) => (
                <TableRow key={link.hash}>
                  <TableCell sx={{ fontFamily: "monospace" }}>
                    {link.hash}
                  </TableCell>
                  <TableCell>{shareExpiry(link, t("permanent"))}</TableCell>
                  <TableCell padding="none" sx={{ whiteSpace: "nowrap" }}>
                    <Tooltip title={t("buttons.copyToClipboard")}>
                      <IconButton
                        size="small"
                        aria-label={t("buttons.copyToClipboard")}
                        onClick={() => void copyLink(api.getShareURL(link))}
                      >
                        <ContentPasteIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    {/* Without the token, a link to a protected share would
                        ask for the password, so there is none to copy. */}
                    <Tooltip title={t("buttons.copyDownloadLinkToClipboard")}>
                      <span>
                        <IconButton
                          size="small"
                          aria-label={t("buttons.copyDownloadLinkToClipboard")}
                          disabled={link.hasPassword === true}
                          onClick={() =>
                            void copyLink(
                              pub.getDownloadURL({ hash: link.hash }, "", true)
                            )
                          }
                        >
                          <ContentPasteGoIcon fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title={t("buttons.delete")}>
                      <IconButton
                        size="small"
                        aria-label={t("buttons.delete")}
                        onClick={() => void remove(link)}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t("buttons.close")}</Button>
          <Button variant="contained" onClick={() => setListing(false)}>
            {t("buttons.new")}
          </Button>
        </DialogActions>
      </>
    );
  } else {
    content = (
      <Box component="form" onSubmit={(event) => void submit(event)}>
        <DialogContent
          sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 1 }}
        >
          <Box sx={{ display: "flex", gap: 1, pt: 1 }}>
            <TextField
              autoFocus
              size="small"
              type="number"
              label={t("settings.shareDuration")}
              value={time}
              placeholder="0"
              error={!validTime}
              onChange={(event) => setTime(event.target.value)}
              slotProps={{ htmlInput: { min: 0, max: MAX_DURATION, step: 1 } }}
              sx={{ flex: 1 }}
            />
            <TextField
              select
              size="small"
              label={t("time.unit")}
              value={unit}
              onChange={(event) => setUnit(event.target.value as ShareUnit)}
              sx={{ minWidth: "8em" }}
            >
              {units.map((value) => (
                <MenuItem key={value} value={value}>
                  {t(`time.${value}`)}
                </MenuItem>
              ))}
            </TextField>
          </Box>
          <TextField
            size="small"
            type="password"
            label={t("prompts.optionalPassword")}
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={cancelForm}>{t("buttons.cancel")}</Button>
          <Button
            type="submit"
            variant="contained"
            disabled={!validTime || busy}
          >
            {t("buttons.share")}
          </Button>
        </DialogActions>
      </Box>
    );
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t("buttons.share")}</DialogTitle>
      {content}
    </Dialog>
  );
}
