import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type TouchEvent,
} from "react";
import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import FitScreenIcon from "@mui/icons-material/FitScreen";
import HdIcon from "@mui/icons-material/Hd";
import PauseIcon from "@mui/icons-material/Pause";
import PhotoSizeSelectLargeIcon from "@mui/icons-material/PhotoSizeSelectLarge";
import RotateLeftIcon from "@mui/icons-material/RotateLeft";
import RotateRightIcon from "@mui/icons-material/RotateRight";
import SlideshowIcon from "@mui/icons-material/Slideshow";
import ZoomInIcon from "@mui/icons-material/ZoomIn";
import ZoomOutIcon from "@mui/icons-material/ZoomOut";
import { useTranslation } from "react-i18next";
import FilesLoading from "@/components/files/FilesLoading";
import { resizePreview } from "@/utils/constants";
import { fetchContent } from "@/viewers/content";
import type { ViewerFile, ViewerProps } from "@/viewers/types";
import { isForSomethingElse, isPlainKey } from "@/views/files/keys";
import {
  initialView,
  panBy,
  rotate,
  shownScale,
  toggleZoom,
  zoomBy,
  zoomTo,
  ZOOM_STEP,
  type Point,
  type Size,
  type View,
} from "./view";

/** Decoded with utif, because browsers (except Safari for TIFF) do not. */
const TIFF = new Set([".tif", ".tiff", ".dng", ".cr2", ".nef"]);

/**
 * What the preview handler resizes: the formats of img.FormatFromExtension
 * except GIF, which it serves as it is, like every other format.
 */
const RESIZED = new Set([".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff"]);

/** How long a slideshow shows each image once it has loaded. */
export const SLIDE_INTERVAL = 5000;

/** Two taps closer than this, in time and in pixels, are a double tap. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_DISTANCE = 30;

// Whether the user asked for the full size, which, like `fullSize` in
// Preview.vue, holds for the next images too.
let preferFull = false;

const extensionOf = (file: ViewerFile) => file.resource.extension.toLowerCase();

/** Whether the server makes a reduced copy of the file for the preview. */
function hasReduced(file: ViewerFile): boolean {
  return (
    resizePreview &&
    file.previewURL !== undefined &&
    RESIZED.has(extensionOf(file))
  );
}

/** The URL the image is shown from, the reduced copy or the file itself. */
function sourceOf(file: ViewerFile, full: boolean): string {
  return !full && hasReduced(file) ? file.previewURL!("big") : file.inlineURL;
}

/**
 * The URL an <img> shows `src` from: `src` itself, or for the TIFF family a
 * PNG decoded from it with utif in a blob URL, which holds only pixels. utif
 * loads with the first such file.
 */
function useDisplayURL(src: string, tiff: boolean) {
  const [decoded, setDecoded] = useState<{
    src: string;
    url?: string;
    error?: unknown;
  } | null>(null);

  useEffect(() => {
    if (!tiff) return;
    const controller = new AbortController();
    let url: string | undefined;
    (async () => {
      const res = await fetchContent(src, { signal: controller.signal });
      const buffer = await res.arrayBuffer();
      const { decodeTiff } = await import("./tiff");
      const blob = await decodeTiff(buffer);
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setDecoded({ src, url });
    })().catch((error: unknown) => {
      if (!controller.signal.aborted) setDecoded({ src, error });
    });
    return () => {
      controller.abort();
      if (url !== undefined) URL.revokeObjectURL(url);
    };
  }, [src, tiff]);

  if (!tiff) return { url: src, error: undefined };
  const current = decoded?.src === src ? decoded : null;
  return { url: current?.url, error: current?.error };
}

/** The size of an element, followed as it changes. */
function useSize(element: HTMLElement | null): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (element === null) return;
    const measure = () =>
      setSize((old) =>
        old.width === element.clientWidth && old.height === element.clientHeight
          ? old
          : { width: element.clientWidth, height: element.clientHeight }
      );
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return size;
}

/**
 * The size of the image in pixels of the file. A reduced copy is scaled up
 * by the resolution the server measured on the file; the longer sides are
 * compared, because the copy is turned upright by its EXIF orientation. An
 * image without a size of its own (an SVG without width and height) takes
 * the stage's.
 */
function imageSize(
  natural: Size,
  file: ViewerFile,
  reduced: boolean,
  stage: Size
): Size {
  if (natural.width <= 0 || natural.height <= 0) return stage;
  const resolution = file.resource.resolution;
  if (!reduced || resolution === undefined) return natural;
  const ratio =
    Math.max(resolution.width, resolution.height) /
    Math.max(natural.width, natural.height);
  return ratio > 1
    ? { width: natural.width * ratio, height: natural.height * ratio }
    : natural;
}

/**
 * Images: whatever the browser decodes, and the TIFF family through utif.
 * With ResizePreview, the reduced copy from /api/preview/big comes first and
 * the full size on demand, as in Preview.vue. The view zooms with the wheel,
 * a pinch, a double click or tap and the buttons, pans by dragging, and
 * turns by quarters.
 */
export default function ImageViewer({ file, onFail, siblings }: ViewerProps) {
  const { t } = useTranslation();
  const tiff = TIFF.has(extensionOf(file));
  const reducible = hasReduced(file);
  const [full, setFull] = useState(preferFull);
  // The reduced copy failed (the server could not resize the file), so the
  // file itself is shown instead.
  const [reducedFailed, setReducedFailed] = useState(false);
  const showFull = !reducible || full || reducedFailed;
  const src = sourceOf(file, showFull);
  const display = useDisplayURL(src, tiff);
  // The last URL that showed, which stays on screen while the next loads.
  const [natural, setNatural] = useState<{
    url: string;
    size: Size;
    /** Whether it is the reduced copy. */
    reduced: boolean;
  } | null>(null);
  const loaded = display.url !== undefined && natural?.url === display.url;
  const shownURL = display.url ?? natural?.url;

  const [stageElement, setStageElement] = useState<HTMLDivElement | null>(null);
  const stage = useSize(stageElement);
  const image =
    natural === null
      ? null
      : imageSize(natural.size, file, natural.reduced, stage);
  const [view, setView] = useState<View>(initialView);
  const scale = image === null ? 1 : shownScale(view, stage, image);

  const fail = (error?: unknown) => {
    if (!showFull) setReducedFailed(true);
    else onFail(error);
  };
  const failRef = useRef(fail);
  useEffect(() => {
    failRef.current = fail;
  });
  useEffect(() => {
    if (display.error !== undefined) failRef.current(display.error);
  }, [display.error]);

  const apply = (change: (view: View, stage: Size, image: Size) => View) => {
    if (image !== null) setView((old) => change(old, stage, image));
  };

  /** A client position relative to the stage's center. */
  const toStage = (clientX: number, clientY: number): Point => {
    const rect = stageElement?.getBoundingClientRect();
    if (rect === undefined) return { x: 0, y: 0 };
    return {
      x: clientX - rect.left - rect.width / 2,
      y: clientY - rect.top - rect.height / 2,
    };
  };

  const showFullSize = (on: boolean) => {
    preferFull = on;
    setFull(on);
  };
  const actualSize = () => {
    if (!showFull) showFullSize(true);
    apply((old, stage, image) => zoomTo(old, stage, image, 1));
  };

  // Pointers: one drags a zoomed image, two pinch, and two quick taps zoom.
  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{ distance: number; mid: Point } | null>(null);
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);
  const moved = useRef(false);
  const lastPointerType = useRef("");

  const pinchOf = () => {
    const [a, b] = [...pointers.current.values()];
    return {
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  };

  const onPointerDown = (event: PointerEvent) => {
    lastPointerType.current = event.pointerType;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (pointers.current.size === 0) moved.current = false;
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    if (pointers.current.size === 2) {
      pinch.current = pinchOf();
      moved.current = true;
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    const old = pointers.current.get(event.pointerId);
    if (old === undefined) return;
    const point = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, point);
    if (pinch.current !== null && pointers.current.size === 2) {
      const before = pinch.current;
      const now = pinchOf();
      pinch.current = now;
      const at = toStage(now.mid.x, now.mid.y);
      apply((view, stage, image) =>
        panBy(
          zoomBy(view, stage, image, now.distance / before.distance, at),
          stage,
          image,
          now.mid.x - before.mid.x,
          now.mid.y - before.mid.y
        )
      );
    } else if (pointers.current.size === 1 && view.scale !== null) {
      if (Math.hypot(point.x - old.x, point.y - old.y) > 0) {
        moved.current = true;
      }
      apply((view, stage, image) =>
        panBy(view, stage, image, point.x - old.x, point.y - old.y)
      );
    }
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!pointers.current.delete(event.pointerId)) return;
    if (pointers.current.size < 2) pinch.current = null;
    if (event.pointerType !== "touch" || pointers.current.size > 0) return;
    if (moved.current) {
      lastTap.current = null;
      return;
    }
    const tap = lastTap.current;
    const now = event.timeStamp;
    if (
      tap !== null &&
      now - tap.time < DOUBLE_TAP_MS &&
      Math.hypot(event.clientX - tap.x, event.clientY - tap.y) <
        DOUBLE_TAP_DISTANCE
    ) {
      lastTap.current = null;
      const at = toStage(event.clientX, event.clientY);
      apply((view, stage, image) => toggleZoom(view, stage, image, at));
    } else {
      lastTap.current = { time: now, x: event.clientX, y: event.clientY };
    }
  };

  const onPointerCancel = (event: PointerEvent) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  const onDoubleClick = (event: MouseEvent) => {
    // A double tap is handled above, and some browsers add a dblclick.
    if (lastPointerType.current === "touch") return;
    const at = toStage(event.clientX, event.clientY);
    apply((view, stage, image) => toggleZoom(view, stage, image, at));
  };

  // A swipe moves to the previous or next file only while the image fits:
  // the touches that drag or pinch a zoomed image stay here.
  const keepTouches = useRef(false);
  const onTouchStart = (event: TouchEvent) => {
    if (event.touches.length === 1) keepTouches.current = view.scale !== null;
    else keepTouches.current = true;
    if (event.touches.length === 1 && keepTouches.current) {
      event.stopPropagation();
    }
  };
  const onTouchEnd = (event: TouchEvent) => {
    if (keepTouches.current || view.scale !== null) event.stopPropagation();
  };

  // The wheel zooms around the pointer. Its listener is not passive, so that
  // it can keep the page from scrolling, which React's onWheel cannot.
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const unit =
      event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.height : 1;
    // A pinch on a touchpad arrives as a wheel with ctrlKey and small deltas.
    const speed = event.ctrlKey ? 0.01 : 0.002;
    const at = toStage(event.clientX, event.clientY);
    apply((view, stage, image) =>
      zoomBy(view, stage, image, Math.exp(-event.deltaY * unit * speed), at)
    );
  };
  const wheelRef = useRef(onWheel);
  const onKeyDown = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      !isPlainKey(event) ||
      isForSomethingElse(event.target)
    ) {
      return;
    }
    const step = { "+": ZOOM_STEP, "=": ZOOM_STEP, "-": 1 / ZOOM_STEP }[
      event.key
    ];
    if (step !== undefined) {
      apply((view, stage, image) => zoomBy(view, stage, image, step));
    } else if (event.key === "0") {
      setView((old) => ({ ...old, scale: null, x: 0, y: 0 }));
    } else if (event.key === "r" || event.key === "R") {
      const direction = event.key === "r" ? 1 : -1;
      apply((view, stage, image) => rotate(view, stage, image, direction));
    } else {
      return;
    }
    event.preventDefault();
  };
  const keyRef = useRef(onKeyDown);
  useEffect(() => {
    wheelRef.current = onWheel;
    keyRef.current = onKeyDown;
  });
  useEffect(() => {
    if (stageElement === null) return;
    const wheel = (event: WheelEvent) => wheelRef.current(event);
    const key = (event: KeyboardEvent) => keyRef.current(event);
    stageElement.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    return () => {
      stageElement.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", key);
    };
  }, [stageElement]);

  // The slideshow opens the next image once this one has shown for a while,
  // and stops after the last.
  const playing = siblings?.slideshow === true;
  const siblingsRef = useRef(siblings);
  useEffect(() => {
    siblingsRef.current = siblings;
  });
  useEffect(() => {
    if (!playing || !loaded) return;
    const timer = setTimeout(() => {
      const current = siblingsRef.current;
      if (current === undefined) return;
      if (current.next !== null) current.openNext();
      else current.setSlideshow(false);
    }, SLIDE_INTERVAL);
    return () => clearTimeout(timer);
  }, [playing, loaded]);

  // Once this image shows, the previous and next ones load in the
  // background, in the size this one asked for, as Preview.vue prefetches.
  const preloaded = useRef<HTMLImageElement[]>([]);
  const preloadURLs = [siblings?.next, siblings?.previous]
    .filter(
      (sibling): sibling is ViewerFile =>
        sibling != null && !TIFF.has(extensionOf(sibling))
    )
    .map((sibling) => sourceOf(sibling, full))
    .join("\n");
  useEffect(() => {
    if (!loaded || preloadURLs === "") return;
    preloaded.current = preloadURLs.split("\n").map((url) => {
      const element = new Image();
      element.src = url;
      return element;
    });
  }, [loaded, preloadURLs]);

  // The buttons that change the view wait for the image's size; the others
  // work while it loads.
  const button = (
    label: string,
    icon: ReactNode,
    onClick: () => void,
    disabled = image === null
  ) => (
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

  const width = image === null ? undefined : image.width * scale;
  const height = image === null ? undefined : image.height * scale;

  return (
    <Box
      ref={setStageElement}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onDoubleClick={onDoubleClick}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      sx={{
        position: "relative",
        alignSelf: "stretch",
        width: "100%",
        overflow: "hidden",
        touchAction: "none",
        userSelect: "none",
        cursor: view.scale === null ? "zoom-in" : "grab",
        "&:active": { cursor: view.scale === null ? "zoom-in" : "grabbing" },
      }}
    >
      {natural === null && <FilesLoading />}
      {natural !== null && !loaded && (
        <LinearProgress
          sx={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 1 }}
        />
      )}
      {shownURL !== undefined && (
        <img
          src={shownURL}
          alt={file.resource.name}
          draggable={false}
          onLoad={(event) => {
            const element = event.currentTarget;
            setNatural({
              url: element.getAttribute("src") ?? "",
              size: {
                width: element.naturalWidth,
                height: element.naturalHeight,
              },
              // A load is always of the current source: the URL shown
              // until then has loaded already.
              reduced: !showFull,
            });
          }}
          onError={() => fail()}
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            maxWidth: "none",
            width,
            height,
            visibility: image === null ? "hidden" : "visible",
            transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) rotate(${view.rotation}deg)`,
          }}
        />
      )}
      <Paper
        elevation={3}
        onPointerDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onTouchStart={(event) => event.stopPropagation()}
        onTouchEnd={(event) => event.stopPropagation()}
        sx={{
          position: "absolute",
          bottom: 16,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 2,
          display: "flex",
          alignItems: "center",
          gap: 0.25,
          px: 0.5,
          py: 0.25,
          maxWidth: "calc(100% - 16px)",
          overflowX: "auto",
          cursor: "default",
          opacity: 0.9,
        }}
      >
        {button(t("buttons.zoomOut"), <ZoomOutIcon />, () =>
          apply((view, stage, image) =>
            zoomBy(view, stage, image, 1 / ZOOM_STEP)
          )
        )}
        <Typography
          variant="caption"
          aria-live="polite"
          sx={{ minWidth: "3.5em", textAlign: "center" }}
        >
          {image === null ? "" : `${Math.round(scale * 100)}%`}
        </Typography>
        {button(t("buttons.zoomIn"), <ZoomInIcon />, () =>
          apply((view, stage, image) => zoomBy(view, stage, image, ZOOM_STEP))
        )}
        {button(
          t("buttons.fitToScreen"),
          <FitScreenIcon />,
          () => setView((old) => ({ ...old, scale: null, x: 0, y: 0 })),
          image === null || view.scale === null
        )}
        <Tooltip title={t("buttons.actualSize")}>
          <span>
            <IconButton
              size="small"
              aria-label={t("buttons.actualSize")}
              onClick={actualSize}
              disabled={image === null}
              sx={{ fontSize: "0.8125rem", fontWeight: 600, minWidth: 34 }}
            >
              1:1
            </IconButton>
          </span>
        </Tooltip>
        <Divider orientation="vertical" flexItem />
        {button(t("buttons.rotateLeft"), <RotateLeftIcon />, () =>
          apply((view, stage, image) => rotate(view, stage, image, -1))
        )}
        {button(t("buttons.rotateRight"), <RotateRightIcon />, () =>
          apply((view, stage, image) => rotate(view, stage, image, 1))
        )}
        {reducible &&
          !reducedFailed &&
          (full
            ? button(
                t("buttons.reducedSize"),
                <PhotoSizeSelectLargeIcon />,
                () => showFullSize(false),
                false
              )
            : button(
                t("buttons.fullSize"),
                <HdIcon />,
                () => showFullSize(true),
                false
              ))}
        {siblings !== undefined &&
          (playing || siblings.next !== null) &&
          (playing
            ? button(
                t("buttons.stopSlideshow"),
                <PauseIcon />,
                () => siblings.setSlideshow(false),
                false
              )
            : button(
                t("buttons.startSlideshow"),
                <SlideshowIcon />,
                () => siblings.setSlideshow(true),
                false
              ))}
      </Paper>
    </Box>
  );
}
