import { useId, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { useTranslation } from "react-i18next";
import FileIcon from "@/components/files/FileIcon";
import { fullTime, humanSize, humanTime } from "@/components/files/format";
import { isHtmlExtension } from "@/utils/url";
import type { ViewerFile } from "./types";

/**
 * What a file shows without a viewer, or when its viewer gave up: its name,
 * size and date, why there is no preview, and the download, like the "blob"
 * box of Preview.vue.
 */
export default function ViewerFallback({
  file,
  forbidden,
  onDownload,
  dateFormat = false,
  children,
}: {
  file: ViewerFile;
  /** The user may not download the file, so it cannot be shown either. */
  forbidden: boolean;
  /** Starts the download; without it the card offers none. */
  onDownload?: () => void;
  dateFormat?: boolean;
  /** More to say under the buttons. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const { resource } = file;
  // HTML opens through the view handler, so its relative links resolve.
  const openURL = isHtmlExtension(resource.extension)
    ? file.viewURL
    : file.inlineURL;

  return (
    <Paper
      component="section"
      aria-labelledby={titleId}
      variant="outlined"
      sx={{
        m: 2,
        p: 4,
        width: "100%",
        maxWidth: 560,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 2,
        textAlign: "center",
      }}
    >
      <FileIcon item={resource} sx={{ fontSize: 64 }} color="action" />
      <Typography
        id={titleId}
        variant="h6"
        component="h2"
        sx={{ overflowWrap: "anywhere" }}
      >
        {resource.name}
      </Typography>
      <Typography color="text.secondary">
        {humanSize(resource)} &middot;{" "}
        <time dateTime={resource.modified} title={fullTime(resource.modified)}>
          {humanTime(resource.modified, dateFormat)}
        </time>
      </Typography>
      <Typography>
        {forbidden ? t("errors.forbidden") : t("files.noPreview")}
      </Typography>
      {!forbidden && (
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "center",
            gap: 1,
          }}
        >
          {onDownload !== undefined && (
            <Button
              variant="contained"
              startIcon={<FileDownloadIcon />}
              onClick={onDownload}
            >
              {t("buttons.download")}
            </Button>
          )}
          <Button
            variant="outlined"
            startIcon={<OpenInNewIcon />}
            href={openURL}
            target="_blank"
            rel="noopener"
          >
            {t("buttons.openFile")}
          </Button>
        </Box>
      )}
      {children}
    </Paper>
  );
}
