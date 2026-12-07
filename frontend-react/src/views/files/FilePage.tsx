import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type TouchEvent,
} from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CloseIcon from "@mui/icons-material/Close";
import DeleteIcon from "@mui/icons-material/Delete";
import DriveFileRenameOutlineIcon from "@mui/icons-material/DriveFileRenameOutline";
import EditIcon from "@mui/icons-material/Edit";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import ShareIcon from "@mui/icons-material/Share";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { files as api } from "@/api";
import { StatusError } from "@/api/utils";
import DeleteDialog from "@/components/files/DeleteDialog";
import FilesLoading from "@/components/files/FilesLoading";
import PropertiesDialog from "@/components/files/properties/PropertiesDialog";
import RenameDialog from "@/components/files/RenameDialog";
import ShareDialog from "@/components/files/ShareDialog";
import { useAuthStore } from "@/stores/auth";
import { showError } from "@/stores/notifications";
import { removeLastDir } from "@/utils/url";
import { findCover } from "@/viewers/cover";
import FileViewer from "@/viewers/FileViewer";
import { findViewer } from "@/viewers/select";
import { userFile } from "@/viewers/sources";
import { SERVER_TEXT_LIMIT } from "@/viewers/text/load";
import type { Siblings } from "@/viewers/types";
import { useFillHeight } from "@/viewers/useFillHeight";
import { adjacentFiles } from "@/views/files/adjacent";
import { isForSomethingElse, isPlainKey } from "@/views/files/keys";
import ListingActions, { type Action } from "@/views/files/ListingActions";
import { openFolder, reloadListing } from "@/views/files/navigation";

// Ace in a writable editor, loaded when a file is edited.
const FileEditor = lazy(() => import("@/views/files/FileEditor"));

/** The viewers of files that are text, which the editor can open. */
const TEXT_VIEWERS = new Set(["text", "markdown", "html"]);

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
 * A text file the user may change has Edit, which puts it in the editor in
 * place of the viewer, without previous and next until it is closed.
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
  const [editing, setEditing] = useState(false);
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
  // What the text viewer shows whole, which the server reads into `content`
  // up to the same limit. The editor checks that it is UTF-8 text.
  const editable =
    perm?.modify === true &&
    viewer !== null &&
    TEXT_VIEWERS.has(viewer.id) &&
    req.size <= SERVER_TEXT_LIMIT;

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
      editing ||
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
    const point =
      !editing && event.touches.length === 1 ? event.touches[0] : undefined;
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
  if (editable) {
    actions.push({
      id: "edit",
      label: t("buttons.edit"),
      icon: <EditIcon />,
      run: () => setEditing(true),
    });
  }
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
      {/* The editor puts its own actions in the toolbar. */}
      {!editing && (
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
      )}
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
        {editing ? (
          <Suspense fallback={<FilesLoading />}>
            <FileEditor
              file={userFile(req)}
              url={req.url}
              onClose={() => setEditing(false)}
              // A new resource, with the content as saved, for the viewer.
              onSaved={() => reloadListing(navigate, location)}
            />
          </Suspense>
        ) : (
          <>
            {side(t("buttons.previous"), previous, <ChevronLeftIcon />, {
              left: 8,
            })}
            <FileViewer
              // A saved file loads again, as its viewer keeps what it loaded.
              key={`${req.url}\n${req.modified}\n${req.size}`}
              file={userFile(req)}
              canView={canView}
              siblings={siblings}
              cover={cover}
              onDownload={download}
              dateFormat={dateFormat}
            />
            {side(t("buttons.next"), next, <ChevronRightIcon />, {
              right: 8,
            })}
          </>
        )}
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
        <PropertiesDialog items={[req]} onClose={() => setPrompt(null)} />
      )}
    </>
  );
}
