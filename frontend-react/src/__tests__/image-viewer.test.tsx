import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import ImageViewer, { SLIDE_INTERVAL } from "@/viewers/image/ImageViewer";
import { sharedFile, userFile } from "@/viewers/sources";
import type { Siblings, ViewerFile } from "@/viewers/types";

const decodeTiff = vi.hoisted(() =>
  vi.fn<(buffer: ArrayBuffer) => Promise<Blob>>()
);
vi.mock("@/viewers/image/tiff", () => ({ decodeTiff }));

const flags = vi.hoisted(() => ({ resizePreview: true }));
vi.mock("@/utils/constants", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/constants")>()),
  get resizePreview() {
    return flags.resizePreview;
  },
}));

const modified = "2026-01-02T03:04:05Z";
const key = Date.parse(modified);

function resource(name: string, spec: Partial<ResourceBase> = {}) {
  return {
    path: `/pics/${name}`,
    name,
    size: 2048,
    extension: /\.[^.]*$/.exec(name)?.[0] ?? "",
    modified,
    mode: 420,
    isDir: false,
    isSymlink: false,
    type: "image",
    resolution: { width: 4000, height: 2000 },
    ...spec,
  } as ResourceBase;
}

const file = (name: string, spec?: Partial<ResourceBase>) =>
  userFile(resource(name, spec));

const origin = window.location.origin;
const raw = (name: string) => `${origin}/api/raw/pics/${name}?inline=true`;
const big = (name: string) =>
  `${origin}/api/preview/big/pics/${name}?inline=true&key=${key}`;

/** The image the viewer shows, by the file's name. It is hidden until its
 *  size is known. */
const image = (name: string) => screen.getByAltText<HTMLImageElement>(name);

/** Loads the image the viewer shows with a natural size. */
function load(name: string, width: number, height: number) {
  const element = image(name);
  Object.defineProperty(element, "naturalWidth", {
    value: width,
    configurable: true,
  });
  Object.defineProperty(element, "naturalHeight", {
    value: height,
    configurable: true,
  });
  fireEvent.load(element);
}

const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  flags.resizePreview = true;
  // A stage of 800 x 600, which jsdom does not lay out.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  decodeTiff.mockReset();
});

describe("the image viewer", () => {
  it("shows the reduced copy first and the full size on demand", () => {
    const onFail = vi.fn();
    const { unmount } = render(
      <ImageViewer file={file("a.jpg")} onFail={onFail} />
    );

    expect(image("a.jpg").getAttribute("src")).toBe(big("a.jpg"));
    // The 1080 px copy of a 4000 px file, fitted to the 800 px stage.
    load("a.jpg", 1080, 540);
    expect(screen.getByText("20%")).toBeTruthy();

    fireEvent.click(button("Show full size"));
    expect(image("a.jpg").getAttribute("src")).toBe(raw("a.jpg"));
    load("a.jpg", 4000, 2000);
    expect(screen.getByText("20%")).toBeTruthy();

    fireEvent.click(button("Actual size"));
    expect(screen.getByText("100%")).toBeTruthy();
    fireEvent.click(button("Fit to screen"));
    expect(screen.getByText("20%")).toBeTruthy();
    unmount();

    // The full size holds for the next image, until it is turned off.
    render(<ImageViewer file={file("b.png")} onFail={onFail} />);
    expect(image("b.png").getAttribute("src")).toBe(raw("b.png"));
    fireEvent.click(button("Show reduced size"));
    expect(image("b.png").getAttribute("src")).toBe(big("b.png"));
    expect(onFail).not.toHaveBeenCalled();
  });

  it("shows the file itself when there is no reduced copy", () => {
    const onFail = vi.fn();
    const { unmount } = render(
      <ImageViewer file={file("anim.gif")} onFail={onFail} />
    );
    // The preview handler does not resize GIF, so the file is shown.
    expect(image("anim.gif").getAttribute("src")).toBe(raw("anim.gif"));
    expect(screen.queryByRole("button", { name: "Show full size" })).toBeNull();
    unmount();

    // A share has no preview handler.
    const shared = sharedFile({ hash: "abc" }, {
      ...resource("a.jpg"),
      items: [],
    } as unknown as Resource);
    const second = render(<ImageViewer file={shared} onFail={onFail} />);
    expect(image("a.jpg").getAttribute("src")).toBe(
      `${origin}/api/public/dl/abc/pics/a.jpg?inline=true`
    );
    second.unmount();

    flags.resizePreview = false;
    render(<ImageViewer file={file("c.jpg")} onFail={onFail} />);
    expect(image("c.jpg").getAttribute("src")).toBe(raw("c.jpg"));
  });

  it("falls back to the full size when the reduced copy fails, then gives up", () => {
    const onFail = vi.fn();
    render(<ImageViewer file={file("a.jpg")} onFail={onFail} />);

    fireEvent.error(image("a.jpg"));
    expect(image("a.jpg").getAttribute("src")).toBe(raw("a.jpg"));
    expect(screen.queryByRole("button", { name: "Show full size" })).toBeNull();
    expect(onFail).not.toHaveBeenCalled();

    fireEvent.error(image("a.jpg"));
    expect(onFail).toHaveBeenCalledTimes(1);
  });

  it("zooms with the buttons, the keys and a double click, and turns", () => {
    render(<ImageViewer file={file("a.jpg")} onFail={vi.fn()} />);
    load("a.jpg", 1080, 540);

    fireEvent.click(button("Zoom in"));
    expect(screen.getByText("30%")).toBeTruthy();
    fireEvent.keyDown(window, { key: "-" });
    expect(screen.getByText("20%")).toBeTruthy();
    fireEvent.keyDown(window, { key: "+" });
    fireEvent.keyDown(window, { key: "0" });
    expect(screen.getByText("20%")).toBeTruthy();

    fireEvent.doubleClick(image("a.jpg"));
    expect(screen.getByText("100%")).toBeTruthy();
    fireEvent.doubleClick(image("a.jpg"));
    expect(screen.getByText("20%")).toBeTruthy();

    // Turned, the 2000 px side lies along the 800 px width.
    fireEvent.click(button("Rotate right"));
    expect(screen.getByText("15%")).toBeTruthy();
    expect(image("a.jpg").style.transform).toContain("rotate(90deg)");
    fireEvent.keyDown(window, { key: "R" });
    expect(image("a.jpg").style.transform).toContain("rotate(0deg)");
  });

  it("decodes a TIFF with utif into a blob URL", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response(new Uint8Array([1, 2, 3]))
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: vi.fn(() => "blob:decoded"),
        revokeObjectURL: vi.fn(),
      })
    );
    decodeTiff.mockResolvedValue(new Blob([], { type: "image/png" }));

    const { unmount } = render(
      <ImageViewer file={file("raw.dng")} onFail={vi.fn()} />
    );

    const shown = await screen.findByAltText("raw.dng");
    expect(shown.getAttribute("src")).toBe("blob:decoded");
    // A camera raw file is not resized by the server: the file is fetched.
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      raw("raw.dng"),
    ]);
    expect(decodeTiff.mock.calls[0][0].byteLength).toBe(3);

    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:decoded");
  });

  it("gives up on a TIFF the server refuses or utif cannot decode", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => new Response(null, { status: 202 }))
    );
    const onFail = vi.fn();
    const { unmount } = render(
      <ImageViewer file={file("scan.tif", { type: "blob" })} onFail={onFail} />
    );
    await vi.waitFor(() => expect(onFail).toHaveBeenCalledTimes(1));
    expect(onFail.mock.calls[0][0]).toMatchObject({ status: 403 });
    expect(decodeTiff).not.toHaveBeenCalled();
    unmount();

    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => new Response(new Uint8Array([0])))
    );
    decodeTiff.mockRejectedValue(new Error("not a TIFF"));
    const second = vi.fn();
    render(<ImageViewer file={file("bad.nef")} onFail={second} />);
    await vi.waitFor(() => expect(second).toHaveBeenCalledTimes(1));
    expect(screen.queryByAltText("bad.nef")).toBeNull();
  });

  it("advances the slideshow once an image has shown, and stops after the last", () => {
    vi.useFakeTimers();
    const preloads: string[] = [];
    vi.stubGlobal(
      "Image",
      class {
        set src(url: string) {
          preloads.push(url);
        }
      }
    );
    const siblings = (next: ViewerFile | null): Siblings => ({
      previous: file("a.jpg"),
      next,
      openNext: vi.fn(),
      openPrevious: vi.fn(),
      slideshow: true,
      setSlideshow: vi.fn(),
    });

    const playing = siblings(file("c.jpg"));
    const { unmount } = render(
      <ImageViewer file={file("b.jpg")} onFail={vi.fn()} siblings={playing} />
    );
    // The timer starts once the image has loaded.
    act(() => vi.advanceTimersByTime(SLIDE_INTERVAL * 2));
    expect(playing.openNext).not.toHaveBeenCalled();

    load("b.jpg", 1080, 540);
    expect(preloads).toEqual([big("c.jpg"), big("a.jpg")]);
    act(() => vi.advanceTimersByTime(SLIDE_INTERVAL - 1));
    expect(playing.openNext).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(playing.openNext).toHaveBeenCalledTimes(1);

    fireEvent.click(button("Stop slideshow"));
    expect(playing.setSlideshow).toHaveBeenCalledWith(false);
    unmount();

    const last = siblings(null);
    render(
      <ImageViewer file={file("c.jpg")} onFail={vi.fn()} siblings={last} />
    );
    load("c.jpg", 1080, 540);
    act(() => vi.advanceTimersByTime(SLIDE_INTERVAL));
    expect(last.openNext).not.toHaveBeenCalled();
    expect(last.setSlideshow).toHaveBeenCalledWith(false);
  });

  it("offers a slideshow only when there is a next image", () => {
    const stopped = (next: ViewerFile | null): Siblings => ({
      previous: null,
      next,
      openNext: vi.fn(),
      openPrevious: vi.fn(),
      slideshow: false,
      setSlideshow: vi.fn(),
    });
    const withNext = stopped(file("b.jpg"));
    const { unmount } = render(
      <ImageViewer file={file("a.jpg")} onFail={vi.fn()} siblings={withNext} />
    );
    load("a.jpg", 1080, 540);
    fireEvent.click(button("Start slideshow"));
    expect(withNext.setSlideshow).toHaveBeenCalledWith(true);
    unmount();

    render(
      <ImageViewer
        file={file("b.jpg")}
        onFail={vi.fn()}
        siblings={stopped(null)}
      />
    );
    expect(
      screen.queryByRole("button", { name: "Start slideshow" })
    ).toBeNull();
  });
});
