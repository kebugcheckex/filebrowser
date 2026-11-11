import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import Fade from "@mui/material/Fade";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { files as api } from "@/api";
import { StatusError } from "@/api/utils";
import FilesToolbar, {
  ActionSlotProvider,
} from "@/components/files/FilesToolbar";
import { useUploadStore } from "@/stores/upload";
import { name } from "@/utils/constants";
import ErrorPage from "@/views/ErrorPage";
import FileDetails from "@/views/files/FileDetails";
import FileListing from "@/views/files/FileListing";
import { previousChild } from "@/views/files/preselect";

interface Loaded {
  /** The location the result belongs to. */
  path: string;
  req: Resource | null;
  error: Error | null;
  /** Index of the item to select once the listing shows, or -1. */
  preselect: number;
  /** Counts the loads, so each one starts a fresh listing. */
  id: number;
}

/**
 * The location state a view navigates with to have an item selected when the
 * listing (re)loads, by its raw name. A navigation to the current location
 * with it reloads the listing, see reloadListing.
 */
export interface FilesLocationState {
  select?: string;
}

export default function Files() {
  const { t } = useTranslation();
  const location = useLocation();
  const { pathname, key } = location;
  const select = (location.state as FilesLocationState | null)?.select;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const previous = useRef<Resource | null>(null);
  const loads = useRef(0);
  const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);
  // Reload when an upload batch ends, like fileStore.reload in the Vue UI.
  // The old listing stays until the new one arrives.
  const uploads = useUploadStore((state) => state.finished);

  useEffect(() => {
    // A new location cancels the request for the previous one. Every
    // navigation has a new key, so one to the same location reloads it.
    const controller = new AbortController();
    api.fetch(pathname, controller.signal).then(
      (req) => {
        const preselect =
          select !== undefined && req.isDir
            ? req.items.findIndex((item) => item.name === select)
            : previousChild(req, previous.current);
        previous.current = req;
        setLoaded({
          path: pathname,
          req,
          error: null,
          preselect,
          id: ++loads.current,
        });
      },
      (error: unknown) => {
        if (error instanceof StatusError && error.is_canceled) return;
        setLoaded({
          path: pathname,
          req: null,
          error: error instanceof Error ? error : new Error(String(error)),
          preselect: -1,
          id: ++loads.current,
        });
      }
    );
    return () => controller.abort();
  }, [pathname, key, select, uploads]);

  const current = loaded?.path === pathname ? loaded : null;
  const req = current?.req ?? null;

  useEffect(() => {
    if (req !== null) {
      document.title = `${req.name || t("sidebar.myFiles")} - ${t("files.files")} - ${name}`;
    }
  }, [req, t]);

  let content;
  if (current === null) {
    content = <FilesLoading />;
  } else if (req === null) {
    const status =
      current.error instanceof StatusError ? current.error.status : undefined;
    content = <ErrorPage errorCode={status} />;
  } else if (req.isDir) {
    // A reload starts a fresh listing, because the selection holds indexes
    // into the old items.
    content = (
      <FileListing key={current.id} req={req} preselect={current.preselect} />
    );
  } else {
    content = <FileDetails key={req.url} req={req} />;
  }

  return (
    <ActionSlotProvider value={actionSlot}>
      <FilesToolbar slotRef={setActionSlot} />
      {content}
    </ActionSlotProvider>
  );
}

function FilesLoading() {
  const { t } = useTranslation();
  // Shown only when loading takes a moment, so fast loads do not flash.
  return (
    <Fade in style={{ transitionDelay: "300ms" }}>
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 2,
          mt: 8,
          color: "text.secondary",
        }}
      >
        <CircularProgress />
        <Typography>{t("files.loading")}</Typography>
      </Box>
    </Fade>
  );
}
