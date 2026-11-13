import { lazy, Suspense, useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useColorScheme } from "@mui/material/styles";
import WrapTextIcon from "@mui/icons-material/WrapText";
import { useTranslation } from "react-i18next";
import FilesLoading from "@/components/files/FilesLoading";
import { useAuthStore } from "@/stores/auth";
import { filesize } from "@/utils";
import type { ViewerProps } from "@/viewers/types";
import { loadText, PART, type LoadedText } from "./load";

// Ace, its modes, and its themes, after the content: a file that turns out
// to be binary never loads them.
const TextEditor = lazy(() => import("./TextEditor"));

const WRAP_KEY = "filebrowser:textWrap";

/** Whether lines wrap, as last chosen. They do by default, as in Editor.vue. */
function loadWrap(): boolean {
  try {
    return localStorage.getItem(WRAP_KEY) !== "false";
  } catch {
    return true;
  }
}

function saveWrap(wrap: boolean) {
  try {
    localStorage.setItem(WRAP_KEY, String(wrap));
  } catch {
    // Storage is blocked; the choice lasts for this file only.
  }
}

/**
 * Text and code, read-only in Ace: the mode from the file name, line
 * numbers, a wrap toggle, and the theme of the user's aceEditorTheme or of
 * the color scheme. A file the server sends as `blob` because it is over its
 * 10 MiB limit shows its first and last MiB.
 */
export default function TextViewer({ file, onFail }: ViewerProps) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState<LoadedText | null>(null);
  const [wrap, setWrap] = useState(loadWrap);
  const { mode, systemMode } = useColorScheme();
  const dark = (mode === "system" ? systemMode : mode) === "dark";
  const userTheme = useAuthStore((state) => state.user?.aceEditorTheme);

  // The page builds a new ViewerFile on every render; the content is the
  // same for as long as the inline URL is.
  const fileRef = useRef(file);
  useEffect(() => {
    fileRef.current = file;
  });

  useEffect(() => {
    const controller = new AbortController();
    loadText(fileRef.current, controller.signal).then(
      (text) => {
        if (!controller.signal.aborted) setLoaded(text);
      },
      (error: unknown) => {
        if (!controller.signal.aborted) onFail(error);
      }
    );
    return () => controller.abort();
  }, [file.inlineURL, onFail]);

  if (loaded === null) return <FilesLoading />;

  const toggleWrap = () => {
    setWrap(!wrap);
    saveWrap(!wrap);
  };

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
          gap: 1,
          px: 1,
          minHeight: 40,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ flex: 1, minWidth: 0 }}
          noWrap
        >
          {loaded.kind === "ends" &&
            t("text.ends", {
              size: filesize(PART),
              total: filesize(file.resource.size),
            })}
        </Typography>
        <Tooltip title={t("text.wrap")}>
          <IconButton
            size="small"
            aria-label={t("text.wrap")}
            aria-pressed={wrap}
            color={wrap ? "primary" : "default"}
            onClick={toggleWrap}
          >
            <WrapTextIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      <Suspense fallback={<FilesLoading />}>
        <TextEditor
          name={file.resource.name}
          loaded={loaded}
          omittedText={
            loaded.kind === "ends"
              ? t("text.omitted", { size: filesize(loaded.omitted) })
              : ""
          }
          wrap={wrap}
          dark={dark}
          userTheme={userTheme}
        />
      </Suspense>
    </Box>
  );
}
