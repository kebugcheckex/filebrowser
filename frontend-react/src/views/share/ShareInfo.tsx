import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { QRCodeSVG } from "qrcode.react";
import { useTranslation } from "react-i18next";
import { pub as api } from "@/api";
import type { ShareAccess } from "@/api/pub";
import FileIcon from "@/components/files/FileIcon";
import { fullTime, humanTime } from "@/components/files/format";
import { filesize } from "@/utils";
import { isHtmlExtension } from "@/utils/url";

/**
 * The box beside a shared folder or around a shared file, like the info box
 * of Share.vue: what it is, a download link with its QR code, and for a
 * folder a preview of the one selected item.
 */
export default function ShareInfo({
  req,
  access,
  selected,
}: {
  req: Resource;
  access: ShareAccess;
  /** The selected item of a folder, when exactly one is. */
  selected?: ResourceItem;
}) {
  const { t } = useTranslation();
  const link = api.getDownloadURL(access, req.path);
  // HTML opens through the view handler, so its relative links stay in the
  // share, as in Share.vue.
  const inlineLink = isHtmlExtension(req.extension)
    ? api.getViewURL(access, req.path)
    : api.getDownloadURL(access, req.path, true);

  return (
    <Paper
      variant="outlined"
      sx={{
        p: 3,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 1.5,
        textAlign: "center",
      }}
    >
      <Typography variant="overline" component="h2">
        {req.isDir ? t("download.downloadFolder") : t("download.downloadFile")}
      </Typography>
      {!req.isDir && (
        <FileIcon item={req} color="action" sx={{ fontSize: 64 }} />
      )}
      <Typography sx={{ overflowWrap: "anywhere" }}>
        <strong>{t("prompts.displayName")}</strong> {req.name}
      </Typography>
      {!req.isDir && (
        <Typography>
          <strong>{t("prompts.lastModified")}:</strong>{" "}
          <time dateTime={req.modified} title={fullTime(req.modified)}>
            {humanTime(req.modified, false)}
          </time>
        </Typography>
      )}
      <Typography>
        <strong>{t("prompts.size")}:</strong>{" "}
        {req.isDir ? req.items.length : filesize(req.size ?? 0)}
      </Typography>
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: 1,
        }}
      >
        <Button
          variant="contained"
          startIcon={<FileDownloadIcon />}
          href={link}
          download
        >
          {t("buttons.download")}
        </Button>
        {!req.isDir && (
          <Button
            variant="outlined"
            startIcon={<OpenInNewIcon />}
            href={inlineLink}
            target="_blank"
            rel="noopener"
          >
            {t("buttons.openFile")}
          </Button>
        )}
      </Box>
      <Box
        aria-hidden
        sx={{ lineHeight: 0, p: 1, bgcolor: "#fff", borderRadius: 1 }}
      >
        <QRCodeSVG value={link} size={req.isDir ? 120 : 200} level="M" />
      </Box>
      {req.isDir && (
        <>
          <Divider flexItem />
          <Typography variant="overline" component="h3">
            {t("sidebar.preview")}
          </Typography>
          <ItemPreview access={access} item={selected} />
        </>
      )}
    </Paper>
  );
}

/** The selected image, audio or video, or the item's icon. */
function ItemPreview({
  access,
  item,
}: {
  access: ShareAccess;
  item?: ResourceItem;
}) {
  const box = {
    height: "12em",
    width: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "text.secondary",
  };

  if (item === undefined) {
    return <Box sx={box} />;
  }

  const raw = api.getDownloadURL(access, item.path);
  switch (item.type) {
    case "image":
      return (
        <Box sx={box}>
          <Box
            component="a"
            href={raw}
            target="_blank"
            rel="noopener"
            sx={{ height: "100%" }}
          >
            <Box
              component="img"
              src={raw}
              alt={item.name}
              sx={{ height: "100%", maxWidth: "100%", objectFit: "contain" }}
            />
          </Box>
        </Box>
      );
    case "audio":
      return (
        <Box sx={box}>
          <audio src={raw} controls aria-label={item.name} />
        </Box>
      );
    case "video":
      return (
        <Box sx={box}>
          <Box
            component="video"
            src={raw}
            controls
            aria-label={item.name}
            sx={{ height: "100%", maxWidth: "100%" }}
          />
        </Box>
      );
    default:
      return (
        <Box sx={box}>
          <FileIcon item={item} sx={{ fontSize: 96 }} />
        </Box>
      );
  }
}
