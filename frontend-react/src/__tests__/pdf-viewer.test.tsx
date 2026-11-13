import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GlobalWorkerOptions } from "pdfjs-dist";
import "@/i18n";
import FileViewer from "@/viewers/FileViewer";
import PdfViewer from "@/viewers/pdf/PdfViewer";
import { sharedFile, userFile } from "@/viewers/sources";

type Listener = (event: Record<string, unknown>) => void;

/** Stand-ins for pdf.js and its viewer components, which need a canvas, a
 *  worker, and layout that jsdom does not have. */
const pdf = vi.hoisted(() => {
  const state = {
    buses: [] as FakeEventBus[],
    viewers: [] as FakeViewer[],
    links: [] as { options: Record<string, unknown> }[],
    tasks: [] as FakeTask[],
    touches: [] as Record<string, unknown>[],
  };

  class FakeEventBus {
    listeners = new Map<string, Listener[]>();
    dispatched: [string, Record<string, unknown>][] = [];
    constructor() {
      state.buses.push(this);
    }
    on(name: string, listener: Listener) {
      this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
    }
    dispatch(name: string, event: Record<string, unknown>) {
      this.dispatched.push([name, event]);
      for (const listener of this.listeners.get(name) ?? []) listener(event);
    }
  }

  class FakeViewer {
    options: Record<string, unknown> & { eventBus: FakeEventBus };
    setDocument = vi.fn();
    increaseScale = vi.fn();
    decreaseScale = vi.fn();
    updateScale = vi.fn();
    panBy = vi.fn();
    #page = 1;
    #scaleValue = "auto";
    constructor(options: FakeViewer["options"]) {
      this.options = options;
      state.viewers.push(this);
    }
    get currentPageNumber() {
      return this.#page;
    }
    set currentPageNumber(page: number) {
      this.#page = page;
      this.options.eventBus.dispatch("pagechanging", { pageNumber: page });
    }
    get currentScaleValue() {
      return this.#scaleValue;
    }
    set currentScaleValue(value: string) {
      this.#scaleValue = value;
      const scale = Number(value);
      this.options.eventBus.dispatch("scalechanging", {
        scale: Number.isFinite(scale) ? scale : 1,
        presetValue: Number.isFinite(scale) ? undefined : value,
      });
    }
  }

  class FakeTask {
    params: Record<string, unknown>;
    onPassword:
      ((update: (password: string) => void, reason: number) => void) | null =
      null;
    onProgress: ((progress: { loaded: number; total: number }) => void) | null =
      null;
    destroy = vi.fn(() => Promise.resolve());
    resolve!: (document: unknown) => void;
    reject!: (error: unknown) => void;
    promise = new Promise((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
    constructor(params: Record<string, unknown>) {
      this.params = params;
      state.tasks.push(this);
    }
  }

  return { state, FakeEventBus, FakeViewer, FakeTask };
});

vi.mock("pdfjs-dist", () => ({
  version: "6.5.438",
  GlobalWorkerOptions: { workerPort: null },
  AnnotationMode: { DISABLE: 0, ENABLE: 1, ENABLE_FORMS: 2 },
  PasswordResponses: { NEED_PASSWORD: 1, INCORRECT_PASSWORD: 2 },
  TouchManager: class {
    constructor(options: Record<string, unknown>) {
      pdf.state.touches.push(options);
    }
  },
  getDocument: (params: Record<string, unknown>) => new pdf.FakeTask(params),
}));

vi.mock("pdfjs-dist/web/pdf_viewer.mjs", () => ({
  EventBus: pdf.FakeEventBus,
  PDFViewer: pdf.FakeViewer,
  PDFLinkService: class {
    options: Record<string, unknown>;
    setViewer = vi.fn();
    setDocument = vi.fn();
    constructor(options: Record<string, unknown>) {
      this.options = options;
      pdf.state.links.push(this);
    }
  },
  PDFFindController: class {},
  LinkTarget: { NONE: 0, SELF: 1, BLANK: 2, PARENT: 3, TOP: 4 },
  FindState: { FOUND: 0, NOT_FOUND: 1, WRAPPED: 2, PENDING: 3 },
}));

vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?worker", () => ({
  default: class FakeWorker {},
}));

const modified = "2026-01-02T03:04:05Z";

function resource(name: string, spec: Partial<ResourceBase> = {}) {
  return {
    path: `/docs/${name}`,
    name,
    size: 3 << 20,
    extension: /\.[^.]*$/.exec(name)?.[0] ?? "",
    modified,
    mode: 420,
    isDir: false,
    isSymlink: false,
    type: "pdf",
    ...spec,
  } as ResourceBase;
}

const file = (name: string, spec?: Partial<ResourceBase>) =>
  userFile(resource(name, spec));

const origin = window.location.origin;
const raw = (name: string) =>
  `${origin}/api/raw/docs/${encodeURIComponent(name)}?inline=true`;

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

function respond(status: number) {
  fetchMock.mockImplementation(async () =>
    status === 202
      ? new Response(null, { status })
      : new Response(status < 300 ? new Uint8Array([37]) : "nope", { status })
  );
}

/** Whether the browser shows PDFs itself, as navigator.pdfViewerEnabled. */
function nativeViewer(enabled: boolean) {
  Object.defineProperty(navigator, "pdfViewerEnabled", {
    value: enabled,
    configurable: true,
  });
}

/** The pdf.js viewer once its document has loaded. */
async function openInPdfJs(name = "manual.pdf", numPages = 3) {
  const onFail = vi.fn();
  const view = render(<PdfViewer file={file(name)} onFail={onFail} />);
  await vi.waitFor(() => expect(pdf.state.tasks).toHaveLength(1));
  const [task] = pdf.state.tasks;
  const [viewer] = pdf.state.viewers;
  const [bus] = pdf.state.buses;
  const document = { numPages };
  await act(async () => task.resolve(document));
  act(() => bus.dispatch("pagesinit", {}));
  return { ...view, onFail, task, viewer, bus, document };
}

beforeEach(() => {
  pdf.state.buses.length = 0;
  pdf.state.viewers.length = 0;
  pdf.state.links.length = 0;
  pdf.state.tasks.length = 0;
  pdf.state.touches.length = 0;
  fetchMock = vi.fn<typeof fetch>();
  respond(206);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "pdfViewerEnabled");
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the PDF viewer", () => {
  it("shows the inline URL in the browser's own viewer, after a one-byte probe", async () => {
    nativeViewer(true);
    render(<PdfViewer file={file("manual.pdf")} onFail={() => {}} />);
    const frame = await screen.findByTitle("manual.pdf");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame.getAttribute("src")).toBe(raw("manual.pdf"));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]).toEqual([
      raw("manual.pdf"),
      expect.objectContaining({
        credentials: "same-origin",
        headers: { Range: "bytes=0-0" },
      }),
    ]);
    expect(pdf.state.tasks).toHaveLength(0);
  });

  it("shows the download card for a file it may not or cannot load", async () => {
    nativeViewer(true);
    respond(202);
    const { unmount } = render(
      <FileViewer file={file("secret.pdf")} canView />
    );
    expect(
      await screen.findByText("You don't have permissions to access this.")
    ).toBeTruthy();
    expect(screen.queryByTitle("secret.pdf")).toBeNull();
    unmount();

    nativeViewer(false);
    respond(404);
    render(<FileViewer file={file("gone.pdf")} canView />);
    expect(
      await screen.findByText("Preview is not available for this file.")
    ).toBeTruthy();
    expect(pdf.state.tasks).toHaveLength(0);
  });

  it("opens the document in pdf.js where the browser has no viewer", async () => {
    nativeViewer(false);
    const { viewer, bus, task, document } = await openInPdfJs();

    const assets = `${origin}/node_modules/pdfjs-dist/`;
    expect(task.params).toEqual({
      url: raw("manual.pdf"),
      cMapUrl: `${assets}cmaps/`,
      standardFontDataUrl: `${assets}standard_fonts/`,
      wasmUrl: `${assets}wasm/`,
      useWasm: false,
      enableXfa: false,
    });
    expect(GlobalWorkerOptions.workerPort).not.toBeNull();

    const container = screen.getByRole("document", { name: "manual.pdf" });
    expect(viewer.options.container).toBe(container);
    expect(viewer.options.eventBus).toBe(bus);
    expect(viewer.options.imageResourcesPath).toBe(`${assets}web/images/`);
    expect(viewer.options.annotationMode).toBe(1);
    expect(container.firstElementChild?.className).toBe("pdfViewer");
    expect(pdf.state.links[0].options.externalLinkTarget).toBe(2);
    expect(viewer.setDocument).toHaveBeenCalledWith(document);
    expect(viewer.currentScaleValue).toBe("auto");
    expect(screen.getByText("of 3")).toBeTruthy();
    expect(pdf.state.touches[0].container).toBe(container);
  });

  it("points pdf.js at the assets the build copies", async () => {
    vi.stubEnv("DEV", false);
    nativeViewer(false);
    const { task, viewer } = await openInPdfJs();
    const assets = `${origin}/v2/static/assets/pdfjs-6.5.438/`;
    expect(task.params).toMatchObject({
      cMapUrl: `${assets}cmaps/`,
      standardFontDataUrl: `${assets}standard_fonts/`,
      wasmUrl: `${assets}wasm/`,
    });
    expect(viewer.options.imageResourcesPath).toBe(`${assets}web/images/`);
  });

  it("reads a shared file from the public handler", async () => {
    nativeViewer(false);
    const shared = sharedFile({ hash: "abc", token: "tok" }, {
      ...resource("brochure.pdf"),
      items: [],
      numDirs: 0,
      numFiles: 0,
      sorting: { by: "name", asc: false },
      url: "/docs/brochure.pdf",
    } as unknown as Resource);
    render(<PdfViewer file={shared} onFail={() => {}} />);
    await vi.waitFor(() => expect(pdf.state.tasks).toHaveLength(1));
    expect(shared.inlineURL).toContain("/api/public/dl/abc/");
    expect(fetchMock.mock.calls[0][0]).toBe(shared.inlineURL);
    expect(pdf.state.tasks[0].params.url).toBe(shared.inlineURL);
  });

  it("moves through the pages and zooms", async () => {
    nativeViewer(false);
    const { viewer } = await openInPdfJs();
    const page = screen.getByLabelText<HTMLInputElement>("Page");
    expect(page.value).toBe("1");
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Previous page" })
        .disabled
    ).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(viewer.currentPageNumber).toBe(2);
    expect(page.value).toBe("2");

    fireEvent.change(page, { target: { value: "9" } });
    fireEvent.keyDown(page, { key: "Enter" });
    expect(viewer.currentPageNumber).toBe(3);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Next page" })
        .disabled
    ).toBe(true);

    fireEvent.keyDown(window, { key: "p" });
    expect(viewer.currentPageNumber).toBe(2);
    fireEvent.keyDown(window, { key: "j" });
    expect(viewer.currentPageNumber).toBe(3);

    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(viewer.increaseScale).toHaveBeenCalledOnce();
    fireEvent.keyDown(window, { key: "-" });
    expect(viewer.decreaseScale).toHaveBeenCalledOnce();
    act(() => {
      viewer.currentScaleValue = "1.5";
    });
    fireEvent.keyDown(window, { key: "0" });
    expect(viewer.currentScaleValue).toBe("auto");

    // Ctrl+wheel, and a touchpad pinch, zoom around the pointer.
    const container = screen.getByRole("document");
    fireEvent.wheel(container, {
      deltaY: -50,
      ctrlKey: true,
      clientX: 10,
      clientY: 20,
    });
    expect(viewer.updateScale).toHaveBeenCalledWith(
      expect.objectContaining({ origin: [10, 20] })
    );
    expect(viewer.updateScale.mock.calls[0][0].scaleFactor).toBeGreaterThan(1);
  });

  it("keeps two-finger touches from swiping to another file", async () => {
    nativeViewer(false);
    const onTouchStart = vi.fn();
    render(
      <div onTouchStart={onTouchStart}>
        <PdfViewer file={file("manual.pdf")} onFail={() => {}} />
      </div>
    );
    const container = await screen.findByRole("document");
    fireEvent.touchStart(container, {
      touches: [{ clientX: 0, clientY: 0 }],
    });
    expect(onTouchStart).toHaveBeenCalledOnce();
    fireEvent.touchStart(container, {
      touches: [
        { clientX: 0, clientY: 0 },
        { clientX: 50, clientY: 0 },
      ],
    });
    expect(onTouchStart).toHaveBeenCalledOnce();
  });

  it("finds text, from Ctrl+F to Escape", async () => {
    nativeViewer(false);
    const { bus } = await openInPdfJs();
    const finds = () =>
      bus.dispatched
        .filter(([name]) => name === "find")
        .map(([, event]) => event);

    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    const field = screen.getByRole("searchbox", { name: "Find in document" });
    fireEvent.change(field, { target: { value: "cat" } });
    expect(finds().at(-1)).toMatchObject({
      type: "",
      query: "cat",
      highlightAll: true,
      findPrevious: false,
    });

    act(() =>
      bus.dispatch("updatefindmatchescount", {
        matchesCount: { current: 1, total: 4 },
      })
    );
    expect(screen.getByRole("status").textContent).toBe("1 of 4");

    fireEvent.keyDown(field, { key: "Enter" });
    expect(finds().at(-1)).toMatchObject({
      type: "again",
      findPrevious: false,
    });
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
    expect(finds().at(-1)).toMatchObject({ type: "again", findPrevious: true });
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(finds()).toHaveLength(4);

    act(() =>
      bus.dispatch("updatefindcontrolstate", {
        state: 1,
        matchesCount: { current: 0, total: 0 },
      })
    );
    expect(screen.getByRole("status").textContent).toBe("Not found");

    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(bus.dispatched.at(-1)?.[0]).toBe("findbarclose");
  });

  it("asks for the password of a protected document", async () => {
    nativeViewer(false);
    const onFail = vi.fn();
    render(<PdfViewer file={file("locked.pdf")} onFail={onFail} />);
    await vi.waitFor(() => expect(pdf.state.tasks).toHaveLength(1));
    const [task] = pdf.state.tasks;
    const update = vi.fn();

    act(() => task.onPassword?.(update, 1));
    expect(
      screen.getByText("This PDF is protected. Enter its password to open it.")
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(update).toHaveBeenCalledWith("secret");

    act(() => task.onPassword?.(update, 2));
    expect(screen.getByText("Wrong password. Try again.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onFail).toHaveBeenCalledOnce();
  });

  it("gives up on a document pdf.js cannot read, and lets go of it when closed", async () => {
    nativeViewer(false);
    const onFail = vi.fn();
    const { unmount } = render(
      <PdfViewer file={file("broken.pdf")} onFail={onFail} />
    );
    await vi.waitFor(() => expect(pdf.state.tasks).toHaveLength(1));
    const error = new Error("Invalid PDF structure.");
    await act(async () => pdf.state.tasks[0].reject(error));
    expect(onFail).toHaveBeenCalledWith(error);
    unmount();

    const second = await openInPdfJs("fine.pdf");
    second.unmount();
    expect(second.task.destroy).toHaveBeenCalledOnce();
    expect(second.viewer.setDocument).toHaveBeenLastCalledWith(null);
    expect(second.onFail).not.toHaveBeenCalled();
  });
});

describe("the PDF entry of the registry", () => {
  it("shows a .pdf in the viewer", async () => {
    nativeViewer(true);
    render(<FileViewer file={file("manual.pdf")} canView />);
    const frame = await screen.findByTitle("manual.pdf");
    expect(frame.getAttribute("src")).toBe(raw("manual.pdf"));
  });
});
