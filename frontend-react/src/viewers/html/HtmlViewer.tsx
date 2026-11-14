import { lazy, Suspense, useEffect, useState } from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import CodeIcon from "@mui/icons-material/Code";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { useTranslation } from "react-i18next";
import FilesLoading from "@/components/files/FilesLoading";
import { fetchContent } from "@/viewers/content";
import type { ViewerProps } from "@/viewers/types";
import { frameURL, HTML_SANDBOX } from "./frame";

// The source, in the text viewer with its wrap toggle and its handling of
// large and binary files.
const TextViewer = lazy(() => import("@/viewers/text/TextViewer"));

/**
 * HTML pages, rendered in a sandboxed frame of the view URL, which serves
 * the file with its own type so that its relative stylesheets, images, and
 * links resolve next to it, and the source on demand.
 *
 * The first byte is fetched before the frame loads, so that a refused or
 * missing file (the 202 of a user without the download permission, a 404)
 * shows the download card instead of an empty frame.
 */
export default function HtmlViewer(props: ViewerProps) {
  const { file, onFail } = props;
  const { t } = useTranslation();
  const [checked, setChecked] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const src = frameURL(file.viewURL, file.resource.modified);

  useEffect(() => {
    const controller = new AbortController();
    fetchContent(src, { signal: controller.signal, range: "bytes=0-0" })
      .then((res) => {
        void res.body?.cancel();
        setChecked(true);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) onFail(error);
      });
    return () => controller.abort();
  }, [src, onFail]);

  if (!checked) return <FilesLoading />;

  const actions = (
    <>
      <Tooltip title={t("buttons.openFile")}>
        <IconButton
          size="small"
          aria-label={t("buttons.openFile")}
          href={src}
          target="_blank"
          rel="noopener noreferrer"
        >
          <OpenInNewIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      {/* The Markdown viewer's label, which every locale already has. */}
      <Tooltip title={t("markdown.source")}>
        <IconButton
          size="small"
          aria-label={t("markdown.source")}
          aria-pressed={showSource}
          color={showSource ? "primary" : "default"}
          onClick={() => setShowSource(!showSource)}
        >
          <CodeIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </>
  );

  if (showSource) {
    return (
      <Suspense fallback={<FilesLoading />}>
        <TextViewer {...props} actions={actions} />
      </Suspense>
    );
  }

  return (
    <Box
      sx={{
        alignSelf: "stretch",
        width: "100%",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-end",
          gap: 1,
          px: 1,
          minHeight: 40,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        {actions}
      </Box>
      {/* A page is a document of its own, so it keeps its own colors on a
          white ground in the dark scheme, as in a browser tab. */}
      <Box
        component="iframe"
        title={file.resource.name}
        src={src}
        sandbox={HTML_SANDBOX}
        referrerPolicy="no-referrer"
        sx={{
          flex: 1,
          minHeight: 0,
          width: "100%",
          border: 0,
          display: "block",
          bgcolor: "#fff",
        }}
      />
    </Box>
  );
}
