import { pdfjsLib, documentParameters, imagesURL, startWorker } from "./pdfjs";
import {
  EventBus,
  FindState,
  LinkTarget,
  PDFFindController,
  PDFLinkService,
  PDFViewer,
} from "pdfjs-dist/web/pdf_viewer.mjs";
import "pdfjs-dist/web/pdf_viewer.css";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type TouchEvent,
} from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import LinearProgress from "@mui/material/LinearProgress";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Select from "@mui/material/Select";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CloseIcon from "@mui/icons-material/Close";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import KeyboardArrowUpIcon from "@mui/icons-material/KeyboardArrowUp";
import NavigateBeforeIcon from "@mui/icons-material/NavigateBefore";
import NavigateNextIcon from "@mui/icons-material/NavigateNext";
import SearchIcon from "@mui/icons-material/Search";
import ZoomInIcon from "@mui/icons-material/ZoomIn";
import ZoomOutIcon from "@mui/icons-material/ZoomOut";
import { useTranslation } from "react-i18next";
import FilesLoading from "@/components/files/FilesLoading";
import type { ViewerProps } from "@/viewers/types";
import { isForSomethingElse, isPlainKey } from "@/views/files/keys";

/** The zoom presets of the menu, as PDFViewer's `currentScaleValue`. */
const PRESETS = ["auto", "page-fit", "page-width"] as const;
/** The zoom levels of the menu. */
const LEVELS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
/** How long a pinch or a Ctrl+wheel waits before it renders the pages
 *  sharp again, as the pdf.js viewer does. */
const ZOOM_DELAY = 400;

interface Find {
  state: number | null;
  current: number;
  total: number;
}

// The viewer's setters, outside the component, where the React compiler
// does not take them for a change to a value it rendered.
function showPage(viewer: PDFViewer, page: number) {
  viewer.currentPageNumber = page;
}
function setScaleValue(viewer: PDFViewer, value: string) {
  viewer.currentScaleValue = value;
}

/** A button of the toolbars, with its label as a tooltip. */
function ToolButton({
  label,
  icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <Tooltip title={label}>
      <span>
        <IconButton
          size="small"
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
        >
          {icon}
        </IconButton>
      </span>
    </Tooltip>
  );
}

interface Pdf {
  viewer: PDFViewer;
  eventBus: EventBus;
}

/**
 * PDF documents in pdf.js, for a browser without a viewer of its own: the
 * pages in a scrolling column that renders the visible ones, with their text
 * layer for selection and their links, page navigation, zoom (the menu, the
 * buttons, a pinch, Ctrl+wheel, and + - 0), and find (Ctrl+F, Enter and
 * Shift+Enter, F3). n and j, p and k move a page.
 *
 * The document is read with Range requests from the inline URL, in a worker.
 * Its JavaScript never runs, its links to other sites open in a new tab, and
 * a protected one asks for its password.
 */
export default function PdfJsViewer({ file, onFail }: ViewerProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<Pdf | null>(null);
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [scale, setScale] = useState<{ value: string; scale: number }>({
    value: "auto",
    scale: 1,
  });
  const [progress, setProgress] = useState<number | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [find, setFind] = useState<Find>({ state: null, current: 0, total: 0 });
  const findInput = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState<{ wrong: boolean } | null>(null);
  const passwordCallback = useRef<((password: string) => void) | null>(null);

  const latest = useRef({ onFail });
  useEffect(() => {
    latest.current = { onFail };
  });

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    const controller = new AbortController();
    const { signal } = controller;

    const eventBus = new EventBus();
    const linkService = new PDFLinkService({
      eventBus,
      externalLinkTarget: LinkTarget.BLANK,
    });
    const findController = new PDFFindController({ eventBus, linkService });
    const options = {
      container,
      eventBus,
      linkService,
      findController,
      imageResourcesPath: imagesURL(),
      // Links and the other annotations, but no form fields to type into:
      // nothing can save them.
      annotationMode: pdfjsLib.AnnotationMode.ENABLE,
      // Stops its resize observer and its pages' listeners; missing from
      // the package's types.
      abortSignal: signal,
    };
    const viewer = new PDFViewer(options);
    linkService.setViewer(viewer);
    pdfRef.current = { viewer, eventBus };

    eventBus.on("pagesinit", () => {
      viewer.currentScaleValue = "auto";
    });
    eventBus.on("pagechanging", ({ pageNumber }: { pageNumber: number }) => {
      setPage(pageNumber);
      setPageInput(String(pageNumber));
    });
    eventBus.on(
      "scalechanging",
      ({ scale, presetValue }: { scale: number; presetValue?: string }) =>
        setScale({ value: presetValue ?? String(scale), scale })
    );
    eventBus.on(
      "updatefindcontrolstate",
      ({
        state,
        matchesCount,
      }: {
        state: number;
        matchesCount?: { current: number; total: number };
      }) =>
        setFind((old) => ({
          state,
          current: matchesCount?.current ?? old.current,
          total: matchesCount?.total ?? old.total,
        }))
    );
    eventBus.on(
      "updatefindmatchescount",
      ({
        matchesCount,
      }: {
        matchesCount: { current: number; total: number };
      }) => setFind((old) => ({ ...old, ...matchesCount }))
    );

    // Two fingers zoom around their midpoint and pan, as in the pdf.js
    // viewer; one finger scrolls.
    new pdfjsLib.TouchManager({
      container,
      onPinching: (
        origin: [number, number],
        previous: number,
        distance: number,
        dx: number,
        dy: number
      ) =>
        viewer.updateScale({
          drawingDelay: ZOOM_DELAY,
          scaleFactor: distance / previous,
          origin,
          pan: [dx, dy],
        }),
      onPanning: (dx: number, dy: number) => viewer.panBy(dx, dy),
      signal,
    });
    container.addEventListener(
      "wheel",
      (event) => {
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        // A touchpad pinch arrives as a Ctrl+wheel too.
        const pixels =
          event.deltaMode === WheelEvent.DOM_DELTA_LINE
            ? event.deltaY * 16
            : event.deltaY;
        viewer.updateScale({
          drawingDelay: ZOOM_DELAY,
          scaleFactor: Math.exp(-Math.max(-100, Math.min(100, pixels)) / 100),
          origin: [event.clientX, event.clientY],
        });
      },
      { passive: false, signal }
    );

    startWorker();
    const task = pdfjsLib.getDocument(documentParameters(file.inlineURL));
    task.onPassword = (update: (password: string) => void, reason: number) => {
      passwordCallback.current = update;
      setPassword({
        wrong: reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD,
      });
    };
    task.onProgress = ({ loaded, total }: { loaded: number; total: number }) =>
      setProgress(total > 0 ? Math.min(1, loaded / total) : null);
    task.promise.then(
      (document) => {
        if (signal.aborted) return;
        viewer.setDocument(document);
        linkService.setDocument(document);
        setPages(document.numPages);
      },
      (error: unknown) => {
        if (!signal.aborted) latest.current.onFail(error);
      }
    );

    return () => {
      controller.abort();
      pdfRef.current = null;
      passwordCallback.current = null;
      viewer.setDocument(null);
      linkService.setDocument(null);
      void task.destroy();
    };
  }, [file.inlineURL]);

  const search = (type: "" | "again", previous = false, text = query) => {
    pdfRef.current?.eventBus.dispatch("find", {
      source: null,
      type,
      query: text,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: previous,
      matchDiacritics: false,
    });
  };

  const openFind = () => {
    setFindOpen(true);
    // The field exists once the bar is shown.
    requestAnimationFrame(() => {
      findInput.current?.focus();
      findInput.current?.select();
    });
  };

  const closeFind = () => {
    setFindOpen(false);
    setFind({ state: null, current: 0, total: 0 });
    pdfRef.current?.eventBus.dispatch("findbarclose", { source: null });
  };

  const goTo = (target: number) => {
    const viewer = pdfRef.current?.viewer;
    if (viewer !== undefined && pages > 0) {
      showPage(viewer, Math.max(1, Math.min(pages, target)));
    }
  };

  const zoom = (steps: number) => {
    const viewer = pdfRef.current?.viewer;
    if (viewer === undefined) return;
    if (steps > 0) viewer.increaseScale();
    else viewer.decreaseScale();
  };

  const setZoom = (value: string) => {
    const viewer = pdfRef.current?.viewer;
    if (viewer !== undefined) setScaleValue(viewer, value);
  };

  // Keys for the whole page, where nothing else takes them.
  const onKey = (event: globalThis.KeyboardEvent) => {
    if (event.defaultPrevented || password !== null) return;
    const findKey =
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      event.key.toLowerCase() === "f";
    if (findKey) {
      event.preventDefault();
      openFind();
      return;
    }
    if (
      event.key === "F3" ||
      ((event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "g")
    ) {
      if (query === "") return;
      event.preventDefault();
      search("again", event.shiftKey);
      return;
    }
    if (!isPlainKey(event) || isForSomethingElse(event.target)) return;
    switch (event.key) {
      case "+":
      case "=":
        zoom(1);
        break;
      case "-":
        zoom(-1);
        break;
      case "0":
        setZoom("auto");
        break;
      case "n":
      case "j":
        goTo(page + 1);
        break;
      case "p":
      case "k":
        goTo(page - 1);
        break;
      default:
        return;
    }
    event.preventDefault();
  };
  const keyRef = useRef(onKey);
  useEffect(() => {
    keyRef.current = onKey;
  });
  useEffect(() => {
    const listener = (event: globalThis.KeyboardEvent) => keyRef.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const onFindKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      search("again", event.shiftKey);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeFind();
    }
  };

  // A swipe moves to the next file only while the pages fit the width, and
  // never with two fingers: those touches scroll, pan, or zoom the pages.
  const keepTouches = (event: TouchEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (
      event.touches.length > 1 ||
      (container !== null && container.scrollWidth > container.clientWidth + 1)
    ) {
      event.stopPropagation();
    }
  };

  const submitPassword = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("password");
    const update = passwordCallback.current;
    setPassword(null);
    update?.(typeof value === "string" ? value : "");
  };

  const percent = `${Math.round(scale.scale * 100)}%`;
  const isPreset = (PRESETS as readonly string[]).includes(scale.value);
  const isLevel = LEVELS.some((level) => String(level) === scale.value);
  const findStatus =
    find.state === FindState.NOT_FOUND
      ? t("pdf.notFound")
      : find.total > 0
        ? t("pdf.matchCount", { current: find.current, total: find.total })
        : "";

  return (
    <Box
      sx={{
        alignSelf: "stretch",
        width: "100%",
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <Paper
        square
        elevation={0}
        sx={{
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          justifyContent: "center",
          columnGap: 1,
          px: 1,
          py: 0.5,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center" }}>
          <ToolButton
            label={t("pdf.previousPage")}
            icon={<NavigateBeforeIcon />}
            onClick={() => goTo(page - 1)}
            disabled={pages === 0 || page <= 1}
          />
          <InputBase
            value={pageInput}
            onChange={(event) => setPageInput(event.target.value)}
            onFocus={(event) => event.target.select()}
            onBlur={() => setPageInput(String(page))}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              const target = Number.parseInt(pageInput, 10);
              if (Number.isFinite(target)) goTo(target);
              else setPageInput(String(page));
            }}
            disabled={pages === 0}
            inputProps={{
              "aria-label": t("pdf.page"),
              inputMode: "numeric",
              size: Math.max(2, String(pages).length),
              style: { textAlign: "right", padding: "2px 4px" },
            }}
          />
          <Typography variant="body2" sx={{ whiteSpace: "nowrap" }}>
            {t("pdf.ofPages", { count: pages })}
          </Typography>
          <ToolButton
            label={t("pdf.nextPage")}
            icon={<NavigateNextIcon />}
            onClick={() => goTo(page + 1)}
            disabled={pages === 0 || page >= pages}
          />
        </Box>
        <Divider orientation="vertical" flexItem />
        <Box sx={{ display: "flex", alignItems: "center" }}>
          <ToolButton
            label={t("buttons.zoomOut")}
            icon={<ZoomOutIcon />}
            onClick={() => zoom(-1)}
            disabled={pages === 0}
          />
          <Select
            size="small"
            variant="standard"
            disableUnderline
            value={scale.value}
            onChange={(event) => setZoom(event.target.value)}
            disabled={pages === 0}
            inputProps={{ "aria-label": t("pdf.zoom") }}
            sx={{ minWidth: "6rem", fontSize: "body2.fontSize" }}
          >
            <MenuItem value="auto">{t("pdf.zoomAuto")}</MenuItem>
            <MenuItem value="page-fit">{t("pdf.zoomPageFit")}</MenuItem>
            <MenuItem value="page-width">{t("pdf.zoomPageWidth")}</MenuItem>
            {LEVELS.map((level) => (
              <MenuItem key={level} value={String(level)}>
                {Math.round(level * 100)}%
              </MenuItem>
            ))}
            {!isPreset && !isLevel && (
              <MenuItem value={scale.value} sx={{ display: "none" }}>
                {percent}
              </MenuItem>
            )}
          </Select>
          <ToolButton
            label={t("buttons.zoomIn")}
            icon={<ZoomInIcon />}
            onClick={() => zoom(1)}
            disabled={pages === 0}
          />
        </Box>
        <Divider orientation="vertical" flexItem />
        <ToolButton
          label={t("pdf.find")}
          icon={<SearchIcon />}
          onClick={() => (findOpen ? closeFind() : openFind())}
          disabled={pages === 0}
        />
      </Paper>
      {findOpen && (
        <Paper
          square
          elevation={0}
          role="search"
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.5,
            px: 1,
            py: 0.5,
            borderBottom: 1,
            borderColor: "divider",
          }}
        >
          <InputBase
            inputRef={findInput}
            value={query}
            placeholder={t("pdf.find")}
            onChange={(event) => {
              setQuery(event.target.value);
              search("", false, event.target.value);
            }}
            onKeyDown={onFindKey}
            inputProps={{ "aria-label": t("pdf.find"), type: "search" }}
            sx={{ flex: 1, minWidth: 0, px: 1 }}
          />
          <Typography
            variant="body2"
            color={
              find.state === FindState.NOT_FOUND ? "error" : "text.secondary"
            }
            role="status"
            sx={{ whiteSpace: "nowrap" }}
          >
            {findStatus}
          </Typography>
          <ToolButton
            label={t("pdf.findPrevious")}
            icon={<KeyboardArrowUpIcon />}
            onClick={() => search("again", true)}
            disabled={query === ""}
          />
          <ToolButton
            label={t("pdf.findNext")}
            icon={<KeyboardArrowDownIcon />}
            onClick={() => search("again")}
            disabled={query === ""}
          />
          <ToolButton
            label={t("buttons.close")}
            icon={<CloseIcon />}
            onClick={closeFind}
            disabled={false}
          />
        </Paper>
      )}
      <Box sx={{ position: "relative", flex: 1, minHeight: 0 }}>
        {pages === 0 && progress !== null && (
          <LinearProgress
            variant="determinate"
            value={progress * 100}
            sx={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 1 }}
          />
        )}
        {pages === 0 && password === null && (
          <Box sx={{ position: "absolute", inset: 0 }}>
            <FilesLoading />
          </Box>
        )}
        {/* PDFViewer wants an absolutely positioned container around the
            element it fills with the pages. */}
        <Box
          ref={containerRef}
          data-player=""
          tabIndex={0}
          aria-label={file.resource.name}
          role="document"
          onTouchStart={keepTouches}
          onTouchEnd={keepTouches}
          sx={{
            position: "absolute",
            inset: 0,
            overflow: "auto",
            bgcolor: "action.hover",
            touchAction: "pan-x pan-y",
            outline: "none",
          }}
        >
          <div className="pdfViewer" />
        </Box>
      </Box>
      <Dialog
        open={password !== null}
        onClose={() => {
          setPassword(null);
          onFail(new Error("The PDF is protected"));
        }}
      >
        <form onSubmit={submitPassword}>
          <DialogContent>
            <DialogContentText sx={{ mb: 2 }}>
              {password?.wrong
                ? t("pdf.wrongPassword")
                : t("pdf.passwordPrompt")}
            </DialogContentText>
            <TextField
              name="password"
              type="password"
              autoComplete="current-password"
              label={t("login.password")}
              autoFocus
              fullWidth
              error={password?.wrong}
            />
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => {
                setPassword(null);
                onFail(new Error("The PDF is protected"));
              }}
            >
              {t("buttons.cancel")}
            </Button>
            <Button type="submit" variant="contained">
              {t("buttons.ok")}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </Box>
  );
}
