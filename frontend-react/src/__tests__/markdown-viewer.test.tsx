import { act, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ace } from "ace-builds";
import "@/i18n";
import FileViewer from "@/viewers/FileViewer";
import { RENDER_LIMIT } from "@/viewers/markdown/MarkdownViewer";
import {
  findFragment,
  parseMarkdown,
  sanitize,
  type LinkBase,
} from "@/viewers/markdown/render";
import { findViewer } from "@/viewers/select";
import { sharedFile, userFile } from "@/viewers/sources";
import type { ViewerFile } from "@/viewers/types";

const origin = window.location.origin;

function resource(
  name: string,
  spec: Partial<ResourceBase> & { content?: string } = {}
) {
  return {
    path: `/docs/${name}`,
    name,
    size: 1234,
    extension: /\.[^.]*$/.exec(name)?.[0] ?? "",
    modified: "2026-01-02T03:04:05Z",
    mode: 420,
    isDir: false,
    isSymlink: false,
    type: "text",
    url: `/files/docs/${encodeURIComponent(name)}`,
    ...spec,
  } as Resource;
}

const file = (name: string, spec?: Parameters<typeof resource>[1]) =>
  userFile(resource(name, spec));

/** A sanitize base for a user's file at /files/docs/README.md. */
const base = (spec: Partial<LinkBase> = {}): LinkBase => ({
  inlineURL: `${origin}/api/raw/docs/README.md?inline=true`,
  page: { url: "/files/docs/README.md", root: "/files/" },
  href: (route) => `/v2${route}`,
  external: false,
  ...spec,
});

/** Parses, sanitizes, and returns the result as a DOM to query. */
async function rendered(markdown: string, spec?: Partial<LinkBase>) {
  const { html, blocked } = sanitize(await parseMarkdown(markdown), base(spec));
  const element = document.createElement("div");
  element.innerHTML = html;
  return { element, blocked };
}

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>(
    async () => new Response("# Served\n", { status: 200 })
  );
  vi.stubGlobal("fetch", fetchMock);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the markdown viewer's registry entry", () => {
  it("takes Markdown extensions ahead of the text viewer", () => {
    expect(findViewer({ extension: ".md", type: "text" })?.id).toBe("markdown");
    expect(findViewer({ extension: ".markdown", type: "blob" })?.id).toBe(
      "markdown"
    );
    expect(findViewer({ extension: ".MD", type: "text" })?.id).toBe("markdown");
    expect(findViewer({ extension: "", type: "text" })?.id).toBe("text");
  });
});

describe("rendering Markdown", () => {
  it("renders GitHub Flavored Markdown with GitHub's heading ids", async () => {
    const { element } = await rendered(
      "# Hello World\n\n- [x] done\n- [ ] todo\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n~~gone~~"
    );
    expect(element.querySelector("h1")?.id).toBe("user-content-hello-world");
    const boxes = element.querySelectorAll("input");
    expect(boxes).toHaveLength(2);
    expect([...boxes].every((box) => box.disabled)).toBe(true);
    expect(element.querySelector("td")?.textContent).toBe("1");
    expect(element.querySelector("del")?.textContent).toBe("gone");
  });

  it("renders math as MathML, with the TeX source hidden in its annotation", async () => {
    const { element } = await rendered("Inline $a^2$ and\n\n$$\\sum_i x_i$$");
    const math = element.querySelectorAll("math");
    expect(math).toHaveLength(2);
    expect(math[0].querySelector("msup")).not.toBeNull();
    expect(math[0].querySelector("annotation")?.textContent).toBe("a^2");
    expect(math[1].getAttribute("display")).toBe("block");
  });

  it("removes script, styles, forms, inline SVG, frames, and handlers", async () => {
    const { element } = await rendered(
      [
        "<script>alert(1)</script>",
        "<style>body { display: none }</style>",
        '<p style="position: fixed" onclick="alert(1)">text</p>',
        '<form action="https://evil.example"><input name="q"><button>go</button></form>',
        "<svg><circle r='5'/></svg>",
        '<iframe src="https://evil.example"></iframe>',
        '<a href="javascript:alert(1)">js</a>',
        '<img src="x.png" onerror="alert(1)" srcset="y.png 2x">',
        '<table background="https://evil.example/bg.png"><tr><td>t</td></tr></table>',
        '<a data-route="/files/other" href="https://example.com">data</a>',
        '<a name="location">anchor</a>',
      ].join("\n\n")
    );
    expect(
      element.querySelector("script, style, form, button, svg, iframe")
    ).toBeNull();
    expect(element.querySelector("input")).toBeNull();
    expect(element.querySelector("[style], [onclick], [onerror]")).toBeNull();
    expect(element.querySelector("[srcset], [background]")).toBeNull();
    const links = element.querySelectorAll("a");
    expect(links[0].hasAttribute("href")).toBe(false);
    expect(links[1].hasAttribute("data-route")).toBe(false);
    expect(links[2].getAttribute("name")).toBe("user-content-location");
  });

  it("resolves relative sources against the inline URL, keeping its query", async () => {
    const { element } = await rendered(
      "![a](images/a.png) ![b](../b.png?v=2) ![c](/abs.png) ![d](data:image/png;base64,AA==)"
    );
    const sources = [...element.querySelectorAll("img")].map((img) =>
      img.getAttribute("src")
    );
    expect(sources).toEqual([
      `${origin}/api/raw/docs/images/a.png?inline=true`,
      `${origin}/api/raw/b.png?v=2&inline=true`,
      `${origin}/abs.png`,
      "data:image/png;base64,AA==",
    ]);
    expect(element.querySelector("img")?.getAttribute("loading")).toBe("lazy");

    // A share's token comes along.
    const shared = await rendered("![a](a.png)", {
      inlineURL: `${origin}/api/public/dl/abc/docs/README.md?inline=true&token=tok`,
    });
    expect(shared.element.querySelector("img")?.getAttribute("src")).toBe(
      `${origin}/api/public/dl/abc/docs/a.png?inline=true&token=tok`
    );
  });

  it("leaves out images from other sites until they are allowed", async () => {
    const markdown =
      "![badge](https://img.example/badge.svg) ![local](a.png) <img src='//cdn.example/x.png'>";
    const blocked = await rendered(markdown);
    expect(blocked.blocked).toBe(2);
    const images = blocked.element.querySelectorAll("img");
    expect(images[0].hasAttribute("src")).toBe(false);
    expect(images[0].hasAttribute("data-blocked")).toBe(true);
    expect(images[1].getAttribute("src")).toContain("/api/raw/docs/a.png");
    expect(images[2].hasAttribute("src")).toBe(false);

    const allowed = await rendered(markdown, { external: true });
    expect(allowed.blocked).toBe(0);
    const first = allowed.element.querySelector("img");
    expect(first?.getAttribute("src")).toBe("https://img.example/badge.svg");
    expect(first?.getAttribute("referrerpolicy")).toBe("no-referrer");
  });

  it("opens relative links in the app, inside the scope only", async () => {
    const { element } = await rendered(
      [
        "[sibling](guide.md)",
        "[deeper](sub/page%20one.md#intro)",
        "[up](../)",
        "[root](../../)",
        "[escape](../../../../etc/passwd)",
        "[absolute](/etc/passwd)",
        "[self](README.md#usage)",
        "[fragment](#usage)",
        "[site](https://example.com/page)",
        "[mail](mailto:someone@example.com)",
      ].join(" ")
    );
    const links = [...element.querySelectorAll("a")].map((a) => ({
      href: a.getAttribute("href"),
      route: a.getAttribute("data-route"),
      target: a.getAttribute("target"),
      rel: a.getAttribute("rel"),
    }));
    expect(links).toEqual([
      {
        href: "/v2/files/docs/guide.md",
        route: "/files/docs/guide.md",
        target: null,
        rel: null,
      },
      {
        href: "/v2/files/docs/sub/page%20one.md#intro",
        route: "/files/docs/sub/page%20one.md#intro",
        target: null,
        rel: null,
      },
      { href: "/v2/files/", route: "/files/", target: null, rel: null },
      { href: null, route: null, target: null, rel: null },
      { href: null, route: null, target: null, rel: null },
      { href: null, route: null, target: null, rel: null },
      { href: "#usage", route: null, target: null, rel: null },
      { href: "#usage", route: null, target: null, rel: null },
      {
        href: "https://example.com/page",
        route: null,
        target: "_blank",
        rel: "noopener noreferrer",
      },
      {
        href: "mailto:someone@example.com",
        route: null,
        target: null,
        rel: null,
      },
    ]);
  });

  it("keeps a share's links inside the share", async () => {
    const page = { url: "/share/abc/docs/README.md", root: "/share/abc/" };
    const { element } = await rendered("[a](a.md) [up](../../other/)", {
      page,
    });
    const links = element.querySelectorAll("a");
    expect(links[0].getAttribute("data-route")).toBe("/share/abc/docs/a.md");
    expect(links[1].hasAttribute("href")).toBe(false);

    // Without a page, relative links go nowhere.
    const none = await rendered("[a](a.md)", { page: undefined });
    expect(none.element.querySelector("a")?.hasAttribute("href")).toBe(false);
  });

  it("finds the heading or anchor a fragment points to", async () => {
    const { element } = await rendered(
      "# Getting Started\n\n<a name='legacy'></a>\n\n## Ünïcode"
    );
    expect(findFragment(element, "getting-started")?.localName).toBe("h1");
    expect(findFragment(element, "Getting-Started")?.localName).toBe("h1");
    expect(findFragment(element, "legacy")?.localName).toBe("a");
    expect(findFragment(element, "%C3%BCn%C3%AFcode")?.localName).toBe("h2");
    expect(findFragment(element, "missing")).toBeNull();
  });
});

/** Shows `viewerFile` on a file route, as the file page does. */
function show(viewerFile: ViewerFile, path = "/files/docs/README.md") {
  const router = createMemoryRouter(
    [
      {
        path: "*",
        element: (
          <FileViewer key={viewerFile.inlineURL} file={viewerFile} canView />
        ),
      },
    ],
    { initialEntries: [path] }
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe("the markdown viewer", () => {
  it("renders a user's file from its content without a request", async () => {
    show(file("README.md", { content: "# Title\n\nSome *text*." }));
    const content = await screen.findByTestId("markdown");
    expect(content.querySelector("h1")?.textContent).toBe("Title");
    expect(content.querySelector("em")?.textContent).toBe("text");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches a shared file from its inline URL", async () => {
    const shared = sharedFile(
      { hash: "abc", token: "tok" },
      resource("README.md", { url: "/share/abc/README.md" })
    );
    show(shared, "/share/abc/README.md");
    const content = await screen.findByTestId("markdown");
    expect(content.querySelector("h1")?.textContent).toBe("Served");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe(shared.inlineURL);
  });

  it("opens a relative link in the app, and leaves modified clicks alone", async () => {
    const router = show(
      file("README.md", { content: "[Guide](guide.md#setup)" })
    );
    const link = await screen.findByRole("link", { name: "Guide" });
    expect(link.getAttribute("href")).toBe("/files/docs/guide.md#setup");

    // What the viewer did with the click, before jsdom would follow it.
    let prevented: boolean | undefined;
    const record = (event: Event) => {
      prevented = event.defaultPrevented;
      event.preventDefault();
    };
    window.addEventListener("click", record);
    try {
      fireEvent.click(link, { ctrlKey: true });
      expect(prevented).toBe(false);
      expect(router.state.location.pathname).toBe("/files/docs/README.md");

      fireEvent.click(link);
      expect(prevented).toBe(true);
    } finally {
      window.removeEventListener("click", record);
    }
    expect(router.state.location.pathname).toBe("/files/docs/guide.md");
    expect(router.state.location.hash).toBe("#setup");
  });

  it("scrolls to a fragment, from a link or from the location", async () => {
    show(
      file("README.md", {
        content: "[Jump](#usage)\n\n## Usage\n\ntext",
      }),
      "/files/docs/README.md#usage"
    );
    const content = await screen.findByTestId("markdown");
    const heading = content.querySelector("h2");
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    expect(scroll.mock.contexts).toContain(heading);

    scroll.mockClear();
    fireEvent.click(screen.getByRole("link", { name: "Jump" }));
    expect(scroll.mock.contexts).toEqual([heading]);
  });

  it("loads images from other sites when asked", async () => {
    show(
      file("README.md", {
        content: "![badge](https://img.example/badge.svg)",
      })
    );
    const content = await screen.findByTestId("markdown");
    expect(content.querySelector("img")?.hasAttribute("src")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Load them" }));
    expect(content.querySelector("img")?.getAttribute("src")).toBe(
      "https://img.example/badge.svg"
    );
    expect(screen.queryByRole("button", { name: "Load them" })).toBeNull();
  });

  it("shows the source in the text editor", async () => {
    show(file("README.md", { content: "# Title\n" }));
    await screen.findByTestId("markdown");
    fireEvent.click(screen.getByRole("button", { name: "Show the source" }));
    const element = await screen.findByTestId("text-editor");
    const editor = (element as unknown as { env: { editor: Ace.Editor } }).env
      .editor;
    expect(editor.getValue()).toBe("# Title\n");
    expect(screen.queryByTestId("markdown")).toBeNull();
    expect(screen.getByRole("button", { name: "Wrap lines" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show the source" }));
    expect(await screen.findByTestId("markdown")).toBeTruthy();
  });

  it("shows a file over the render limit as text", async () => {
    show(
      file("huge.md", {
        size: RENDER_LIMIT + 1,
        content: "# Not rendered\n",
      })
    );
    const element = await screen.findByTestId("text-editor");
    const editor = (element as unknown as { env: { editor: Ace.Editor } }).env
      .editor;
    expect(editor.getValue()).toBe("# Not rendered\n");
    expect(screen.queryByTestId("markdown")).toBeNull();
  });

  it("shows the download card for a refused or binary file", async () => {
    fetchMock.mockImplementation(
      async () => new Response(null, { status: 202 })
    );
    show(
      sharedFile(
        { hash: "abc" },
        resource("README.md", { url: "/share/abc/README.md" })
      ),
      "/share/abc/README.md"
    );
    expect(
      await screen.findByText("You don't have permissions to access this.")
    ).toBeTruthy();
  });

  it("gives up on binary content", async () => {
    await act(async () => {
      show(file("blob.md", { content: "\u0000\u0001binary" }));
    });
    expect(
      await screen.findByText("Preview is not available for this file.")
    ).toBeTruthy();
  });
});
