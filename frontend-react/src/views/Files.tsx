import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { files as api } from "@/api";
import { StatusError } from "@/api/utils";
import FilesLoading from "@/components/files/FilesLoading";
import FilesToolbar, {
  ActionSlotProvider,
} from "@/components/files/FilesToolbar";
import { useUploadStore } from "@/stores/upload";
import { name } from "@/utils/constants";
import { removeLastDir } from "@/utils/url";
import ErrorPage from "@/views/ErrorPage";
import FileListing from "@/views/files/FileListing";
import FilePage from "@/views/files/FilePage";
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
  /** For a file, the listing of its folder when it is the last one shown. */
  folder: Resource | null;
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
  // The last folder listed, which a file opened from it reuses for previous
  // and next instead of listing the folder again.
  const lastFolder = useRef<Resource | null>(null);
  const onFolder = useCallback((folder: Resource | null) => {
    lastFolder.current = folder;
    setLoaded((value) =>
      value === null || value.req === null || value.req.isDir
        ? value
        : { ...value, folder }
    );
  }, []);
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
        if (req.isDir) lastFolder.current = req;
        const parent = removeLastDir(req.url) + "/";
        setLoaded({
          path: pathname,
          req,
          error: null,
          preselect,
          id: ++loads.current,
          folder:
            !req.isDir && lastFolder.current?.url === parent
              ? lastFolder.current
              : null,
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
          folder: null,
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
    content = (
      <FilePage
        key={req.url}
        req={req}
        folder={current.folder}
        onFolder={onFolder}
      />
    );
  }

  return (
    <ActionSlotProvider value={actionSlot}>
      <FilesToolbar slotRef={setActionSlot} />
      {content}
    </ActionSlotProvider>
  );
}
