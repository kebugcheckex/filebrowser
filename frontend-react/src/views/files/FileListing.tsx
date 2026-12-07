import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import Paper from "@mui/material/Paper";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TableSortLabel from "@mui/material/TableSortLabel";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import CreateNewFolderIcon from "@mui/icons-material/CreateNewFolder";
import DeleteIcon from "@mui/icons-material/Delete";
import DriveFileMoveIcon from "@mui/icons-material/DriveFileMove";
import DriveFileRenameOutlineIcon from "@mui/icons-material/DriveFileRenameOutline";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import GridViewIcon from "@mui/icons-material/GridView";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import SearchIcon from "@mui/icons-material/Search";
import SentimentDissatisfiedIcon from "@mui/icons-material/SentimentDissatisfied";
import ShareIcon from "@mui/icons-material/Share";
import ViewListIcon from "@mui/icons-material/ViewList";
import ViewModuleIcon from "@mui/icons-material/ViewModule";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { files as api, users as usersApi } from "@/api";
import type { ArchiveFormat } from "@/api/files";
import CopyMoveDialog from "@/components/files/CopyMoveDialog";
import DeleteDialog from "@/components/files/DeleteDialog";
import DownloadDialog from "@/components/files/DownloadDialog";
import FileIcon from "@/components/files/FileIcon";
import NewFolderDialog from "@/components/files/NewFolderDialog";
import PropertiesDialog, {
  type PropertiesTarget,
} from "@/components/files/properties/PropertiesDialog";
import RenameDialog from "@/components/files/RenameDialog";
import SearchDialog from "@/components/files/SearchDialog";
import ShareDialog from "@/components/files/ShareDialog";
import Thumbnail from "@/components/files/Thumbnail";
import UploadButton from "@/components/files/UploadButton";
import { fullTime, humanSize, humanTime } from "@/components/files/format";
import { belowToolbar } from "@/components/stickyOffsets";
import { useAuthStore } from "@/stores/auth";
import { useClipboardStore } from "@/stores/clipboard";
import { usePreferencesStore } from "@/stores/preferences";
import { showError } from "@/stores/notifications";
import { enableThumbs } from "@/utils/constants";
import { inputFiles, scanFiles } from "@/utils/upload";
import ListingActions, {
  ActionMenuItems,
  type Action,
} from "@/views/files/ListingActions";
import { openFolder, reloadListing } from "@/views/files/navigation";
import { clickOpens, clickSelection } from "@/views/files/selection";
import { isForSomethingElse } from "@/views/files/keys";
import {
  nextSorting,
  nextViewMode,
  sortDirection,
  type SortColumn,
} from "@/views/files/sorting";
import { useFileDrop } from "@/views/files/useFileDrop";
import { useTransfer, type TransferItem } from "@/views/files/useTransfer";
import { useUpload } from "@/views/files/useUpload";

/** How many rows render at first, and how many more each time the end shows. */
export const PAGE_SIZE = 100;

/** The type a row drag carries, so drops from outside are told apart. */
const ROW_DRAG = "application/x-filebrowser-items";

/** Folders first, then files, each in the order the server sorted them. */
function orderItems(items: ResourceItem[]): ResourceItem[] {
  return [
    ...items.filter((item) => item.isDir),
    ...items.filter((item) => !item.isDir),
  ];
}

const hideOnPhone = { display: { xs: "none", sm: "table-cell" } };

type Prompt =
  | "delete"
  | "rename"
  | "copy"
  | "move"
  | "download"
  | "newFolder"
  | "search"
  | "share"
  | "properties";

function indexOf(target: EventTarget | null): number | null {
  const element =
    target instanceof Element
      ? target.closest<HTMLElement>("[data-index]")
      : null;
  return element === null ? null : Number(element.dataset.index);
}

const viewIcons: Record<ViewModeType, typeof ViewListIcon> = {
  list: ViewListIcon,
  mosaic: ViewModuleIcon,
  "mosaic gallery": GridViewIcon,
};

export default function FileListing({
  req,
  preselect,
}: {
  req: Resource;
  preselect: number;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const updateUser = useAuthStore((state) => state.updateUser);
  const perm = user?.perm;
  const viewMode = user?.viewMode ?? "list";
  const checkboxes = usePreferencesStore((state) => state.showCheckboxes);
  const items = useMemo(() => orderItems(req.items), [req.items]);
  const [selected, setSelected] = useState<number[]>(
    preselect === -1 ? [] : [preselect]
  );
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  // Where the context menu opened, and whether on an item or on the
  // empty space around them, which is about the folder itself.
  const [menu, setMenu] = useState<{
    top: number;
    left: number;
    onItem: boolean;
  } | null>(null);
  const [inspected, setInspected] = useState<PropertiesTarget | null>(null);
  // Long listings render in pages, like showLimit in FileListing.vue. A
  // preselected row is always inside the first one. Without
  // IntersectionObserver, everything renders at once.
  const [limit, setLimit] = useState(() =>
    typeof IntersectionObserver === "undefined"
      ? Infinity
      : Math.max(
          PAGE_SIZE,
          items.findIndex((item) => item.index === preselect) + 1
        )
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  // The rows being dragged inside the page, and the folder under them.
  const dragged = useRef<number[] | null>(null);
  const [rowDropTarget, setRowDropTarget] = useState<number | null>(null);

  const visible = items.slice(0, limit);
  const selectedItems = selected.map((index) => req.items[index]);
  const single = selected.length === 1 ? req.items[selected[0]] : undefined;
  const canUpload = perm?.create === true;
  const canDrag = perm?.rename === true || perm?.create === true;
  const upload = useUpload();
  const transfer = useTransfer();

  const reload = (select?: string) => reloadListing(navigate, location, select);

  // Files dropped on a folder row go into that folder, like in
  // FileListing.vue, which finds it through the row's Vue instance. Here the
  // row's data-index says which listing item it is.
  const drop = useFileDrop(canUpload, (dataTransfer, row) => {
    if (dataTransfer.files.length <= 0) return;
    const scanning = scanFiles(dataTransfer);
    const target = row === null ? undefined : req.items[row];
    const folder = target?.isDir ? target : undefined;
    void (async () => {
      const scanned = await scanning;
      const files = Array.isArray(scanned) ? scanned : inputFiles(scanned);
      if (folder !== undefined) {
        try {
          await api.fetch(folder.url);
        } catch (error) {
          showError(error);
          return;
        }
      }
      upload.start(files, folder?.url ?? req.url);
    })();
  });
  const dropFolder =
    drop.row !== null && req.items[drop.row]?.isDir ? drop.row : null;

  const open = (item: ResourceItem) => {
    void navigate(item.url);
  };

  const download = () => {
    if (single !== undefined && !single.isDir) {
      api.download(single.url, single.name).catch(showError);
    } else {
      setPrompt("download");
    }
  };

  const downloadArchive = (format: ArchiveFormat) => {
    setPrompt(null);
    const urls =
      selectedItems.length > 0
        ? selectedItems.map((item) => item.url)
        : [req.url];
    api.downloadArchive(format, ...urls);
  };

  const transferItem = (
    item: ClipItem | ResourceItem,
    from: string,
    dest: string,
    rename: boolean
  ): TransferItem => ({
    from,
    to: dest + encodeURIComponent(item.name),
    name: item.name,
    size: item.size ?? 0,
    isDir: item.isDir ?? false,
    modified: item.modified,
    overwrite: false,
    rename,
  });

  /** Copies or moves `list` into `dest` and shows where it went. */
  const runTransfer = async (
    action: "copy" | "move",
    list: TransferItem[],
    dest: string,
    after: (sent: TransferItem[]) => void
  ) => {
    try {
      const sent = await transfer.run(action, list, dest);
      if (sent !== null && sent.length > 0) after(sent);
    } catch (error) {
      showError(error);
      reload();
    }
  };

  // A copy that kept both versions has another name, so nothing is selected.
  const nameOf = (sent: TransferItem[]) =>
    sent[0].rename ? undefined : sent[0].name;

  // Copy.vue and Move.vue: a copy stays unless the user wants to follow it,
  // a move reloads, as the items left.
  const copyMoveTo = (action: "copy" | "move", dest: string) => {
    setPrompt(null);
    const same = dest === req.url;
    const list = selectedItems.map((item) =>
      transferItem(item, item.url, dest, action === "copy" && same)
    );
    void runTransfer(action, list, dest, (sent) => {
      if (same) {
        reload(nameOf(sent));
      } else if (user?.redirectAfterCopyMove) {
        openFolder(navigate, dest, nameOf(sent));
      } else if (action === "move") {
        reload();
      }
    });
  };

  const paste = () => {
    const clipboard = useClipboardStore.getState();
    if (clipboard.items.length === 0) return;
    const action = clipboard.key === "x" ? "move" : "copy";
    if (action === "move" ? !perm?.rename : !perm?.create) return;
    const same = clipboard.path === req.url;
    // Moving into the folder they are in changes nothing.
    if (action === "move" && same) return;
    const list = clipboard.items.map((item) =>
      transferItem(item, item.from.replace(/\/$/, ""), req.url, same)
    );
    void runTransfer(action, list, req.url, (sent) => {
      if (action === "move") clipboard.reset();
      reload(nameOf(sent));
    });
  };

  const remove = () => {
    setPrompt(null);
    const targets = selectedItems;
    // Select the item that takes the place of the first one deleted.
    const first = Math.min(...targets.map((item) => items.indexOf(item)));
    const remaining = items.filter((item) => !selected.includes(item.index));
    const next = remaining[Math.min(first, remaining.length - 1)]?.name;
    Promise.all(targets.map((item) => api.remove(item.url))).then(
      () => reload(next),
      (error: unknown) => {
        showError(error);
        reload();
      }
    );
  };

  const rename = (name: string) => {
    setPrompt(null);
    if (single === undefined) return;
    const to = req.url + encodeURIComponent(name);
    api.move([{ from: single.url, to }]).then(
      () => reload(name),
      (error: unknown) => {
        showError(error);
        reload();
      }
    );
  };

  const createFolder = (name: string) => {
    setPrompt(null);
    const url = req.url + encodeURIComponent(name) + "/";
    api.post(url).then(() => {
      if (user?.redirectAfterCopyMove) {
        void navigate(url);
      } else {
        reload(name);
      }
    }, showError);
  };

  const sort = async (by: SortColumn) => {
    if (user === null) return;
    try {
      await usersApi.update(
        { id: user.id, sorting: nextSorting(by, req.sorting) },
        ["sorting"]
      );
    } catch (error) {
      showError(error);
      return;
    }
    reload(single?.name);
  };

  const switchView = () => {
    if (user === null) return;
    const data = { id: user.id, viewMode: nextViewMode(viewMode) };
    usersApi.update(data, ["viewMode"]).catch(showError);
    updateUser(data);
  };

  const actions: Action[] = [];
  // The server shares only for users who may also download.
  if (perm?.share && perm.download && selected.length === 1) {
    actions.push({
      id: "share",
      label: t("buttons.share"),
      icon: <ShareIcon />,
      run: () => setPrompt("share"),
    });
  }
  if (perm?.rename && selected.length === 1) {
    actions.push({
      id: "rename",
      label: t("buttons.rename"),
      icon: <DriveFileRenameOutlineIcon />,
      run: () => setPrompt("rename"),
    });
  }
  if (perm?.create && selected.length > 0) {
    actions.push({
      id: "copy",
      label: t("buttons.copyFile"),
      icon: <ContentCopyIcon />,
      run: () => setPrompt("copy"),
    });
  }
  if (perm?.rename && selected.length > 0) {
    actions.push({
      id: "move",
      label: t("buttons.moveFile"),
      icon: <DriveFileMoveIcon />,
      run: () => setPrompt("move"),
    });
  }
  if (perm?.delete && selected.length > 0) {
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
  const newFolder: Action[] = perm?.create
    ? [
        {
          id: "newFolder",
          label: t("sidebar.newFolder"),
          icon: <CreateNewFolderIcon />,
          run: () => setPrompt("newFolder"),
        },
      ]
    : [];
  const folderProperties = (): PropertiesTarget => ({
    items: [req],
    counts: { dirs: req.numDirs, files: req.numFiles },
  });
  // The selection, or the folder when nothing is selected.
  const selectionProperties = (): PropertiesTarget =>
    selectedItems.length > 0 ? { items: selectedItems } : folderProperties();
  const showProperties = (target: PropertiesTarget) => {
    setInspected(target);
    setPrompt("properties");
  };
  const propertiesAction = (target: () => PropertiesTarget): Action => ({
    id: "properties",
    label: t("properties.title"),
    icon: <InfoOutlinedIcon />,
    run: () => showProperties(target()),
  });

  const ViewIcon = viewIcons[nextViewMode(viewMode)];
  const toolbarActions: Action[] = [
    ...actions,
    ...newFolder,
    propertiesAction(selectionProperties),
    {
      id: "switchView",
      label: t("buttons.switchView"),
      icon: <ViewIcon />,
      run: switchView,
    },
  ];

  // Reveal the folder the user came back from.
  useEffect(() => {
    if (preselect === -1) return;
    const row = containerRef.current?.querySelector<HTMLElement>(
      `[data-index="${preselect}"]`
    );
    row?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: "center" });
  }, [preselect]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (sentinel === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLimit((value) => value + PAGE_SIZE);
        }
      },
      { rootMargin: "100% 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [limit, items.length]);

  // The shortcuts of FileListing.vue. The handler changes on every render,
  // so the listener calls the latest one.
  const onShortcut = (event: globalThis.KeyboardEvent) => {
    if (prompt !== null || isForSomethingElse(event.target)) return;
    const key = event.key.toLowerCase();

    if (!event.ctrlKey && !event.metaKey) {
      if (key === "enter" && event.altKey) {
        // Alt+Enter, the Windows shortcut for Properties.
        event.preventDefault();
        showProperties(selectionProperties());
      } else if (key === "escape") {
        setSelected([]);
      } else if (key === "delete" && perm?.delete && selected.length > 0) {
        setPrompt("delete");
      } else if (key === "f2" && perm?.rename && selected.length === 1) {
        event.preventDefault();
        setPrompt("rename");
      }
      return;
    }

    switch (key) {
      case "f":
        if (event.shiftKey) {
          event.preventDefault();
          setPrompt("search");
        }
        break;
      case "c":
      case "x":
        if (selected.length === 0) return;
        useClipboardStore.getState().set({
          key,
          items: selectedItems.map(({ url, name, size, isDir, modified }) => ({
            from: url,
            name,
            size,
            isDir,
            modified,
          })),
          path: req.url,
        });
        break;
      case "v":
        paste();
        break;
      case "a":
        event.preventDefault();
        setSelected(items.map((item) => item.index));
        break;
      case "s":
        event.preventDefault();
        if (perm?.download) download();
        break;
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

  const toggle = (index: number) =>
    setSelected((value) =>
      value.includes(index)
        ? value.filter((i) => i !== index)
        : [...value, index]
    );

  const onItemClick = (event: MouseEvent, item: ResourceItem) => {
    if (
      clickOpens(event, {
        checkboxes,
        singleClick: user?.singleClick === true,
      })
    ) {
      open(item);
      return;
    }
    setSelected(
      clickSelection(
        selected,
        items.map((i) => i.index),
        item.index,
        { toggle: event.ctrlKey || event.metaKey, range: event.shiftKey }
      )
    );
  };

  const onItemKeyDown = (event: KeyboardEvent, item: ResourceItem) => {
    // Alt+Enter is left to the shortcuts, which show the properties.
    if (event.key === "Enter" && !event.altKey) {
      event.preventDefault();
      open(item);
    } else if (event.key === " ") {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        toggle(item.index);
      } else {
        setSelected((value) =>
          value.length === 1 && value[0] === item.index ? [] : [item.index]
        );
      }
    }
  };

  // Dragging rows onto a folder moves them there, or copies them with Ctrl
  // or Cmd, like ListingItem.vue. Drops of files from outside are left to
  // useFileDrop.
  const onItemDragStart = (event: DragEvent, item: ResourceItem) => {
    const indexes = selected.includes(item.index) ? selected : [item.index];
    if (!selected.includes(item.index)) setSelected([item.index]);
    dragged.current = indexes;
    event.dataTransfer.effectAllowed = "copyMove";
    event.dataTransfer.setData(ROW_DRAG, "");
  };

  const dropAction = (event: DragEvent) =>
    event.ctrlKey || event.metaKey ? "copy" : "move";

  const canDropOn = (event: DragEvent, item: ResourceItem) => {
    const indexes = dragged.current;
    if (indexes === null || !item.isDir || indexes.includes(item.index)) {
      return false;
    }
    return dropAction(event) === "copy" ? perm?.create : perm?.rename;
  };

  const onItemDragOver = (event: DragEvent, item: ResourceItem) => {
    if (!canDropOn(event, item)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = dropAction(event);
    setRowDropTarget(item.index);
  };

  const onItemDragLeave = (event: DragEvent, item: ResourceItem) => {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    setRowDropTarget((value) => (value === item.index ? null : value));
  };

  const onItemDrop = (event: DragEvent, folder: ResourceItem) => {
    if (!canDropOn(event, folder)) return;
    event.preventDefault();
    const action = dropAction(event);
    const list = (dragged.current ?? []).map((index) => {
      const item = req.items[index];
      return transferItem(item, item.url, folder.url, false);
    });
    dragged.current = null;
    setRowDropTarget(null);
    void runTransfer(action, list, folder.url, () => reload());
  };

  const onItemDragEnd = () => {
    dragged.current = null;
    setRowDropTarget(null);
  };

  const itemProps = (item: ResourceItem) => ({
    tabIndex: 0,
    "data-index": item.index,
    "aria-selected": selected.includes(item.index),
    draggable: canDrag,
    onClick: (event: MouseEvent) => onItemClick(event, item),
    onKeyDown: (event: KeyboardEvent) => onItemKeyDown(event, item),
    onDragStart: (event: DragEvent) => onItemDragStart(event, item),
    onDragOver: (event: DragEvent) => onItemDragOver(event, item),
    onDragLeave: (event: DragEvent) => onItemDragLeave(event, item),
    onDrop: (event: DragEvent) => onItemDrop(event, item),
    onDragEnd: onItemDragEnd,
  });

  const isDropTarget = (item: ResourceItem) =>
    dropFolder === item.index || rowDropTarget === item.index;

  const itemSx = (item: ResourceItem) => ({
    cursor: "pointer",
    userSelect: "none" as const,
    // While files are dragged, the folder they would go into stands out,
    // as in FileListing.vue.
    opacity: drop.dragging && !isDropTarget(item) ? 0.5 : 1,
  });

  const menuActions = [...actions, ...newFolder];
  const onContextMenu = (event: MouseEvent) => {
    // A row that is not selected yet becomes the selection, and the menu
    // shows its actions once it renders.
    // The menu always has Properties, so it always opens.
    const index = indexOf(event.target);
    if (index !== null && !selected.includes(index)) setSelected([index]);
    event.preventDefault();
    setMenu({
      top: event.clientY,
      left: event.clientX,
      onItem: index !== null,
    });
  };

  const sortLabel = (by: SortColumn, label: string, title: string) => (
    <TableSortLabel
      active={req.sorting?.by === by}
      direction={sortDirection(by, req.sorting)}
      title={title}
      onClick={() => void sort(by)}
    >
      {label}
    </TableSortLabel>
  );

  const sortCell = (by: SortColumn) =>
    req.sorting?.by === by ? sortDirection(by, req.sorting) : false;

  const selectAll = (
    <Checkbox
      size="small"
      checked={items.length > 0 && selected.length === items.length}
      indeterminate={selected.length > 0 && selected.length < items.length}
      onChange={(event) =>
        setSelected(event.target.checked ? items.map((item) => item.index) : [])
      }
      slotProps={{ input: { "aria-label": t("buttons.selectAll") } }}
    />
  );

  const itemCheckbox = (item: ResourceItem) => (
    <Checkbox
      size="small"
      checked={selected.includes(item.index)}
      onClick={(event) => event.stopPropagation()}
      onChange={() => toggle(item.index)}
      tabIndex={-1}
      slotProps={{
        input: { "aria-label": `${t("buttons.select")} ${item.name}` },
      }}
    />
  );

  const dialogs = (
    <>
      {prompt === "delete" && (
        <DeleteDialog
          count={selected.length}
          onConfirm={remove}
          onCancel={() => setPrompt(null)}
        />
      )}
      {prompt === "rename" && single !== undefined && (
        <RenameDialog
          item={single}
          siblings={req.items.map((item) => item.name)}
          onConfirm={rename}
          onCancel={() => setPrompt(null)}
        />
      )}
      {(prompt === "copy" || prompt === "move") && (
        <CopyMoveDialog
          action={prompt}
          items={selectedItems}
          current={req.url}
          onConfirm={(dest) => copyMoveTo(prompt, dest)}
          onCancel={() => setPrompt(null)}
        />
      )}
      {prompt === "download" && (
        <DownloadDialog
          onPick={downloadArchive}
          onCancel={() => setPrompt(null)}
        />
      )}
      {prompt === "share" && single !== undefined && (
        <ShareDialog url={single.url} onClose={() => setPrompt(null)} />
      )}
      {prompt === "search" && (
        <SearchDialog base={req.url} onClose={() => setPrompt(null)} />
      )}
      {prompt === "newFolder" && (
        <NewFolderDialog
          onConfirm={createFolder}
          onCancel={() => setPrompt(null)}
        />
      )}
      {prompt === "properties" && inspected !== null && (
        <PropertiesDialog {...inspected} onClose={() => setPrompt(null)} />
      )}
      <Menu
        open={menu !== null}
        onClose={() => setMenu(null)}
        anchorReference="anchorPosition"
        anchorPosition={menu ?? undefined}
      >
        <ActionMenuItems actions={menuActions} onClose={() => setMenu(null)} />
        {menuActions.length > 0 && <Divider />}
        <ActionMenuItems
          actions={[
            propertiesAction(
              menu?.onItem ? selectionProperties : folderProperties
            ),
          ]}
          onClose={() => setMenu(null)}
        />
      </Menu>
      {upload.dialog}
      {transfer.dialog}
      {drop.dragging && (
        <Paper
          elevation={6}
          sx={{
            position: "fixed",
            left: "50%",
            bottom: 24,
            transform: "translateX(-50%)",
            px: 2,
            py: 1,
            pointerEvents: "none",
            bgcolor: "primary.main",
            color: "primary.contrastText",
          }}
        >
          {dropFolder === null
            ? t("upload.dropHere")
            : `${t("upload.dropHere")}: ${req.items[dropFolder].name}`}
        </Paper>
      )}
    </>
  );

  const toolbar = (
    <ListingActions
      actions={toolbarActions}
      pinned={
        <>
          <Tooltip title={t("buttons.search")}>
            <IconButton
              aria-label={t("buttons.search")}
              onClick={() => setPrompt("search")}
            >
              <SearchIcon />
            </IconButton>
          </Tooltip>
          {canUpload && (
            <UploadButton onFiles={(files) => upload.start(files, req.url)} />
          )}
        </>
      }
    />
  );

  if (items.length === 0) {
    return (
      <>
        {toolbar}
        <Box
          component="h2"
          onContextMenu={onContextMenu}
          sx={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 2,
            mt: 8,
            px: 2,
            color: "text.secondary",
          }}
        >
          <SentimentDissatisfiedIcon sx={{ fontSize: 64 }} />
          <Typography variant="h5" component="span">
            {t("files.lonely")}
          </Typography>
        </Box>
        {dialogs}
      </>
    );
  }

  const nameTitle = t("files.sortByName");
  const sizeTitle = t("files.sortBySize");
  const modifiedTitle = t("files.sortByLastModified");

  const list = (
    <Table stickyHeader size="small" aria-label={t("files.files")}>
      <TableHead>
        <TableRow sx={{ "& th": { whiteSpace: "nowrap", top: belowToolbar } }}>
          {checkboxes && <TableCell padding="checkbox">{selectAll}</TableCell>}
          <TableCell sortDirection={sortCell("name")}>
            {sortLabel("name", t("files.name"), nameTitle)}
          </TableCell>
          <TableCell
            align="right"
            sortDirection={sortCell("size")}
            sx={{ width: "8em" }}
          >
            {sortLabel("size", t("files.size"), sizeTitle)}
          </TableCell>
          <TableCell
            sortDirection={sortCell("modified")}
            sx={{ width: "12em", ...hideOnPhone }}
          >
            {sortLabel("modified", t("files.lastModified"), modifiedTitle)}
          </TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {visible.map((item) => (
          <TableRow
            key={item.name}
            hover
            selected={selected.includes(item.index) || isDropTarget(item)}
            {...itemProps(item)}
            sx={itemSx(item)}
          >
            {checkboxes && (
              <TableCell padding="checkbox">{itemCheckbox(item)}</TableCell>
            )}
            <TableCell sx={{ maxWidth: 0, width: "100%" }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <FileIcon
                  item={item}
                  fontSize="small"
                  color={item.isDir ? "primary" : "action"}
                />
                <Typography variant="body2" noWrap title={item.name}>
                  {item.name}
                </Typography>
              </Box>
            </TableCell>
            <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
              {humanSize(item)}
            </TableCell>
            <TableCell sx={{ whiteSpace: "nowrap", ...hideOnPhone }}>
              <time dateTime={item.modified} title={fullTime(item.modified)}>
                {humanTime(item.modified, user?.dateFormat === true)}
              </time>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );

  const gallery = viewMode === "mosaic gallery";
  // Thumbnails need the download permission, without which the preview
  // handler answers 202 with nothing.
  const thumbs = enableThumbs && perm?.download === true;
  const visual = (item: ResourceItem) => {
    const icon = (
      <FileIcon
        item={item}
        color={item.isDir ? "primary" : "action"}
        sx={{ fontSize: gallery ? 72 : 40 }}
      />
    );
    const shown =
      thumbs && !item.isDir && item.type === "image" ? (
        <Thumbnail
          item={item}
          fallback={icon}
          sx={
            gallery
              ? { width: "100%", height: "100%" }
              : { width: 40, height: 40 }
          }
        />
      ) : (
        icon
      );
    // A gallery tile is a square picture over the name.
    return gallery ? (
      <Box
        sx={{
          width: "100%",
          aspectRatio: "1",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {shown}
      </Box>
    ) : (
      shown
    );
  };
  const grid = (
    <>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 2,
          px: 1,
          py: 0.5,
          borderBottom: 1,
          borderColor: "divider",
          position: "sticky",
          top: belowToolbar,
          zIndex: 2,
          bgcolor: "background.default",
        }}
      >
        {checkboxes && selectAll}
        <Typography variant="body2" component="span">
          {sortLabel("name", t("files.name"), nameTitle)}
        </Typography>
        <Typography variant="body2" component="span">
          {sortLabel("size", t("files.size"), sizeTitle)}
        </Typography>
        <Typography variant="body2" component="span">
          {sortLabel("modified", t("files.lastModified"), modifiedTitle)}
        </Typography>
      </Box>
      <Box
        role="listbox"
        aria-label={t("files.files")}
        aria-multiselectable
        sx={{
          display: "grid",
          gridTemplateColumns: gallery
            ? "repeat(auto-fill, minmax(140px, 1fr))"
            : "repeat(auto-fill, minmax(240px, 1fr))",
          gap: 1,
          p: 1,
        }}
      >
        {visible.map((item) => {
          const isSelected = selected.includes(item.index);
          return (
            <Paper
              key={item.name}
              role="option"
              variant="outlined"
              {...itemProps(item)}
              sx={{
                ...itemSx(item),
                position: "relative",
                display: "flex",
                flexDirection: gallery ? "column" : "row",
                alignItems: "center",
                gap: 1.5,
                p: 1.5,
                minWidth: 0,
                outlineOffset: -2,
                ...((isSelected || isDropTarget(item)) && {
                  bgcolor: "action.selected",
                  borderColor: "primary.main",
                }),
                "&:hover": { bgcolor: "action.hover" },
              }}
            >
              {checkboxes && (
                <Box
                  sx={{
                    position: gallery ? "absolute" : "static",
                    top: 0,
                    left: 0,
                    zIndex: 1,
                  }}
                >
                  {itemCheckbox(item)}
                </Box>
              )}
              {visual(item)}
              <Box
                sx={{
                  minWidth: 0,
                  maxWidth: "100%",
                  textAlign: gallery ? "center" : "left",
                }}
              >
                <Typography variant="body2" noWrap title={item.name}>
                  {item.name}
                </Typography>
                {!gallery && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    component="p"
                    noWrap
                  >
                    {humanSize(item)} &middot;{" "}
                    <time
                      dateTime={item.modified}
                      title={fullTime(item.modified)}
                    >
                      {humanTime(item.modified, user?.dateFormat === true)}
                    </time>
                  </Typography>
                )}
              </Box>
            </Paper>
          );
        })}
      </Box>
    </>
  );

  return (
    <>
      {toolbar}
      <Box
        ref={containerRef}
        sx={{ pb: 4, minHeight: "60vh" }}
        onContextMenu={onContextMenu}
        onClick={(event) => {
          // A click outside the rows clears the selection.
          if (event.target === event.currentTarget) setSelected([]);
        }}
      >
        {viewMode === "list" ? list : grid}
        {limit < items.length && <div ref={sentinelRef} />}
      </Box>
      {dialogs}
    </>
  );
}
