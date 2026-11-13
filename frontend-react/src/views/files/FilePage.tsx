import { useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Link from "@mui/material/Link";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CloseIcon from "@mui/icons-material/Close";
import DeleteIcon from "@mui/icons-material/Delete";
import DriveFileRenameOutlineIcon from "@mui/icons-material/DriveFileRenameOutline";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import ShareIcon from "@mui/icons-material/Share";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { files as api } from "@/api";
import { StatusError } from "@/api/utils";
import DeleteDialog from "@/components/files/DeleteDialog";
import InfoDialog from "@/components/files/InfoDialog";
import RenameDialog from "@/components/files/RenameDialog";
import ShareDialog from "@/components/files/ShareDialog";
import { useAuthStore } from "@/stores/auth";
import { showError } from "@/stores/notifications";
import { baseURL } from "@/utils/constants";
import { removeLastDir } from "@/utils/url";
import { findCover } from "@/viewers/cover";
import FileViewer from "@/viewers/FileViewer";
import { findViewer } from "@/viewers/select";
import { userFile } from "@/viewers/sources";
import type { Siblings } from "@/viewers/types";
import { useFillHeight } from "@/viewers/useFillHeight";
import { adjacentFiles } from "@/views/files/adjacent";
import { isForSomethingElse, isPlainKey } from "@/views/files/keys";
import ListingActions, { type Action } from "@/views/files/ListingActions";
import { openFolder } from "@/views/files/navigation";

type Prompt = "rename" | "delete" | "share" | "info";

/**
 * The location state of a file page. A slideshow keeps playing through the
 * files it opens because they open with it, and stops on any other way out.
 */
export interface FileLocationState {
  slideshow?: boolean;
}

/** How far a touch has to travel sideways to count as a swipe. */
const SWIPE_DISTANCE = 50;

/**
 * A file opened from a listing, like Preview.vue: the viewer the registry
 * picks for it, the file actions in the toolbar, and previous and next
 * through the files of its folder with the arrow keys, the buttons on the
 * sides or a swipe. Escape goes back to the folder with the file selected.
 */
export default function FilePage({
  req,
  folder,
  onFolder,
}: {
  req: Resource;
  /** The listing of the file's folder, when the files view has it. */
  folder: Resource | null;
  /** Hands a fetched or changed listing of the folder to the files view,
   *  so the next file opens without fetching it again. */
  onFolder: (folder: Resource | null) => void;
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const perm = user?.perm;
  const dateFormat = user?.dateFormat === true;
  const parent = removeLastDir(req.url) + "/";
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [slideshow, setSlideshow] = useState(
    () => (location.state as FileLocationState | null)?.slideshow === true
  );
  // Whether the folder could not be listed, in which case rename lists it
  // again to learn the names it must not take.
  const [folderFailed, setFolderFailed] = useState(false);
  const { target: stageRef, height: stageHeight } =
    useFillHeight<HTMLDivElement>();
  const touch = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (folder !== null) return;
    const controller = new AbortController();
    api.fetch(parent, controller.signal).then(onFolder, (error: unknown) => {
      if (!(error instanceof StatusError && error.is_canceled)) {
        setFolderFailed(true);
      }
    });
    return () => controller.abort();
  }, [folder, parent, onFolder]);

  const { previous, next } = adjacentFiles(folder, req.name);
  const canView = perm?.download === true;
  const viewer = canView ? findViewer(req) : null;

  const go = (item: ResourceItem | null) => {
    if (item === null) return;
    // A slideshow goes on into a file of its own kind only.
    const playing = slideshow && viewer !== null && findViewer(item) === viewer;
    const state: FileLocationState | null = playing ? { slideshow } : null;
    void navigate(item.url, { replace: true, state });
  };

  // The files around this one that its viewer shows too, which it may
  // preload or play as a slideshow.
  const sameViewer = useMemo(() => {
    if (viewer === null) return null;
    const around = adjacentFiles(
      folder,
      req.name,
      (item) => findViewer(item) === viewer
    );
    return {
      items: around,
      previous: around.previous && userFile(around.previous),
      next: around.next && userFile(around.next),
    };
  }, [folder, req.name, viewer]);
  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  });
  const siblings: Siblings | undefined =
    sameViewer === null
      ? undefined
      : {
          previous: sameViewer.previous,
          next: sameViewer.next,
          openNext: () => goRef.current(sameViewer.items.next),
          openPrevious: () => goRef.current(sameViewer.items.previous),
          slideshow,
          setSlideshow,
        };
  const cover = useMemo(() => {
    const item = findCover(folder);
    return item && userFile(item);
  }, [folder]);
  const close = () => openFolder(navigate, parent, req.name);

  const download = () => {
    api.download(req.url, req.name).catch(showError);
  };

  const startRename = () => {
    setPrompt("rename");
    if (folder === null && folderFailed) {
      setFolderFailed(false);
      api.fetch(parent).then(onFolder, (error: unknown) => {
        setFolderFailed(true);
        setPrompt(null);
        showError(error);
      });
    }
  };

  // Rename.vue and Delete.vue outside a listing: open the file at its new
  // name, or the next file once it is gone, or its folder after the last.
  const rename = (name: string) => {
    setPrompt(null);
    const to = parent + encodeURIComponent(name);
    api.move([{ from: req.url, to }]).then(() => {
      onFolder(null);
      void navigate(to, { replace: true });
    }, showError);
  };

  const remove = () => {
    setPrompt(null);
    api.remove(req.url).then(() => {
      const then = next ?? previous;
      onFolder(
        folder === null
          ? null
          : {
              ...folder,
              items: folder.items.filter((item) => item.name !== req.name),
            }
      );
      void navigate(then?.url ?? parent, { replace: true });
    }, showError);
  };

  const onShortcut = (event: globalThis.KeyboardEvent) => {
    if (
      prompt !== null ||
      event.defaultPrevented ||
      !isPlainKey(event) ||
      event.shiftKey ||
      isForSomethingElse(event.target)
    ) {
      return;
    }
    if (event.key === "Escape") {
      close();
      return;
    }
    // The arrows of a focused player seek or change the volume.
    if (
      event.target instanceof Element &&
      event.target.closest("video, audio, [data-player]") !== null
    ) {
      return;
    }
    if (event.key === "ArrowLeft" && previous !== null) {
      event.preventDefault();
      go(previous);
    } else if (event.key === "ArrowRight" && next !== null) {
      event.preventDefault();
      go(next);
    }
  };
  const shortcutRef = useRef(onShortcut);
  useEffect(() => {
    shortcutRef.current = onShortcut;
  });
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) =>
      shortcutRef.current(event);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const onTouchStart = (event: TouchEvent) => {
    const point = event.touches.length === 1 ? event.touches[0] : undefined;
    touch.current =
      point === undefined ? null : { x: point.clientX, y: point.clientY };
  };
  const onTouchEnd = (event: TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    const point = event.changedTouches[0];
    if (start === null || point === undefined) return;
    const dx = point.clientX - start.x;
    const dy = point.clientY - start.y;
    if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < 2 * Math.abs(dy)) {
      return;
    }
    go(dx < 0 ? next : previous);
  };

  const actions: Action[] = [];
  if (perm?.share && perm.download) {
    actions.push({
      id: "share",
      label: t("buttons.share"),
      icon: <ShareIcon />,
      run: () => setPrompt("share"),
    });
  }
  if (perm?.rename) {
    actions.push({
      id: "rename",
      label: t("buttons.rename"),
      icon: <DriveFileRenameOutlineIcon />,
      run: startRename,
    });
  }
  if (perm?.delete) {
    actions.push({
      id: "delete",
      label: t("buttons.delete"),
      icon: <DeleteIcon />,
      run: () => setPrompt("delete"),
    });
  }
  if (perm?.download) {
    actions.push({
      id: "download",
      label: t("buttons.download"),
      icon: <FileDownloadIcon />,
      run: download,
    });
  }
  actions.push({
    id: "info",
    label: t("buttons.info"),
    icon: <InfoOutlinedIcon />,
    run: () => setPrompt("info"),
  });

  const side = (
    label: string,
    item: ResourceItem | null,
    icon: React.ReactNode,
    placement: { left: number } | { right: number }
  ) =>
    item !== null && (
      <Tooltip title={label}>
        <IconButton
          aria-label={label}
          onClick={() => go(item)}
          sx={{
            position: "absolute",
            top: "50%",
            transform: "translateY(-50%)",
            ...placement,
            // Above what a viewer layers itself (Ace's gutter is at 4).
            zIndex: 10,
            bgcolor: "action.selected",
            "&:hover": { bgcolor: "action.focus" },
          }}
        >
          {icon}
        </IconButton>
      </Tooltip>
    );

  return (
    <>
      <ListingActions
        actions={actions}
        pinned={
          <Tooltip title={t("buttons.close")}>
            <IconButton aria-label={t("buttons.close")} onClick={close}>
              <CloseIcon />
            </IconButton>
          </Tooltip>
        }
      />
      <Box
        ref={stageRef}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        sx={{
          position: "relative",
          display: "flex",
          height: stageHeight,
        }}
      >
        {side(t("buttons.previous"), previous, <ChevronLeftIcon />, {
          left: 8,
        })}
        <FileViewer
          key={req.url}
          file={userFile(req)}
          canView={canView}
          siblings={siblings}
          cover={cover}
          onDownload={download}
          dateFormat={dateFormat}
          fallback={
            <Typography variant="body2" color="text.secondary">
              Open this file in the{" "}
              <Link href={`${baseURL}${location.pathname}${location.search}`}>
                current UI
              </Link>
              .
            </Typography>
          }
        />
        {side(t("buttons.next"), next, <ChevronRightIcon />, { right: 8 })}
      </Box>
      {prompt === "rename" && (
        <RenameDialog
          item={req}
          siblings={folder?.items.map((item) => item.name) ?? null}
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
      {prompt === "info" && (
        <InfoDialog
          item={req}
          dateFormat={dateFormat}
          checksum={(algo) => api.checksum(req.url, algo)}
          onClose={() => setPrompt(null)}
        />
      )}
    </>
  );
}
