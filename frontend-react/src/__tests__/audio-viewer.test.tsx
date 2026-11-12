import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import AudioViewer from "@/viewers/audio/AudioViewer";
import { findCover } from "@/viewers/cover";
import FileViewer from "@/viewers/FileViewer";
import { sharedFile, userFile } from "@/viewers/sources";
import type { Siblings, ViewerFile } from "@/viewers/types";
import { dirListing } from "@/test/resources";

const modified = "2026-01-02T03:04:05Z";

function resource(name: string, spec: Partial<ResourceBase> = {}) {
  return {
    path: `/music/Album/${name}`,
    name,
    size: 5 << 20,
    extension: /\.[^.]*$/.exec(name)?.[0] ?? "",
    modified,
    mode: 420,
    isDir: false,
    isSymlink: false,
    type: "audio",
    ...spec,
  } as ResourceBase;
}

const file = (name: string, spec?: Partial<ResourceBase>) =>
  userFile(resource(name, spec));

const origin = window.location.origin;
const raw = (name: string) =>
  `${origin}/api/raw/music/Album/${encodeURIComponent(name)}?inline=true`;

const audio = (name: string) =>
  screen.getByLabelText<HTMLAudioElement>(name, { selector: "audio" });

function siblingsOf(
  next: ViewerFile | null,
  previous: ViewerFile | null = null
): Siblings {
  return {
    previous,
    next,
    openNext: vi.fn(),
    openPrevious: vi.fn(),
    slideshow: false,
    setSlideshow: () => {},
  };
}

/** What the browser knows once the file's metadata has loaded. */
function loadMetadata(element: HTMLAudioElement, duration = 240) {
  Object.defineProperty(element, "duration", {
    value: duration,
    configurable: true,
  });
  Object.defineProperty(element, "readyState", {
    value: HTMLMediaElement.HAVE_METADATA,
    configurable: true,
  });
  fireEvent.loadedMetadata(element);
}

type Handler = MediaSessionActionHandler | null;

/** navigator.mediaSession, which jsdom does not have. */
function stubMediaSession() {
  const handlers = new Map<MediaSessionAction, Handler>();
  const session = {
    metadata: null as MediaMetadata | null,
    setActionHandler: (action: MediaSessionAction, handler: Handler) => {
      handlers.set(action, handler);
    },
    setPositionState: vi.fn(),
  };
  Object.defineProperty(navigator, "mediaSession", {
    value: session,
    configurable: true,
  });
  vi.stubGlobal(
    "MediaMetadata",
    class {
      title: string;
      album: string;
      artwork: MediaImage[];
      constructor(init: MediaMetadataInit) {
        this.title = init.title ?? "";
        this.album = init.album ?? "";
        this.artwork = [...(init.artwork ?? [])];
      }
    }
  );
  const run = (action: MediaSessionAction, details = {}) =>
    handlers.get(action)?.({ action, ...details } as MediaSessionActionDetails);
  return { session, handlers, run };
}

let play: ReturnType<typeof vi.fn<() => Promise<void>>>;

beforeEach(() => {
  play = vi.fn<() => Promise<void>>(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  // jsdom's track lists are no EventTargets, which the player listens to.
  for (const list of ["textTracks", "audioTracks", "videoTracks"] as const) {
    if (!(list in HTMLMediaElement.prototype)) continue;
    vi.spyOn(
      HTMLMediaElement.prototype as unknown as Record<typeof list, unknown>,
      list,
      "get"
    ).mockImplementation(() =>
      Object.assign(new EventTarget(), {
        length: 0,
        getTrackById: () => null,
        *[Symbol.iterator]() {},
      })
    );
  }
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "mediaSession");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the audio viewer", () => {
  it("plays the inline URL in the player, under the folder's cover", () => {
    const cover = userFile(
      resource("cover.jpg", { type: "image" as ResourceType })
    );
    render(
      <AudioViewer
        file={file("01 Intro.mp3")}
        onFail={() => {}}
        cover={cover}
      />
    );
    const element = audio("01 Intro.mp3");
    expect(element.getAttribute("src")).toBe(raw("01 Intro.mp3"));
    // The skin draws the controls, not the browser.
    expect(element.controls).toBe(false);
    const player = element.closest("[data-player]");
    expect(player?.querySelector('button[aria-label="Play"]')).not.toBeNull();
    expect(screen.getByRole("heading", { name: "01 Intro.mp3" })).toBeTruthy();

    // The cover comes from the preview handler, and a cover that does not
    // load leaves the placeholder.
    const art = document.querySelector("img");
    expect(art?.getAttribute("src")).toBe(cover.previewURL?.("big"));
    fireEvent.error(art as HTMLImageElement);
    expect(document.querySelector("img")).toBeNull();
  });

  it("plays a shared file from the public handler", () => {
    const shared = sharedFile({ hash: "abc", token: "tok" }, {
      ...resource("song.flac"),
      items: [],
      numDirs: 0,
      numFiles: 0,
      sorting: { by: "name", asc: false },
      url: "/music/Album/song.flac",
    } as unknown as Resource);
    render(<AudioViewer file={shared} onFail={() => {}} />);
    expect(audio("song.flac").getAttribute("src")).toBe(shared.inlineURL);
    expect(shared.inlineURL).toContain("/api/public/dl/abc/");
  });

  it("gives up on a media error, but not on an aborted load", () => {
    const onFail = vi.fn();
    render(<AudioViewer file={file("song.ogg")} onFail={onFail} />);
    const element = audio("song.ogg");
    Object.defineProperty(element, "error", {
      value: { code: 1, message: "" },
      configurable: true,
    });
    fireEvent.error(element);
    expect(onFail).not.toHaveBeenCalled();
    Object.defineProperty(element, "error", {
      value: { code: 4, message: "unsupported" },
      configurable: true,
    });
    fireEvent.error(element);
    expect(onFail).toHaveBeenCalledOnce();
  });

  it("loads nothing of a format the browser does not claim", () => {
    const onFail = vi.fn();
    const canPlayType = vi
      .spyOn(HTMLMediaElement.prototype, "canPlayType")
      .mockReturnValue("");
    const { unmount } = render(
      <AudioViewer file={file("old.wma")} onFail={onFail} />
    );
    expect(canPlayType).toHaveBeenCalledWith("audio/x-ms-wma");
    expect(onFail).toHaveBeenCalledOnce();
    expect(document.querySelector("audio")).toBeNull();
    unmount();

    canPlayType.mockReturnValue("maybe");
    render(<AudioViewer file={file("old.wma")} onFail={onFail} />);
    expect(audio("old.wma").getAttribute("src")).toBe(raw("old.wma"));
    expect(onFail).toHaveBeenCalledOnce();
  });

  it("opens the next file at the end and plays it", () => {
    const next = file("02.mp3");
    const siblings = siblingsOf(next);
    const first = render(
      <AudioViewer
        file={file("01.mp3")}
        onFail={() => {}}
        siblings={siblings}
      />
    );
    const element = audio("01.mp3");
    fireEvent.play(element);
    Object.defineProperty(element, "ended", {
      value: true,
      configurable: true,
    });
    fireEvent.pause(element);
    fireEvent.ended(element);
    expect(siblings.openNext).toHaveBeenCalledOnce();
    first.unmount();

    const second = render(
      <AudioViewer file={next} onFail={() => {}} siblings={siblingsOf(null)} />
    );
    expect(play).toHaveBeenCalledOnce();
    // The last file of the folder stops at its end.
    fireEvent.ended(audio("02.mp3"));
    second.unmount();

    // A paused file does not carry on into the one opened next.
    const third = render(
      <AudioViewer
        file={file("01.mp3")}
        onFail={() => {}}
        siblings={siblingsOf(next)}
      />
    );
    fireEvent.play(audio("01.mp3"));
    fireEvent.pause(audio("01.mp3"));
    third.unmount();
    render(<AudioViewer file={next} onFail={() => {}} />);
    expect(play).toHaveBeenCalledOnce();
  });

  it("keeps the speed for the next file and takes the player's keys", () => {
    const { unmount } = render(
      <AudioViewer file={file("a.mp3")} onFail={() => {}} />
    );
    const first = audio("a.mp3");
    loadMetadata(first);
    fireEvent.keyDown(window, { key: ">" });
    expect(first.playbackRate).toBe(1.25);
    // What the browser tells the player, which jsdom does not.
    fireEvent.rateChange(first);
    unmount();

    render(<AudioViewer file={file("b.mp3")} onFail={() => {}} />);
    const second = audio("b.mp3");
    expect(second.playbackRate).toBe(1.25);
    loadMetadata(second);
    second.currentTime = 100;
    fireEvent.keyDown(window, { key: "l" });
    expect(second.currentTime).toBe(110);
    fireEvent.keyDown(window, { key: "k" });
    expect(play).toHaveBeenCalledOnce();
    fireEvent.keyDown(window, { key: "m" });
    expect(second.muted).toBe(true);
    fireEvent.volumeChange(second);
    // No fullscreen for audio.
    const requestFullscreen = vi.fn(() => Promise.resolve());
    Object.assign(HTMLElement.prototype, { requestFullscreen });
    try {
      fireEvent.keyDown(window, { key: "f" });
      expect(requestFullscreen).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, "requestFullscreen");
    }
    // Back to normal for the other tests.
    second.playbackRate = 1;
    fireEvent.rateChange(second);
  });
});

describe("the system's media controls", () => {
  it("show the file, its folder, and the cover, until the viewer goes", () => {
    const { session } = stubMediaSession();
    const cover = userFile(resource("folder.png", { type: "image" }));
    const { unmount } = render(
      <AudioViewer file={file("03 Song.m4a")} onFail={() => {}} cover={cover} />
    );
    expect(session.metadata).toMatchObject({
      title: "03 Song",
      album: "Album",
      artwork: [{ src: new URL(cover.previewURL!("big"), location.href).href }],
    });
    unmount();
    expect(session.metadata).toBeNull();
  });

  it("play, seek, and move through the folder", () => {
    const { session, handlers, run } = stubMediaSession();
    const siblings = siblingsOf(file("04.mp3"), file("02.mp3"));
    const { rerender } = render(
      <AudioViewer
        file={file("03.mp3")}
        onFail={() => {}}
        siblings={siblings}
      />
    );
    const element = audio("03.mp3");
    loadMetadata(element);
    expect(session.setPositionState).toHaveBeenLastCalledWith({
      duration: 240,
      position: 0,
      playbackRate: 1,
    });

    run("play");
    expect(play).toHaveBeenCalledOnce();
    run("seekforward");
    expect(element.currentTime).toBe(10);
    run("seekto", { seekTime: 120 });
    expect(element.currentTime).toBe(120);
    run("seekbackward", { seekOffset: 30 });
    expect(element.currentTime).toBe(90);

    // Previous goes to the start first, then to the file before.
    run("previoustrack");
    expect(element.currentTime).toBe(0);
    expect(siblings.openPrevious).not.toHaveBeenCalled();
    run("previoustrack");
    expect(siblings.openPrevious).toHaveBeenCalledOnce();
    run("nexttrack");
    expect(siblings.openNext).toHaveBeenCalledOnce();

    // Without a next file there is no next button.
    rerender(
      <AudioViewer
        file={file("03.mp3")}
        onFail={() => {}}
        siblings={siblingsOf(null, file("02.mp3"))}
      />
    );
    expect(handlers.get("nexttrack")).toBeNull();
    expect(handlers.get("play")).toBeTypeOf("function");
  });
});

describe("the audio entry of the registry", () => {
  it("plays an .m4a the server sniffed as video", async () => {
    render(<FileViewer file={file("song.m4a", { type: "video" })} canView />);
    const element = await screen.findByLabelText<HTMLAudioElement>("song.m4a", {
      selector: "audio",
    });
    expect(element.getAttribute("src")).toBe(raw("song.m4a"));
  });

  it("shows the download card for a format the browser does not play", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("");
    render(<FileViewer file={file("tune.mid")} canView />);
    expect(
      await screen.findByText("Preview is not available for this file.")
    ).toBeTruthy();
    expect(document.querySelector("audio")).toBeNull();
  });
});

describe("findCover", () => {
  it("picks the cover by name, then by format, in any case", () => {
    const folder = (...names: string[]) =>
      dirListing(
        "/music/",
        names.map((name) => ({ name, isDir: name.endsWith("/") }))
      ) as unknown as Resource;
    expect(
      findCover(folder("front.jpg", "Folder.PNG", "cover.webp", "cover.png"))
        ?.name
    ).toBe("cover.png");
    expect(findCover(folder("album.gif", "FRONT.jpeg"))?.name).toBe(
      "FRONT.jpeg"
    );
    expect(findCover(folder("cover/", "cover.tiff", "covers.jpg"))).toBeNull();
    expect(findCover(null)).toBeNull();
  });
});
