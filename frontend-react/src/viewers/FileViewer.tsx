import {
  Component,
  createElement,
  lazy,
  Suspense,
  useCallback,
  useState,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from "react";
import Box from "@mui/material/Box";
import { StatusError } from "@/api/utils";
import FilesLoading from "@/components/files/FilesLoading";
import { viewers } from "./registry";
import { findViewer } from "./select";
import type { Siblings, ViewerEntry, ViewerFile, ViewerProps } from "./types";
import ViewerFallback from "./ViewerFallback";

// One lazy component per viewer, made once, so that moving to the next file
// of the same type keeps the loaded chunk and does not suspend again.
const components = new Map<
  ViewerEntry,
  LazyExoticComponent<ComponentType<ViewerProps>>
>(viewers.map((entry) => [entry, lazy(entry.load)]));

/**
 * Turns an error thrown while a viewer renders, or a chunk that does not
 * load, into a call of onError, so the page falls back to the download card.
 */
class ViewerBoundary extends Component<
  { onError: (error: unknown) => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Shows `file` with the viewer the registry picks for it, inside a box that
 * fills its parent. Without a viewer, without the download permission, or
 * when the viewer gives up, it shows the download card. Key it by the file,
 * so that a failure does not carry over to the next one.
 */
export default function FileViewer({
  file,
  canView,
  onDownload,
  dateFormat,
  fallback,
  siblings,
  cover,
}: {
  file: ViewerFile;
  /** The files around this one that the same viewer shows. */
  siblings?: Siblings;
  /** The folder's cover image. */
  cover?: ViewerFile | null;
  /** False when the user may not download the file, which the server
   *  refuses with a 202 on every content URL. Nothing is loaded then. */
  canView: boolean;
  onDownload?: () => void;
  dateFormat?: boolean;
  /** More for the download card to say. */
  fallback?: ReactNode;
}) {
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const onFail = useCallback(
    (error?: unknown) => setFailure((old) => old ?? { error }),
    []
  );
  const entry = canView ? findViewer(file.resource) : null;
  const Viewer = entry === null ? undefined : components.get(entry);

  let content;
  if (Viewer === undefined || failure !== null) {
    const refused =
      failure?.error instanceof StatusError && failure.error.status === 403;
    content = (
      <ViewerFallback
        file={file}
        forbidden={!canView || refused}
        onDownload={onDownload}
        dateFormat={dateFormat}
      >
        {fallback}
      </ViewerFallback>
    );
  } else {
    content = (
      <ViewerBoundary onError={onFail}>
        <Suspense fallback={<FilesLoading />}>
          {/* createElement, because the component comes from the map above and
              keeps its identity, which the lint cannot tell. */}
          {createElement(Viewer, { file, onFail, siblings, cover })}
        </Suspense>
      </ViewerBoundary>
    );
  }

  return (
    <Box
      sx={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "auto",
      }}
    >
      {content}
    </Box>
  );
}
