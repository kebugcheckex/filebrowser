import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import DeleteIcon from "@mui/icons-material/Delete";
import DriveFileRenameOutlineIcon from "@mui/icons-material/DriveFileRenameOutline";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import ShareIcon from "@mui/icons-material/Share";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { files as api } from "@/api";
import DeleteDialog from "@/components/files/DeleteDialog";
import FileIcon from "@/components/files/FileIcon";
import RenameDialog from "@/components/files/RenameDialog";
import ShareDialog from "@/components/files/ShareDialog";
import { fullTime, humanSize, humanTime } from "@/components/files/format";
import { useAuthStore } from "@/stores/auth";
import { showError } from "@/stores/notifications";
import { baseURL } from "@/utils/constants";
import { removeLastDir } from "@/utils/url";

/**
 * What a file shows until the React UI has the preview and the editor: its
 * name, size and date, the download, share, rename and delete, and a link to the
 * same file in the Vue UI. The link text is not translated because the page
 * goes away with them.
 */
export default function FileDetails({ req }: { req: Resource }) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const vueURL = `${baseURL}${location.pathname}${location.search}`;
  const parent = removeLastDir(req.url) + "/";
  const [prompt, setPrompt] = useState<"rename" | "delete" | "share" | null>(
    null
  );
  // The names next to the file, which a new name must not take.
  const [siblings, setSiblings] = useState<string[] | null>(null);

  const download = () => {
    api.download(req.url, req.name).catch(showError);
  };

  const startRename = () => {
    setPrompt("rename");
    setSiblings(null);
    api.fetch(parent).then(
      (folder) => setSiblings(folder.items.map((item) => item.name)),
      (error: unknown) => {
        setPrompt(null);
        showError(error);
      }
    );
  };

  // Rename.vue and Delete.vue outside a listing: open the file at its new
  // name, or its folder once it is gone.
  const rename = (name: string) => {
    setPrompt(null);
    const to = parent + encodeURIComponent(name);
    api
      .move([{ from: req.url, to }])
      .then(() => void navigate(to, { replace: true }), showError);
  };

  const remove = () => {
    setPrompt(null);
    api
      .remove(req.url)
      .then(() => void navigate(parent, { replace: true }), showError);
  };

  return (
    <Container maxWidth="sm" sx={{ py: 4 }}>
      <Paper
        variant="outlined"
        sx={{
          p: 4,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 2,
          textAlign: "center",
        }}
      >
        <FileIcon item={req} sx={{ fontSize: 64 }} color="action" />
        <Typography
          variant="h6"
          component="h2"
          sx={{ overflowWrap: "anywhere" }}
        >
          {req.name}
        </Typography>
        <Typography color="text.secondary">
          {humanSize(req)} &middot;{" "}
          <time dateTime={req.modified} title={fullTime(req.modified)}>
            {humanTime(req.modified, user?.dateFormat === true)}
          </time>
        </Typography>
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "center",
            gap: 1,
          }}
        >
          {user?.perm.download && (
            <Button
              variant="contained"
              startIcon={<FileDownloadIcon />}
              onClick={download}
            >
              {t("buttons.download")}
            </Button>
          )}
          {user?.perm.share && user.perm.download && (
            <Button
              variant="outlined"
              startIcon={<ShareIcon />}
              onClick={() => setPrompt("share")}
            >
              {t("buttons.share")}
            </Button>
          )}
          {user?.perm.rename && (
            <Button
              variant="outlined"
              startIcon={<DriveFileRenameOutlineIcon />}
              onClick={startRename}
            >
              {t("buttons.rename")}
            </Button>
          )}
          {user?.perm.delete && (
            <Button
              variant="outlined"
              color="error"
              startIcon={<DeleteIcon />}
              onClick={() => setPrompt("delete")}
            >
              {t("buttons.delete")}
            </Button>
          )}
        </Box>
        <Typography variant="body2" color="text.secondary">
          Previews are not available in the React UI yet. Open this file in the{" "}
          <Link href={vueURL}>current UI</Link>.
        </Typography>
      </Paper>
      {prompt === "rename" && (
        <RenameDialog
          item={req}
          siblings={siblings}
          onConfirm={rename}
          onCancel={() => setPrompt(null)}
        />
      )}
      {prompt === "share" && (
        <ShareDialog url={req.url} onClose={() => setPrompt(null)} />
      )}
      {prompt === "delete" && (
        <DeleteDialog
          count={1}
          onConfirm={remove}
          onCancel={() => setPrompt(null)}
        />
      )}
    </Container>
  );
}
