import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import FileViewer from "@/viewers/FileViewer";
import { sharedFile, userFile } from "@/viewers/sources";
import type { Siblings, ViewerFile } from "@/viewers/types";
import { subtitleTracks } from "@/viewers/video/media";
import { loadPosition, savePosition } from "@/viewers/video/positions";
import VideoViewer from "@/viewers/video/VideoViewer";

const modified = "2026-01-02T03:04:05Z";

function resource(name: string, spec: Partial<ResourceBase> = {}) {
  return {
    path: `/films/${name}`,
    name,
    size: 1 << 30,
    extension: /\.[^.]*$/.exec(name)?.[0] ?? "",
    modified,
    mode: 420,
    isDir: false,
    isSymlink: false,
    type: "video",
    ...spec,
  } as ResourceBase & { subtitles?: string[] };
}

const file = (name: string, spec?: Partial<ResourceBase>) =>
  userFile(resource(name, spec));

const origin = window.location.origin;
const raw = (name: string) => `${origin}/api/raw/films/${name}?inline=true`;

const video = (name: string) =>
  screen.getByLabelText<HTMLVideoElement>(name, { selector: "video" });

/** What the browser knows once the video's metadata has loaded. */
function loadMetadata(
  element: HTMLVideoElement,
  { duration = 600, width = 1280, height = 720 } = {}
) {
  Object.defineProperty(element, "duration", {
    value: duration,
    configurable: true,
  });
  Object.defineProperty(element, "videoWidth", {
    value: width,
    configurable: true,
  });
  Object.defineProperty(element, "videoHeight", {
    value: height,
    configurable: true,
  });
  fireEvent.loadedMetadata(element);
}

function siblingsOf(next: ViewerFile | null): Siblings {
  return {
    previous: null,
    next,
    openNext: () => {},
    openPrevious: () => {},
    slideshow: false,
    setSlideshow: () => {},
  };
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
  vi.restoreAllMocks();
});

describe("the video viewer", () => {
  it("plays the inline URL with the server's subtitles as tracks", () => {
    render(
      <VideoViewer
        file={file("movie.mp4", {
          subtitles: ["/films/movie.en.srt", "/films/Subs/English.vtt"],
        } as Partial<ResourceBase>)}
        onFail={() => {}}
      />
    );
    const element = video("movie.mp4");
    expect(element.getAttribute("src")).toBe(raw("movie.mp4"));
    const tracks = [...element.querySelectorAll("track")];
    expect(
      tracks.map((track) => ({
        src: track.getAttribute("src"),
        label: track.label,
        language: track.srclang,
        default: track.default,
      }))
    ).toEqual([
      {
        src: `${origin}/api/subtitle/films/movie.en.srt?inline=true`,
        label: "en",
        language: "en",
        default: true,
      },
      {
        src: `${origin}/api/subtitle/films/Subs/English.vtt?inline=true`,
        label: "English",
        language: "",
        default: false,
      },
    ]);
  });

  it("plays a shared video from the public handler, without subtitles", () => {
    const shared = sharedFile({ hash: "abc", token: "tok" }, {
      ...resource("clip.webm", {
        subtitles: ["/films/clip.en.vtt"],
      } as Partial<ResourceBase>),
      items: [],
      numDirs: 0,
      numFiles: 0,
      sorting: { by: "name", asc: false },
      url: "/films/clip.webm",
    } as unknown as Resource);
    render(<VideoViewer file={shared} onFail={() => {}} />);
    const element = video("clip.webm");
    expect(element.getAttribute("src")).toBe(shared.inlineURL);
    expect(element.getAttribute("src")).toContain("/api/public/dl/abc/");
    expect(element.querySelectorAll("track")).toHaveLength(0);
  });

  it("gives up on a media error, but not on an aborted load", () => {
    const onFail = vi.fn();
    render(<VideoViewer file={file("movie.mkv")} onFail={onFail} />);
    const element = video("movie.mkv");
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
      <VideoViewer file={file("old.avi")} onFail={onFail} />
    );
    expect(canPlayType).toHaveBeenCalledWith("video/x-msvideo");
    expect(onFail).toHaveBeenCalledOnce();
    expect(document.querySelector("video")).toBeNull();
    unmount();

    canPlayType.mockReturnValue("maybe");
    render(<VideoViewer file={file("old.avi")} onFail={onFail} />);
    expect(video("old.avi").getAttribute("src")).toBe(raw("old.avi"));
    expect(onFail).toHaveBeenCalledOnce();
  });

  it("opens a video where it was left, until the file changes", () => {
    const first = render(
      <VideoViewer file={file("movie.mp4")} onFail={() => {}} />
    );
    let element = video("movie.mp4");
    loadMetadata(element);
    element.currentTime = 125;
    fireEvent.timeUpdate(element);
    first.unmount();

    const second = render(
      <VideoViewer file={file("movie.mp4")} onFail={() => {}} />
    );
    // Leaving before the length is known keeps the position.
    second.unmount();

    const third = render(
      <VideoViewer file={file("movie.mp4")} onFail={() => {}} />
    );
    element = video("movie.mp4");
    loadMetadata(element);
    expect(element.currentTime).toBe(125);
    third.unmount();

    render(
      <VideoViewer
        file={file("movie.mp4", { modified: "2026-02-01T00:00:00Z" })}
        onFail={() => {}}
      />
    );
    element = video("movie.mp4");
    loadMetadata(element);
    expect(element.currentTime).toBe(0);
  });

  it("catches up on what loaded before the video was in the page", () => {
    // A Suspense boundary holds the rendered video back for a moment, while
    // it loads, and React drops the events it fires until it is in the page.
    savePosition(new URL(raw("early.mp4")).pathname, modified, 125, 600);
    const media = HTMLMediaElement.prototype;
    vi.spyOn(media, "readyState", "get").mockReturnValue(
      HTMLMediaElement.HAVE_METADATA
    );
    vi.spyOn(media, "duration", "get").mockReturnValue(600);
    vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(
      0
    );
    vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(
      0
    );
    const first = render(
      <VideoViewer file={file("early.mp4")} onFail={() => {}} />
    );
    const element = video("early.mp4");
    expect(element.currentTime).toBe(125);
    expect(screen.getByRole("alert")).toBeTruthy();
    // The event that comes after all does not restore it again.
    element.currentTime = 200;
    fireEvent.loadedMetadata(element);
    expect(element.currentTime).toBe(200);
    first.unmount();
    expect(
      loadPosition(new URL(raw("early.mp4")).pathname, modified, 600)
    ).toBe(200);

    vi.spyOn(media, "readyState", "get").mockReturnValue(
      HTMLMediaElement.HAVE_NOTHING
    );
    // jsdom has no error property to spy on.
    Object.defineProperty(media, "error", {
      configurable: true,
      get: () => ({ code: 4, message: "unsupported" }),
    });
    const onFail = vi.fn();
    try {
      render(<VideoViewer file={file("broken.mp4")} onFail={onFail} />);
    } finally {
      Reflect.deleteProperty(media, "error");
    }
    expect(onFail).toHaveBeenCalledOnce();
  });

  it("forgets the position at the end of the video", () => {
    const { unmount } = render(
      <VideoViewer file={file("end.mp4")} onFail={() => {}} />
    );
    const element = video("end.mp4");
    loadMetadata(element);
    element.currentTime = 300;
    fireEvent.pause(element);
    expect(loadPosition(new URL(raw("end.mp4")).pathname, modified, 600)).toBe(
      300
    );
    element.currentTime = 600;
    fireEvent.ended(element);
    unmount();
    expect(
      loadPosition(new URL(raw("end.mp4")).pathname, modified, 600)
    ).toBeNull();
  });

  it("keeps the speed for the next video", () => {
    const { unmount } = render(
      <VideoViewer file={file("a.mp4")} onFail={() => {}} />
    );
    const first = video("a.mp4");
    loadMetadata(first);
    // What the player's speed menu does.
    first.playbackRate = 2;
    fireEvent.rateChange(first);
    unmount();

    render(<VideoViewer file={file("b.mp4")} onFail={() => {}} />);
    const second = video("b.mp4");
    expect(second.playbackRate).toBe(2);
    fireEvent.keyDown(window, { key: "<" });
    expect(second.playbackRate).toBe(1.5);
    fireEvent.rateChange(second);
    fireEvent.keyDown(window, { key: ">" });
    fireEvent.keyDown(window, { key: ">" });
    expect(second.playbackRate).toBe(2.5);
    // Back to normal for the other tests.
    second.playbackRate = 1;
    fireEvent.rateChange(second);
  });

  it("renders the player's controls over the video", () => {
    render(<VideoViewer file={file("movie.mp4")} onFail={() => {}} />);
    const element = video("movie.mp4");
    // The skin draws the controls, not the browser.
    expect(element.controls).toBe(false);
    const player = element.closest("[data-player]");
    expect(player).not.toBeNull();
    // The others show where the browser has their feature, which jsdom has
    // not (fullscreen, picture-in-picture, casting).
    for (const name of ["Play", "Mute"]) {
      expect(
        player?.querySelector(`button[aria-label="${name}"]`),
        name
      ).not.toBeNull();
    }
  });

  it("takes the player's keys on the rest of the page", () => {
    render(<VideoViewer file={file("movie.mp4")} onFail={() => {}} />);
    const element = video("movie.mp4");
    fireEvent.keyDown(window, { key: "l" });
    // Nothing to skip before the length is known.
    expect(element.currentTime).toBe(0);
    loadMetadata(element);
    Object.defineProperty(element, "readyState", {
      value: HTMLMediaElement.HAVE_METADATA,
      configurable: true,
    });
    element.currentTime = 100;

    fireEvent.keyDown(window, { key: "l" });
    expect(element.currentTime).toBe(110);
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.keyDown(window, { key: "j" });
    expect(element.currentTime).toBe(90);

    fireEvent.keyDown(window, { key: "k" });
    expect(play).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: " " });
    expect(play).toHaveBeenCalledTimes(2);
    // A space on a button presses the button only.
    const button = document.createElement("button");
    document.body.append(button);
    fireEvent.keyDown(button, { key: " " });
    button.remove();
    expect(play).toHaveBeenCalledTimes(2);
    // With Ctrl, the key is someone else's.
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(play).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: "m" });
    expect(element.muted).toBe(true);
    // What the browser tells the player, which jsdom does not.
    fireEvent.volumeChange(element);

    // Inside the player its own keys answer, once: these stay out of the way.
    const player = element.closest<HTMLElement>("[data-player]");
    expect(player).not.toBeNull();
    fireEvent.keyDown(player as HTMLElement, { key: "m" });
    expect(element.muted).toBe(false);
    fireEvent.keyDown(player as HTMLElement, { key: "k" });
    expect(play).toHaveBeenCalledTimes(3);
  });

  it("says when the browser shows no picture", () => {
    render(<VideoViewer file={file("hevc.mp4")} onFail={() => {}} />);
    expect(screen.queryByRole("alert")).toBeNull();
    loadMetadata(video("hevc.mp4"), { width: 0, height: 0 });
    expect(screen.getByRole("alert").textContent).toMatch(/no picture/);
  });

  it("plays on into the next video when the last one was playing", () => {
    const next = file("b.mp4");
    const first = render(
      <VideoViewer
        file={file("a.mp4")}
        onFail={() => {}}
        siblings={siblingsOf(next)}
      />
    );
    fireEvent.play(video("a.mp4"));
    first.unmount();
    const second = render(
      <VideoViewer file={next} onFail={() => {}} siblings={siblingsOf(null)} />
    );
    expect(play).toHaveBeenCalledOnce();
    second.unmount();

    // A paused video does not carry on.
    const third = render(
      <VideoViewer
        file={file("a.mp4")}
        onFail={() => {}}
        siblings={siblingsOf(next)}
      />
    );
    fireEvent.play(video("a.mp4"));
    fireEvent.pause(video("a.mp4"));
    third.unmount();
    render(<VideoViewer file={next} onFail={() => {}} />);
    expect(play).toHaveBeenCalledOnce();
  });
});

describe("the video entry of the registry", () => {
  it("plays a Matroska file the server sends as a blob", async () => {
    render(<FileViewer file={file("movie.mkv", { type: "blob" })} canView />);
    const element = await screen.findByLabelText<HTMLVideoElement>(
      "movie.mkv",
      { selector: "video" }
    );
    expect(element.getAttribute("src")).toBe(raw("movie.mkv"));
  });

  it("shows the download card when the video cannot be played", async () => {
    render(
      <FileViewer file={file("movie.mp4")} canView onDownload={() => {}} />
    );
    const element = await screen.findByLabelText<HTMLVideoElement>(
      "movie.mp4",
      { selector: "video" }
    );
    Object.defineProperty(element, "error", {
      value: { code: 4, message: "" },
      configurable: true,
    });
    fireEvent.error(element);
    expect(
      await screen.findByText("Preview is not available for this file.")
    ).toBeTruthy();
    expect(document.querySelector("video")).toBeNull();
  });

  it("does not load MPEG-TS the browser denies, which may be TypeScript", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("");
    render(<FileViewer file={file("main.ts")} canView />);
    expect(
      await screen.findByText("Preview is not available for this file.")
    ).toBeTruthy();
    expect(document.querySelector("video")).toBeNull();
  });
});

describe("subtitle labels and positions", () => {
  it("labels subtitles after the video's name", () => {
    const tracks = subtitleTracks(
      userFile(
        resource("Show S01E01.mkv", {
          subtitles: [
            "/films/Show S01E01.pt_BR.forced.srt",
            "/films/Show S01E01.srt",
            "/films/Subs/Show S01E01/3_French.srt",
          ],
        } as Partial<ResourceBase>)
      )
    );
    expect(tracks.map(({ label, language }) => [label, language])).toEqual([
      ["pt_BR.forced", "pt-BR"],
      ["Show S01E01", undefined],
      ["3_French", undefined],
    ]);
  });

  it("keeps the most recent positions only", () => {
    vi.spyOn(Date, "now").mockImplementation(() => 1_000);
    savePosition("/old", modified, 50, 600);
    let now = 2_000;
    vi.spyOn(Date, "now").mockImplementation(() => now++);
    for (let i = 0; i < 100; i++) savePosition(`/new${i}`, modified, 50, 600);
    expect(loadPosition("/old", modified, 600)).toBeNull();
    expect(loadPosition("/new0", modified, 600)).toBe(50);
    expect(loadPosition("/new99", modified, 600)).toBe(50);
  });

  it("ignores what it cannot read", () => {
    localStorage.setItem("filebrowser:videoPositions", "{not json");
    expect(loadPosition("/a", modified, 600)).toBeNull();
    savePosition("/a", modified, 60, 600);
    expect(loadPosition("/a", modified, 600)).toBe(60);
    localStorage.setItem(
      "filebrowser:videoPositions",
      JSON.stringify({ "/a": null, "/b": 5 })
    );
    expect(loadPosition("/a", modified, 600)).toBeNull();
    expect(loadPosition("/b", modified, 600)).toBeNull();
    expect(loadPosition("/c", modified, Infinity)).toBeNull();
  });
});
