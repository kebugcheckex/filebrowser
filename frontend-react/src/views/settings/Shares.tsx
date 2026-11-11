import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import IconButton from "@mui/material/IconButton";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import ContentPasteIcon from "@mui/icons-material/ContentPaste";
import DeleteIcon from "@mui/icons-material/Delete";
import SentimentDissatisfiedIcon from "@mui/icons-material/SentimentDissatisfied";
import { useTranslation } from "react-i18next";
import { share as api, users } from "@/api";
import { StatusError } from "@/api/utils";
import FilesLoading from "@/components/files/FilesLoading";
import { useAuthStore } from "@/stores/auth";
import { showError, showSuccess } from "@/stores/notifications";
import { copyLink } from "@/utils/copyLink";
import { shareExpiry } from "@/utils/shares";
import ErrorPage from "@/views/ErrorPage";

/**
 * Lists the user's shares, or every user's for an admin, with their owners,
 * like views/settings/Shares.vue. A share opens at its canonical link.
 */
export default function Shares() {
  const { t } = useTranslation();
  const admin = useAuthStore((state) => state.user?.perm.admin === true);
  const [links, setLinks] = useState<Share[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [deleting, setDeleting] = useState<Share | null>(null);

  useEffect(() => {
    let current = true;
    (async () => {
      const found = await api.list();
      if (admin) {
        const names = new Map(
          (await users.getAll()).map((user) => [user.id, user.username])
        );
        for (const link of found) {
          if (link.userID !== undefined && names.has(link.userID)) {
            link.username = names.get(link.userID);
          }
        }
      }
      return found;
    })().then(
      (found) => {
        if (current) setLinks(found);
      },
      (err: unknown) => {
        if (current) {
          setError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    );
    return () => {
      current = false;
    };
  }, [admin]);

  // The Vue page reports success before the request ends and keeps a share
  // the server refused to delete out of the list. Here the row goes once the
  // server has deleted it.
  const remove = async (link: Share) => {
    setDeleting(null);
    try {
      await api.remove(link.hash);
    } catch (err) {
      showError(err);
      return;
    }
    setLinks((value) => value?.filter((item) => item.hash !== link.hash) ?? []);
    showSuccess(t("settings.shareDeleted"));
  };

  if (error !== null) {
    return (
      <ErrorPage
        errorCode={error instanceof StatusError ? error.status : undefined}
      />
    );
  }
  if (links === null) {
    return <FilesLoading />;
  }

  return (
    <Container maxWidth="md" sx={{ py: 3 }}>
      <Paper variant="outlined">
        <Typography variant="h6" component="h2" sx={{ px: 2, pt: 2, pb: 1 }}>
          {t("settings.shareManagement")}
        </Typography>
        {links.length === 0 ? (
          <Box
            sx={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 1,
              py: 4,
              color: "text.secondary",
            }}
          >
            <SentimentDissatisfiedIcon sx={{ fontSize: 48 }} />
            <Typography>{t("files.lonely")}</Typography>
          </Box>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>{t("settings.path")}</TableCell>
                <TableCell>{t("settings.shareDuration")}</TableCell>
                {admin && <TableCell>{t("settings.username")}</TableCell>}
                <TableCell padding="none" />
              </TableRow>
            </TableHead>
            <TableBody>
              {links.map((link) => (
                <TableRow key={link.hash}>
                  <TableCell sx={{ overflowWrap: "anywhere" }}>
                    <Link
                      href={api.getShareURL(link)}
                      target="_blank"
                      rel="noopener"
                    >
                      {link.path}
                    </Link>
                  </TableCell>
                  <TableCell>{shareExpiry(link, t("permanent"))}</TableCell>
                  {admin && <TableCell>{link.username}</TableCell>}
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
                    <Tooltip title={t("buttons.delete")}>
                      <IconButton
                        size="small"
                        aria-label={t("buttons.delete")}
                        onClick={() => setDeleting(link)}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Paper>
      {deleting !== null && (
        <Dialog open onClose={() => setDeleting(null)} fullWidth maxWidth="xs">
          <DialogContent>
            <DialogContentText sx={{ overflowWrap: "anywhere" }}>
              {t("prompts.deleteMessageShare", { path: deleting.path })}
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleting(null)}>
              {t("buttons.cancel")}
            </Button>
            <Button
              variant="contained"
              color="error"
              autoFocus
              onClick={() => void remove(deleting)}
            >
              {t("buttons.delete")}
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Container>
  );
}
