import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import SentimentDissatisfiedIcon from "@mui/icons-material/SentimentDissatisfied";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { files as api } from "@/api";
import { ToolbarActions } from "@/components/files/FilesToolbar";
import FileIcon from "@/components/files/FileIcon";
import UploadButton from "@/components/files/UploadButton";
import { fullTime, humanSize, humanTime } from "@/components/files/format";
import { useAuthStore } from "@/stores/auth";
import { showError } from "@/stores/notifications";
import { inputFiles, scanFiles } from "@/utils/upload";
import { useFileDrop } from "@/views/files/useFileDrop";
import { useUpload } from "@/views/files/useUpload";

/** How many rows render at first, and how many more each time the end shows. */
export const PAGE_SIZE = 100;

/** Folders first, then files, each in the order the server sorted them. */
function orderItems(items: ResourceItem[]): ResourceItem[] {
  return [
    ...items.filter((item) => item.isDir),
    ...items.filter((item) => !item.isDir),
  ];
}

const hideOnPhone = { display: { xs: "none", sm: "table-cell" } };

export default function FileListing({
  req,
  preselect,
}: {
  req: Resource;
  preselect: number;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const items = useMemo(() => orderItems(req.items), [req.items]);
  const [selected, setSelected] = useState<number[]>(
    preselect === -1 ? [] : [preselect]
  );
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
  const tableRef = useRef<HTMLTableElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const visible = items.slice(0, limit);
  const single = selected.length === 1 ? req.items[selected[0]] : undefined;
  const canDownload =
    user?.perm.download === true && single !== undefined && !single.isDir;
  const canUpload = user?.perm.create === true;
  const upload = useUpload();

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
    if (single === undefined) return;
    api.download(single.url, single.name).catch(showError);
  };

  // Reveal the folder the user came back from.
  useEffect(() => {
    if (preselect === -1) return;
    const row = tableRef.current?.querySelector<HTMLElement>(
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

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setSelected([]);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const onRowClick = (event: MouseEvent, item: ResourceItem) => {
    // detail counts the clicks or taps in a row, so a double tap opens on
    // touch screens too.
    const modified = event.ctrlKey || event.metaKey || event.shiftKey;
    if (event.detail > 1 || (user?.singleClick && !modified)) {
      open(item);
      return;
    }
    setSelected([item.index]);
  };

  const onRowKeyDown = (event: KeyboardEvent, item: ResourceItem) => {
    if (event.key === "Enter") {
      event.preventDefault();
      open(item);
    } else if (event.key === " ") {
      event.preventDefault();
      setSelected((value) =>
        value.length === 1 && value[0] === item.index ? [] : [item.index]
      );
    }
  };

  const actions = (canUpload || canDownload) && (
    <ToolbarActions>
      {canUpload && (
        <UploadButton onFiles={(files) => upload.start(files, req.url)} />
      )}
      {canDownload && (
        <Tooltip title={t("buttons.download")}>
          <IconButton aria-label={t("buttons.download")} onClick={download}>
            <FileDownloadIcon />
          </IconButton>
        </Tooltip>
      )}
    </ToolbarActions>
  );

  const overlays = (
    <>
      {upload.dialog}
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

  if (items.length === 0) {
    return (
      <>
        {actions}
        <Box
          component="h2"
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
        {overlays}
      </>
    );
  }

  return (
    <>
      {actions}
      <Box
        sx={{ pb: 4 }}
        onClick={(event) => {
          // A click outside the rows clears the selection.
          if (event.target === event.currentTarget) setSelected([]);
        }}
      >
        <Table ref={tableRef} size="small" aria-label={t("files.files")}>
          <TableHead>
            <TableRow sx={{ "& th": { whiteSpace: "nowrap" } }}>
              <TableCell>{t("files.name")}</TableCell>
              <TableCell align="right" sx={{ width: "8em" }}>
                {t("files.size")}
              </TableCell>
              <TableCell sx={{ width: "12em", ...hideOnPhone }}>
                {t("files.lastModified")}
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {visible.map((item) => {
              const isSelected = selected.includes(item.index);
              const isDropTarget = dropFolder === item.index;
              return (
                <TableRow
                  key={item.name}
                  hover
                  selected={isSelected || isDropTarget}
                  aria-selected={isSelected}
                  tabIndex={0}
                  data-index={item.index}
                  onClick={(event) => onRowClick(event, item)}
                  onKeyDown={(event) => onRowKeyDown(event, item)}
                  sx={{
                    cursor: "pointer",
                    userSelect: "none",
                    // While files are dragged, the folder they would go
                    // into stands out, as in FileListing.vue.
                    opacity: drop.dragging && !isDropTarget ? 0.5 : 1,
                  }}
                >
                  <TableCell sx={{ maxWidth: 0, width: "100%" }}>
                    <Box
                      sx={{ display: "flex", alignItems: "center", gap: 1.5 }}
                    >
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
                    <time
                      dateTime={item.modified}
                      title={fullTime(item.modified)}
                    >
                      {humanTime(item.modified, user?.dateFormat === true)}
                    </time>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {limit < items.length && <div ref={sentinelRef} />}
      </Box>
      {overlays}
    </>
  );
}
