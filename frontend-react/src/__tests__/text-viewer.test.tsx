import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ace } from "ace-builds";
import "@/i18n";
import { useAuthStore } from "@/stores/auth";
import FileViewer from "@/viewers/FileViewer";
import { findViewer } from "@/viewers/select";
import { sharedFile, userFile } from "@/viewers/sources";
import { modeFor, themeFor } from "@/viewers/text/ace";
import {
  BinaryContentError,
  loadText,
  PART,
  SERVER_TEXT_LIMIT,
} from "@/viewers/text/load";
import TextViewer from "@/viewers/text/TextViewer";

const modified = "2026-01-02T03:04:05Z";

function resource(
  name: string,
  spec: Partial<ResourceBase> & { content?: string } = {}
) {
  return {
    path: `/src/${name}`,
    name,
    size: 1234,
    extension: /\.[^.]*$/.exec(name)?.[0] ?? "",
    modified,
    mode: 420,
    isDir: false,
    isSymlink: false,
    type: "text",
    ...spec,
  } as ResourceBase & { content?: string };
}

const file = (name: string, spec?: Parameters<typeof resource>[1]) =>
  userFile(resource(name, spec));

const origin = window.location.origin;
const raw = (name: string) =>
  `${origin}/api/raw/src/${encodeURIComponent(name)}?inline=true`;

const encode = (text: string) => new TextEncoder().encode(text);

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

/** Answers every request from `body`, honoring the Range header. */
function serve(body: Uint8Array, { ranges = true } = {}) {
  fetchMock.mockImplementation(async (_url, init) => {
    const range = (init?.headers as Record<string, string> | undefined)?.Range;
    if (!ranges || range === undefined) {
      return new Response(body.slice(), { status: 200 });
    }
    const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(range) ?? [];
    const start = from === "" ? body.length - Number(to) : Number(from);
    const end = from === "" || to === "" ? body.length : Number(to) + 1;
    return new Response(body.slice(start, end), { status: 206 });
  });
}

/** The Ace editor the viewer made. */
async function editor(): Promise<Ace.Editor> {
  const element = await screen.findByTestId("text-editor");
  return (element as unknown as { env: { editor: Ace.Editor } }).env.editor;
}

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>();
  serve(encode("served\n"));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  useAuthStore.setState({ user: null });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("loading text", () => {
  it("takes a user's text file from the content the server sent", async () => {
    const loaded = await loadText(file("main.go", { content: "package main" }));
    expect(loaded).toEqual({ kind: "whole", text: "package main" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads a shared text file whole from its inline URL", async () => {
    const shared = sharedFile(
      { hash: "abc", token: "tok" },
      resource("notes.txt") as Resource
    );
    const loaded = await loadText(shared);
    expect(loaded).toEqual({ kind: "whole", text: "served\n" });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe(shared.inlineURL);
    expect(fetchMock.mock.calls[0][1]).not.toHaveProperty("headers");
  });

  it("reads a file of another type whole when it is text", async () => {
    serve(encode("let a = 1;\n"));
    const loaded = await loadText(file("app.ts", { type: "video" }));
    expect(loaded).toEqual({ kind: "whole", text: "let a = 1;\n" });
    expect(fetchMock.mock.calls[0][0]).toBe(raw("app.ts"));
  });

  it("gives up on binary content, from its first bytes", async () => {
    const video = new Uint8Array(64 * 1024).fill(0x47);
    video[4] = 0;
    serve(video);
    await expect(
      loadText(file("clip.ts", { type: "video", size: video.length }))
    ).rejects.toBeInstanceOf(BinaryContentError);

    // Above the limit, before the tail is asked for.
    fetchMock.mockClear();
    await expect(
      loadText(file("huge.ts", { type: "video", size: 1 << 30 }))
    ).rejects.toBeInstanceOf(BinaryContentError);
    expect(fetchMock).toHaveBeenCalledOnce();

    // A text MIME type the host gives a binary file, which the server reads
    // into `content` without testing it.
    await expect(
      loadText(file("clip.ts", { content: "G\u0000\u0011\u0010" }))
    ).rejects.toBeInstanceOf(BinaryContentError);
  });

  it("reads the first and last MiB of a file over the server's limit, in whole lines", async () => {
    const line = "0123456789abcdef0123456789abcde\n"; // 32 bytes
    const size = SERVER_TEXT_LIMIT + 4 * PART;
    // The cut falls in the middle of a line at both ends.
    const body = encode("x".repeat(5) + line.repeat(size / 32));
    serve(body);
    const loaded = await loadText(
      file("server.log", { type: "blob", size: body.length })
    );
    expect(fetchMock.mock.calls.map(([, init]) => init?.headers)).toEqual([
      { Range: `bytes=0-${PART - 1}` },
      { Range: `bytes=-${PART}` },
    ]);
    if (loaded.kind !== "ends") throw new Error(loaded.kind);
    expect(loaded.head.startsWith("xxxxx" + line)).toBe(true);
    expect(loaded.head.endsWith("\n")).toBe(true);
    expect(loaded.tail.startsWith(line)).toBe(true);
    expect(loaded.tail.endsWith(line)).toBe(true);
    expect(loaded.omitted).toBe(
      body.length - encode(loaded.head).length - encode(loaded.tail).length
    );
  });

  it("shows only the start when the server ignores the Range", async () => {
    const body = encode("line\n".repeat((SERVER_TEXT_LIMIT + PART) / 5));
    serve(body, { ranges: false });
    const loaded = await loadText(
      file("server.log", { type: "blob", size: body.length })
    );
    if (loaded.kind !== "ends") throw new Error(loaded.kind);
    expect(encode(loaded.head).length).toBe(5 * Math.floor(PART / 5));
    expect(loaded.tail).toBe("");
  });
});

describe("modes and themes", () => {
  it("picks the mode from the file name, or plain text where it is not bundled", () => {
    expect(modeFor("app.ts")).toBe("ace/mode/typescript");
    expect(modeFor("main.go")).toBe("ace/mode/golang");
    expect(modeFor("Dockerfile")).toBe("ace/mode/dockerfile");
    expect(modeFor("index.php")).toBe("ace/mode/text");
    expect(modeFor("server.log")).toBe("ace/mode/text");
  });

  it("takes the user's theme, else one for the color scheme", () => {
    expect(themeFor("monokai", false)).toBe("ace/theme/monokai");
    expect(themeFor("ace/theme/dracula", false)).toBe("ace/theme/dracula");
    expect(themeFor("", false)).toBe("ace/theme/chrome");
    expect(themeFor(undefined, true)).toBe("ace/theme/twilight");
    expect(themeFor("no-such-theme", true)).toBe("ace/theme/twilight");
  });
});

describe("the text viewer", () => {
  it("shows the content read-only in Ace with the file's mode", async () => {
    render(
      <TextViewer
        file={file("main.go", { content: "package main\n" })}
        onFail={() => {}}
      />
    );
    const ace = await editor();
    expect(ace.getValue()).toBe("package main\n");
    expect(ace.getReadOnly()).toBe(true);
    expect(ace.getOption("useWorker")).toBe(false);
    await vi.waitFor(() =>
      expect(ace.getOption("mode")).toBe("ace/mode/golang")
    );
    await vi.waitFor(() => expect(ace.getTheme()).toBe("ace/theme/chrome"));
    expect(ace.commands.byName.gotoline).toBeUndefined();
    expect(ace.commands.byName.find).toBeDefined();
  });

  it("uses the user's Ace theme", async () => {
    useAuthStore.setState({
      user: { aceEditorTheme: "monokai" } as IUser,
    });
    render(
      <TextViewer file={file("a.txt", { content: "a" })} onFail={() => {}} />
    );
    const ace = await editor();
    await vi.waitFor(() => expect(ace.getTheme()).toBe("ace/theme/monokai"));
  });

  it("wraps lines until told not to, and remembers it", async () => {
    const { unmount } = render(
      <TextViewer file={file("a.txt", { content: "a" })} onFail={() => {}} />
    );
    const ace = await editor();
    expect(ace.getOption("wrap")).not.toBe("off");
    const toggle = screen.getByRole("button", { name: "Wrap lines" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(toggle);
    expect(ace.getOption("wrap")).toBe("off");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    unmount();

    render(
      <TextViewer file={file("b.txt", { content: "b" })} onFail={() => {}} />
    );
    expect((await editor()).getOption("wrap")).toBe("off");
  });

  it("shows both ends of a large file, without line numbers after the cut", async () => {
    const body = encode("head\n".repeat((SERVER_TEXT_LIMIT + 4 * PART) / 5));
    serve(body);
    render(
      <TextViewer
        file={file("server.log", { type: "blob", size: body.length })}
        onFail={() => {}}
      />
    );
    const ace = await editor();
    expect(
      screen.getByText("Showing the first and last 1 MiB of this 14 MiB file.")
    ).toBeTruthy();
    const lines = ace.session.getLength();
    const headLines = Math.floor(PART / 5); // the last line was cut short
    expect(ace.session.getLine(headLines)).toMatch(
      /^\[… 12 MiB not shown …\]$/
    );
    const gutter = (
      ace.session as unknown as {
        gutterRenderer: { getText: (s: unknown, row: number) => string };
      }
    ).gutterRenderer;
    expect(gutter.getText(ace.session, 0)).toBe("1");
    expect(gutter.getText(ace.session, headLines - 1)).toBe(String(headLines));
    expect(gutter.getText(ace.session, headLines)).toBe("");
    expect(gutter.getText(ace.session, lines - 1)).toBe("");
  });
});

describe("the text entry of the registry", () => {
  it("takes text, code that arrives as another type, and large text", () => {
    const id = (spec: Pick<ResourceBase, "extension" | "type">) =>
      findViewer(spec)?.id;
    expect(id({ extension: ".go", type: "text" })).toBe("text");
    expect(id({ extension: "", type: "textImmutable" })).toBe("text");
    expect(id({ extension: ".ts", type: "video" })).toBe("text");
    expect(id({ extension: ".log", type: "blob" })).toBe("text");
    expect(id({ extension: ".bin", type: "blob" })).toBeUndefined();
    expect(id({ extension: ".mp4", type: "video" })).toBe("video");
  });

  it("shows the download card for binary content and refused files", async () => {
    const video = new Uint8Array(16 * 1024);
    serve(video);
    const { unmount } = render(
      <FileViewer
        file={file("clip.ts", { type: "video", size: video.length })}
        canView
      />
    );
    expect(
      await screen.findByText("Preview is not available for this file.")
    ).toBeTruthy();
    unmount();

    fetchMock.mockImplementation(
      async () => new Response(null, { status: 202 })
    );
    render(
      <FileViewer
        file={sharedFile({ hash: "abc" }, resource("notes.txt") as Resource)}
        canView
      />
    );
    expect(
      await screen.findByText("You don't have permissions to access this.")
    ).toBeTruthy();
  });

  it("opens a text file in the viewer", async () => {
    render(
      <FileViewer
        file={file("README", { type: "textImmutable", content: "hello" })}
        canView
      />
    );
    expect((await editor()).getValue()).toBe("hello");
  });
});
