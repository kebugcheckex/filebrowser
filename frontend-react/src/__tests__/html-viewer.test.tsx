import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ace } from "ace-builds";
import "@/i18n";
import FileViewer from "@/viewers/FileViewer";
import { frameURL, HTML_SANDBOX } from "@/viewers/html/frame";
import HtmlViewer from "@/viewers/html/HtmlViewer";
import { findViewer } from "@/viewers/select";
import { sharedFile, userFile } from "@/viewers/sources";

const origin = window.location.origin;
const modified = "2026-01-02T03:04:05Z";
const key = Date.parse(modified);

function resource(
  name: string,
  spec: Partial<ResourceBase> & { content?: string } = {}
) {
  return {
    path: `/site/${name}`,
    name,
    size: 1234,
    extension: /\.[^.]*$/.exec(name)?.[0] ?? "",
    modified,
    mode: 420,
    isDir: false,
    isSymlink: false,
    type: "text",
    url: `/files/site/${encodeURIComponent(name)}`,
    ...spec,
  } as Resource;
}

const file = (name: string, spec?: Parameters<typeof resource>[1]) =>
  userFile(resource(name, spec));

const view = (name: string) =>
  `${origin}/api/view/site/${encodeURIComponent(name)}?key=${key}`;

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

function respond(status: number) {
  fetchMock.mockImplementation(async () =>
    status === 202
      ? new Response(null, { status })
      : new Response(status < 300 ? "<" : "nope", { status })
  );
}

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>();
  respond(206);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the HTML viewer's registry entry", () => {
  it("takes HTML extensions ahead of the text viewer", () => {
    for (const extension of [".html", ".htm", ".HTML", ".htmls", ".htx"]) {
      expect(findViewer({ extension, type: "text" })?.id).toBe("html");
    }
    expect(findViewer({ extension: ".xml", type: "text" })?.id).toBe("text");
  });

  it("shows an .html file in the viewer", async () => {
    render(<FileViewer file={file("index.html")} canView />);
    const frame = await screen.findByTitle("index.html");
    expect(frame.getAttribute("src")).toBe(view("index.html"));
  });
});

describe("the HTML viewer", () => {
  it("shows the view URL in a sandboxed frame, after a one-byte probe", async () => {
    render(<HtmlViewer file={file("index.html")} onFail={() => {}} />);
    const frame = await screen.findByTitle("index.html");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame.getAttribute("src")).toBe(view("index.html"));
    expect(frame.getAttribute("sandbox")).toBe(HTML_SANDBOX);
    expect(frame.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]).toEqual([
      view("index.html"),
      expect.objectContaining({
        credentials: "same-origin",
        headers: { Range: "bytes=0-0" },
      }),
    ]);
  });

  it("shows a shared page from the public view handler, with its token", async () => {
    const shared = sharedFile(
      { hash: "abc", token: "tok" },
      resource("index.html", { path: "/index.html" })
    );
    render(<HtmlViewer file={shared} onFail={() => {}} />);
    const frame = await screen.findByTitle("index.html");
    expect(frame.getAttribute("src")).toBe(
      `${origin}/api/public/view/abc/index.html?token=tok&key=${key}`
    );
    expect(fetchMock.mock.calls[0][0]).toBe(frame.getAttribute("src"));
  });

  it("shows the download card for a page it may not or cannot load", async () => {
    respond(202);
    const { unmount } = render(
      <FileViewer file={file("secret.html")} canView />
    );
    expect(
      await screen.findByText("You don't have permissions to access this.")
    ).toBeTruthy();
    expect(screen.queryByTitle("secret.html")).toBeNull();
    unmount();

    respond(404);
    render(<FileViewer file={file("gone.html")} canView />);
    expect(
      await screen.findByText("Preview is not available for this file.")
    ).toBeTruthy();
    expect(screen.queryByTitle("gone.html")).toBeNull();
  });

  it("opens the page in a new tab without the opener", async () => {
    render(<HtmlViewer file={file("index.html")} onFail={() => {}} />);
    const link = await screen.findByRole("link", { name: "Open file" });
    expect(link.getAttribute("href")).toBe(view("index.html"));
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("shows the source in the text editor and goes back to the page", async () => {
    const page = file("index.html", {
      content: "<h1>Hi</h1><script>x()</script>\n",
    });
    render(<HtmlViewer file={page} onFail={() => {}} />);
    await screen.findByTitle("index.html");

    fireEvent.click(screen.getByRole("button", { name: "Show the source" }));
    const element = await screen.findByTestId("text-editor");
    const editor = (element as unknown as { env: { editor: Ace.Editor } }).env
      .editor;
    expect(editor.getValue()).toBe("<h1>Hi</h1><script>x()</script>\n");
    expect(screen.queryByTitle("index.html")).toBeNull();
    // The content came with the resource: only the probe was fetched.
    expect(fetchMock).toHaveBeenCalledOnce();

    const toggle = screen.getByRole("button", { name: "Show the source" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(await screen.findByTitle("index.html")).toBeTruthy();
    expect(screen.queryByTestId("text-editor")).toBeNull();
  });
});

describe("frameURL", () => {
  it("adds a key from the modification time and keeps the query", () => {
    expect(frameURL(`${origin}/api/view/a.html`, modified)).toBe(
      `${origin}/api/view/a.html?key=${key}`
    );
    expect(
      frameURL(`${origin}/api/public/view/h/a.html?token=t`, modified)
    ).toBe(`${origin}/api/public/view/h/a.html?token=t&key=${key}`);
    expect(frameURL(`${origin}/api/view/a.html`, "not a date")).toBe(
      `${origin}/api/view/a.html`
    );
  });
});
