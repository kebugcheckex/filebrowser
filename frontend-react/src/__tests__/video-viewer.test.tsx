import { act, fireEvent, render, screen } from "@testing-library/react";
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
    expect(element.controls).toBe(true);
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

  it("changes the speed, which holds for the next video", () => {
    const { unmount } = render(
      <VideoViewer file={file("a.mp4")} onFail={() => {}} />
    );
    loadMetadata(video("a.mp4"));
    fireEvent.click(screen.getByRole("button", { name: /Playback speed/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "2×" }));
    expect(video("a.mp4").playbackRate).toBe(2);
    unmount();

    render(<VideoViewer file={file("b.mp4")} onFail={() => {}} />);
    expect(video("b.mp4").playbackRate).toBe(2);
    expect(
      screen.getByRole("button", { name: "Playback speed: 2×" })
    ).toBeTruthy();
    fireEvent.keyDown(window, { key: "<" });
    expect(video("b.mp4").playbackRate).toBe(1.5);
    // Back to normal for the other tests.
    fireEvent.click(screen.getByRole("button", { name: /Playback speed/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "1×" }));
    expect(video("b.mp4").playbackRate).toBe(1);
  });

  it("skips, plays and mutes with the buttons and the keys", () => {
    render(<VideoViewer file={file("movie.mp4")} onFail={() => {}} />);
    const element = video("movie.mp4");
    const back = screen.getByRole("button", { name: "Back 10 seconds" });
    expect((back as HTMLButtonElement).disabled).toBe(true);
    loadMetadata(element);
    element.currentTime = 100;

    fireEvent.click(screen.getByRole("button", { name: "Forward 10 seconds" }));
    expect(element.currentTime).toBe(110);
    fireEvent.click(back);
    expect(element.currentTime).toBe(100);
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
    fireEvent.keyDown(back, { key: " " });
    expect(play).toHaveBeenCalledTimes(2);
    // With Ctrl, the key is someone else's.
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(play).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: "m" });
    expect(element.muted).toBe(true);
  });

  it("toggles picture-in-picture where the browser has it", async () => {
    Object.defineProperty(document, "pictureInPictureEnabled", {
      value: true,
      configurable: true,
    });
    const request = vi.fn(() => Promise.resolve({} as PictureInPictureWindow));
    Object.defineProperty(
      HTMLVideoElement.prototype,
      "requestPictureInPicture",
      {
        value: request,
        configurable: true,
      }
    );
    try {
      render(<VideoViewer file={file("movie.mp4")} onFail={() => {}} />);
      const element = video("movie.mp4");
      loadMetadata(element);
      const button = screen.getByRole("button", {
        name: "Picture in picture",
      });
      fireEvent.click(button);
      expect(request).toHaveBeenCalledOnce();
      act(() => {
        element.dispatchEvent(new Event("enterpictureinpicture"));
      });
      expect(button.getAttribute("aria-pressed")).toBe("true");
      act(() => {
        element.dispatchEvent(new Event("leavepictureinpicture"));
      });
      expect(button.getAttribute("aria-pressed")).toBe("false");
    } finally {
      Reflect.deleteProperty(document, "pictureInPictureEnabled");
      Reflect.deleteProperty(
        HTMLVideoElement.prototype,
        "requestPictureInPicture"
      );
    }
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
