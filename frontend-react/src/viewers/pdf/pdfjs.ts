import * as pdfjsLib from "pdfjs-dist";
import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker";

// pdfjs-dist/web/pdf_viewer.mjs takes the library from this global when it
// is evaluated, so the viewer components import this module first.
(globalThis as { pdfjsLib?: typeof pdfjsLib }).pdfjsLib = pdfjsLib;

export { pdfjsLib };

/**
 * Where the CMaps, the standard fonts, the image decoders, and the
 * annotation icons are, in the package's layout: copied by the build
 * into a folder named after the version (vite.config.ts), and served from
 * node_modules in dev. Absolute, because the worker resolves a relative URL
 * against its own.
 */
export function assetsURL(): string {
  const base = import.meta.env.DEV
    ? "/node_modules/pdfjs-dist/"
    : window.__prependStaticUrl(`assets/pdfjs-${pdfjsLib.version}/`);
  return new URL(base, document.baseURI).href;
}

/**
 * The parameters of every document: its URL, read with Range requests that
 * authenticate with the auth cookie (or the share token in the URL), the
 * bundled assets, and no XFA forms. The document's own JavaScript never
 * runs: the viewer has no scripting manager.
 *
 * No WebAssembly: the worker is a static file, whose CSP does not allow it.
 * pdf.js decodes JPEG 2000 and JBIG2 images with the JavaScript builds of its
 * decoders instead, and leaves out ICC colour management.
 */
export function documentParameters(url: string) {
  const assets = assetsURL();
  return {
    url,
    cMapUrl: `${assets}cmaps/`,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}wasm/`,
    useWasm: false,
    enableXfa: false,
  };
}

/** The annotation icons, for PDFViewer's `imageResourcesPath`. */
export function imagesURL(): string {
  return `${assetsURL()}web/images/`;
}

/**
 * Starts the worker the first time it is needed and keeps it for the next
 * documents. A Vite-emitted asset, never loaded from a runtime path.
 */
export function startWorker() {
  const options = pdfjsLib.GlobalWorkerOptions;
  if (options.workerPort === null) {
    options.workerPort = new PdfWorker();
  }
}
