import { lazy, Suspense, useEffect, useState } from "react";
import Box from "@mui/material/Box";
import FilesLoading from "@/components/files/FilesLoading";
import { fetchContent } from "@/viewers/content";
import type { ViewerProps } from "@/viewers/types";

// pdf.js and its viewer components, only for a browser without a PDF viewer
// of its own (most phones).
const PdfJsViewer = lazy(() => import("./PdfJsViewer"));

/** Whether the browser shows PDFs itself, in a frame. */
function hasPdfViewer(): boolean {
  return navigator.pdfViewerEnabled === true;
}

/**
 * PDF documents: in the browser's own viewer, in a frame of the inline URL,
 * where it has one, and otherwise in pdf.js with page navigation, zoom, text
 * selection, and find.
 *
 * The first byte is fetched before either loads, so that a refused or
 * missing file (the 202 of a user without the download permission, a 404)
 * shows the download card instead of an error page in the frame or a parse
 * error from pdf.js.
 */
export default function PdfViewer(props: ViewerProps) {
  const { file, onFail } = props;
  const [checked, setChecked] = useState(false);
  const [native] = useState(hasPdfViewer);

  useEffect(() => {
    const controller = new AbortController();
    fetchContent(file.inlineURL, {
      signal: controller.signal,
      range: "bytes=0-0",
    })
      .then((res) => {
        void res.body?.cancel();
        setChecked(true);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) onFail(error);
      });
    return () => controller.abort();
  }, [file.inlineURL, onFail]);

  if (!checked) return <FilesLoading />;

  if (native) {
    return (
      <Box
        component="iframe"
        title={file.resource.name}
        src={file.inlineURL}
        sx={{
          alignSelf: "stretch",
          width: "100%",
          border: 0,
          display: "block",
        }}
      />
    );
  }

  return (
    <Suspense fallback={<FilesLoading />}>
      <PdfJsViewer {...props} />
    </Suspense>
  );
}
