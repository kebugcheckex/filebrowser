import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { files as api } from "@/api";
import FileIcon from "@/components/files/FileIcon";
import { fullTime, humanSize, humanTime } from "@/components/files/format";
import { useAuthStore } from "@/stores/auth";
import { showError } from "@/stores/notifications";
import { baseURL } from "@/utils/constants";

/**
 * What a file shows until the React UI has the preview and the editor: its
 * name, size and date, the download, and a link to the same file in the Vue
 * UI. The link text is not translated because the page goes away with them.
 */
export default function FileDetails({ req }: { req: Resource }) {
  const { t } = useTranslation();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const vueURL = `${baseURL}${location.pathname}${location.search}`;

  const download = () => {
    api.download(req.url, req.name).catch(showError);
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
        {user?.perm.download && (
          <Box>
            <Button
              variant="contained"
              startIcon={<FileDownloadIcon />}
              onClick={download}
            >
              {t("buttons.download")}
            </Button>
          </Box>
        )}
        <Typography variant="body2" color="text.secondary">
          Previews are not available in the React UI yet. Open this file in the{" "}
          <Link href={vueURL}>current UI</Link>.
        </Typography>
      </Paper>
    </Container>
  );
}
