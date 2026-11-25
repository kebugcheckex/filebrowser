import { fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import PropertiesDialog from "@/components/files/properties/PropertiesDialog";
import { useAuthStore } from "@/stores/auth";
import { testPermissions } from "@/test/jwt";

/** A stand-in for pdf.js: the documents it opens, and how they answer. */
const pdf = vi.hoisted(() => {
  const state = {
    opened: [] as Record<string, unknown>[],
    destroyed: 0,
    answer: "document" as "document" | "password" | "broken",
    info: {} as Record<string, unknown>,
  };
  const getDocument = (params: Record<string, unknown>) => {
    state.opened.push(params);
    let fail: (error: Error) => void = () => {};
    const task = {
      onPassword: null as null | ((update: unknown, reason: number) => void),
      promise: new Promise((resolve, reject) => {
        fail = reject;
        queueMicrotask(() => {
          if (state.answer === "password") {
            task.onPassword?.(() => {}, 1);
          } else if (state.answer === "broken") {
            reject(new Error("Invalid PDF structure"));
          } else {
            resolve({
              numPages: 12,
              getMetadata: async () => ({ info: state.info, metadata: null }),
            });
          }
        });
      }),
      destroy: async () => {
        state.destroyed++;
        fail(new Error("Worker was destroyed"));
      },
    };
    return task;
  };
  return { state, getDocument };
});

vi.mock("@/viewers/pdf/pdfjs", () => ({
  pdfjsLib: {
    getDocument: pdf.getDocument,
    PDFDateString: {
      toDateObject: (value: string) =>
        /^D:(\d{4})(\d{2})(\d{2})/.test(value)
          ? new Date(
              Date.UTC(
                +value.slice(2, 6),
                +value.slice(6, 8) - 1,
                +value.slice(8, 10),
                12
              )
            )
          : null,
    },
  },
  documentParameters: (url: string) => ({ url }),
  startWorker: () => {},
}));

let requests: string[];
let answers: Record<string, () => Response>;

beforeEach(() => {
  requests = [];
  answers = {};
  pdf.state.opened = [];
  pdf.state.destroyed = 0;
  pdf.state.answer = "document";
  pdf.state.info = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      return answers[url]?.() ?? new Response("", { status: 404 });
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  useAuthStore.getState().clearUser();
});

function signIn(download = true, admin = false) {
  useAuthStore.setState({
    jwt: "token",
    user: {
      id: 1,
      username: "alice",
      locale: "en",
      perm: { ...testPermissions, download, admin },
    } as IUser,
  });
}

function item(name: string, type: string): ResourceBase {
  return {
    path: `/${name}`,
    name,
    url: `/files/${name}`,
    size: 2048,
    extension: /\.[^.]*$/.exec(name)?.[0] ?? "",
    modified: "2026-01-02T03:04:05Z",
    mode: 420,
    isDir: false,
    isSymlink: false,
    type,
  } as ResourceBase;
}

function open(file: ResourceBase) {
  const router = createMemoryRouter([
    {
      path: "*",
      element: <PropertiesDialog items={[file]} onClose={() => {}} />,
    },
  ]);
  render(<RouterProvider router={router} />);
  return screen.findByRole("dialog", { name: "Properties" });
}

const property = (dialog: HTMLElement, label: string) =>
  within(dialog).queryByText(label, { selector: "dt" })?.nextElementSibling
    ?.textContent ?? null;

/** The values of a label that every stream has. */
const values = (dialog: HTMLElement, label: string) =>
  within(dialog)
    .queryAllByText(label, { selector: "dt" })
    .map((dt) => dt.nextElementSibling?.textContent ?? null);

async function openDetails(dialog: HTMLElement) {
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Details" }));
  return within(dialog).getByRole("tabpanel");
}

const details = (path: string, body: ResourceDetails) => {
  answers[`/api/details${path}`] = () => Response.json(body);
};

describe("the Details tab", () => {
  it("shows what the server read from a photo", async () => {
    signIn();
    details("/photo.jpg", {
      image: {
        width: 4032,
        height: 3024,
        format: "jpeg",
        colorModel: "YCbCr",
        exif: {
          make: "Apple",
          model: "iPhone 6 Plus",
          lens: "iPhone 6 Plus back camera 4.15mm f/2.2",
          taken: "2015-10-02T14:32:29",
          exposure: "1/2198",
          fNumber: 2.2,
          iso: 32,
          focalLength: 4.15,
          orientation: 6,
          gps: { lat: 13.751578, lon: 100.492639, alt: 10.6 },
        },
      },
    });
    const panel = await openDetails(await open(item("photo.jpg", "image")));

    expect(await within(panel).findByText("Image")).toBeTruthy();
    expect(property(panel, "Dimensions")).toBe("4,032 × 3,024 pixels");
    expect(property(panel, "Format")).toBe("JPEG");
    expect(property(panel, "Orientation")).toBe("Rotated 90° clockwise");
    expect(property(panel, "Camera model")).toBe("Apple iPhone 6 Plus");
    expect(property(panel, "Date taken")).toContain("2015");
    expect(property(panel, "Exposure time")).toBe("1/2198 s");
    expect(property(panel, "Aperture")).toBe("f/2.2");
    expect(property(panel, "ISO")).toBe("32");
    expect(property(panel, "Focal length")).toBe("4.15 mm");
    expect(property(panel, "Coordinates")).toBe("13.751578, 100.492639");
    expect(property(panel, "Altitude")).toBe("10.6 m");
    expect(requests).toContain("/api/details/photo.jpg");
  });

  it("does not repeat the make in the camera model", async () => {
    signIn();
    details("/a.jpg", {
      image: { exif: { make: "Canon", model: "Canon EOS R5" } },
    });
    const panel = await openDetails(await open(item("a.jpg", "image")));
    await within(panel).findByText("Camera");
    expect(property(panel, "Camera model")).toBe("Canon EOS R5");
  });

  it("shows the lines and encoding of a text file", async () => {
    signIn();
    details("/notes.txt", {
      text: {
        lines: 120000,
        lineEnding: "crlf",
        bom: true,
        encoding: "utf-8",
        truncated: true,
      },
    });
    const panel = await openDetails(await open(item("notes.txt", "text")));

    await within(panel).findByText("Text");
    expect(property(panel, "Lines")).toBe("At least 120,000");
    expect(property(panel, "Line endings")).toBe("CRLF (Windows)");
    expect(property(panel, "Encoding")).toBe("UTF-8");
    expect(property(panel, "Byte order mark")).toBe("Yes");
    expect(
      within(panel).getByText("Only the first 10 MiB were read.")
    ).toBeTruthy();
  });

  it("shows the entries of a zip archive", async () => {
    signIn();
    details("/backup.zip", {
      archive: {
        format: "zip",
        entries: 311,
        uncompressedSize: 2 ** 40,
        encrypted: false,
      },
    });
    const panel = await openDetails(await open(item("backup.zip", "blob")));

    await within(panel).findByText("Archive");
    expect(property(panel, "Entries")).toBe("311");
    expect(property(panel, "Uncompressed size")).toContain(
      "1,099,511,627,776 bytes"
    );
    expect(property(panel, "Encrypted")).toBe("No");
  });

  it("says so when the details cannot be loaded", async () => {
    signIn();
    answers["/api/details/photo.jpg"] = () =>
      new Response("boom", { status: 500 });
    const panel = await openDetails(await open(item("photo.jpg", "image")));
    expect(
      await within(panel).findByText("The details could not be loaded.")
    ).toBeTruthy();
  });

  it("says so when there is nothing to say", async () => {
    signIn();
    details("/photo.jpg", {});
    const panel = await openDetails(await open(item("photo.jpg", "image")));
    expect(
      await within(panel).findByText("There are no details about this file.")
    ).toBeTruthy();
  });

  it("is offered for another file only when the server has details", async () => {
    signIn();
    details("/data.bin", {});

    const dialog = await open(item("data.bin", "blob"));
    await vi.waitFor(() => expect(requests).toContain("/api/details/data.bin"));
    expect(
      await within(dialog).findByRole("tab", { name: "Checksums" })
    ).toBeTruthy();
    expect(within(dialog).queryByRole("tab", { name: "Details" })).toBeNull();
  });

  it("appears when the server describes a file of no known kind", async () => {
    signIn();
    details("/script", { text: { lines: 3, bom: false, truncated: false } });
    const panel = await openDetails(await open(item("script", "blob")));
    await within(panel).findByText("Text");
    expect(property(panel, "Lines")).toBe("3");
    expect(property(panel, "Encoding")).toBe("Not UTF-8");
  });

  it("is hidden, and nothing is read, without the download permission", async () => {
    signIn(false);
    const dialog = await open(item("photo.jpg", "image"));
    expect(within(dialog).queryByRole("tab")).toBeNull();
    expect(requests.some((url) => url.startsWith("/api/details"))).toBe(false);
  });
});

describe("the Details tab of audio and video", () => {
  it("shows what ffprobe read from a video", async () => {
    signIn();
    details("/clip.mp4", {
      media: {
        duration: 3725.4,
        container: "mov,mp4,m4a,3gp,3g2,mj2",
        bitRate: 12_345_678,
        chapters: 2,
        tags: { title: "Holiday", artist: "Alice" },
        streams: [
          {
            kind: "video",
            codec: "h264",
            profile: "High",
            width: 1920,
            height: 1080,
            frameRate: "30000/1001",
            pixelFormat: "yuv420p",
          },
          {
            kind: "audio",
            codec: "aac",
            profile: "LC",
            channels: 2,
            channelLayout: "stereo",
            sampleRate: 48000,
            bitRate: 128_000,
            language: "eng",
          },
          { kind: "audio", codec: "opus", channels: 6, sampleRate: 44100 },
          { kind: "data" },
        ],
      },
    });
    const panel = await openDetails(await open(item("clip.mp4", "video")));

    expect(await within(panel).findByText("Media")).toBeTruthy();
    expect(property(panel, "Duration")).toBe("1:02:05");
    expect(property(panel, "Container")).toBe("MP4 / QuickTime");
    expect(property(panel, "Chapters")).toBe("2");
    expect(property(panel, "Title")).toBe("Holiday");
    expect(property(panel, "Artist")).toBe("Alice");
    expect(within(panel).getByText("Video")).toBeTruthy();
    expect(values(panel, "Codec")).toEqual(["H264 (High)", "AAC (LC)", "OPUS"]);
    expect(property(panel, "Dimensions")).toBe("1,920 × 1,080 pixels");
    expect(property(panel, "Frame rate")).toBe("29.97 fps");
    expect(property(panel, "Pixel format")).toBe("yuv420p");
    expect(within(panel).getByText("Audio 1")).toBeTruthy();
    expect(within(panel).getByText("Audio 2")).toBeTruthy();
    expect(values(panel, "Channels")).toEqual(["stereo", "6 channels"]);
    expect(values(panel, "Sample rate")).toEqual(["48 kHz", "44.1 kHz"]);
    expect(values(panel, "Bit rate")).toEqual(["12.3 Mb/s", "128 kb/s"]);
    expect(property(panel, "Language")).toBe("English");
    // A data stream, such as a timecode, is left out.
    expect(within(panel).queryByText("Data")).toBeNull();
  });

  it("labels the cover art of a song", async () => {
    signIn();
    details("/song.mp3", {
      media: {
        duration: 62,
        container: "mp3",
        streams: [
          { kind: "audio", codec: "mp3", channels: 1, sampleRate: 44100 },
          {
            kind: "video",
            codec: "mjpeg",
            width: 500,
            height: 500,
            frameRate: "90000/1",
            cover: true,
          },
        ],
      },
    });
    const panel = await openDetails(await open(item("song.mp3", "audio")));
    expect(await within(panel).findByText("Cover art")).toBeTruthy();
    expect(within(panel).queryByText("Video")).toBeNull();
    expect(within(panel).queryByText("Tags")).toBeNull();
    expect(property(panel, "Duration")).toBe("1:02");
    expect(property(panel, "Container")).toBe("MP3");
    expect(property(panel, "Channels")).toBe("1 channel");
    expect(property(panel, "Sample rate")).toBe("44.1 kHz");
    expect(property(panel, "Frame rate")).toBeNull();
  });

  it("tells an admin that ffprobe is missing", async () => {
    signIn(true, true);
    details("/clip.mp4", { unavailable: ["media"] });
    const panel = await openDetails(await open(item("clip.mp4", "video")));
    expect(
      await within(panel).findByText(/Install ffprobe on the server/)
    ).toBeTruthy();
  });

  it("does not tell another user that ffprobe is missing", async () => {
    signIn();
    details("/clip.mp4", { unavailable: ["media"] });
    const dialog = await open(item("clip.mp4", "video"));
    await vi.waitFor(() => expect(requests).toContain("/api/details/clip.mp4"));
    expect(
      await within(dialog).findByRole("tab", { name: "Checksums" })
    ).toBeTruthy();
    expect(within(dialog).queryByRole("tab", { name: "Details" })).toBeNull();
    expect(within(dialog).queryByText(/ffprobe/)).toBeNull();
  });
});

describe("the Details tab of a PDF", () => {
  it("reads the document in the browser when the tab is opened", async () => {
    signIn();
    pdf.state.info = {
      PDFFormatVersion: "1.7",
      Title: "Annual report",
      Author: " Alice ",
      Subject: "",
      Producer: "LibreOffice",
      CreationDate: "D:20260312140310+01'00'",
      EncryptFilterName: null,
    };
    const dialog = await open(item("report.pdf", "pdf"));
    expect(pdf.state.opened).toHaveLength(0);

    const panel = await openDetails(dialog);
    await within(panel).findByText("Document");
    expect(property(panel, "Pages")).toBe("12");
    expect(property(panel, "Title")).toBe("Annual report");
    expect(property(panel, "Author")).toBe("Alice");
    expect(property(panel, "Subject")).toBeNull();
    expect(property(panel, "PDF producer")).toBe("LibreOffice");
    expect(property(panel, "Created")).toContain("2026");
    expect(property(panel, "PDF version")).toBe("1.7");
    expect(property(panel, "Encrypted")).toBe("No");

    expect(pdf.state.opened).toEqual([
      expect.objectContaining({
        url: expect.stringMatching(/\/api\/raw\/report\.pdf\?inline=true$/),
        disableAutoFetch: true,
      }),
    ]);
    // The server is not asked about a PDF.
    expect(requests.some((url) => url.startsWith("/api/details"))).toBe(false);

    // Going back and forth does not read it again.
    fireEvent.click(within(dialog).getByRole("tab", { name: "General" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "Details" }));
    expect(pdf.state.opened).toHaveLength(1);
  });

  it("does not ask for the password of a protected document", async () => {
    signIn();
    pdf.state.answer = "password";
    const panel = await openDetails(await open(item("report.pdf", "pdf")));
    expect(
      await within(panel).findByText(
        "This document is protected by a password."
      )
    ).toBeTruthy();
    expect(pdf.state.destroyed).toBeGreaterThan(0);
  });

  it("says so when the document cannot be read", async () => {
    signIn();
    pdf.state.answer = "broken";
    const panel = await openDetails(await open(item("report.pdf", "pdf")));
    expect(
      await within(panel).findByText("The details could not be loaded.")
    ).toBeTruthy();
  });
});
