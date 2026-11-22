import { fireEvent, render, screen, within } from "@testing-library/react";
// See router.test.tsx for why RouterProvider comes from react-router.
import { RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { createAppRouter } from "@/router";
import { useAuthStore } from "@/stores/auth";
import { useNotificationStore } from "@/stores/notifications";
import { makeToken } from "@/test/jwt";
import { dirListing, type ItemSpec } from "@/test/resources";
import { viewers as testViewers } from "@/test/viewers";
import { findViewer } from "@/viewers/select";
import { adjacentFiles } from "@/views/files/adjacent";

// A server started with --baseURL /fb: this UI at /fb and the API at /fb/api.
vi.hoisted(() => {
  Object.assign(window.FileBrowser, {
    BaseURL: "/fb",
    UIBaseURL: "/fb",
    StaticURL: "/fb/static",
  });
});

vi.mock("@/viewers/registry", () => import("@/test/viewers"));

type Handler = (
  url: string,
  init: RequestInit
) => Response | Promise<Response> | undefined;

interface Request {
  method: string;
  url: string;
}

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let routes: Handler[];
let requests: Request[];

function serve(...handlers: Handler[]) {
  routes.push(...handlers);
}

const get =
  (path: string, body: () => Response): Handler =>
  (url, init) =>
    url === path && (init.method ?? "GET") === "GET" ? body() : undefined;

/** Answers every request that is not a GET with an empty 200. */
const mutations: Handler = (url, init) =>
  (init.method ?? "GET") !== "GET" && url !== "/fb/api/renew"
    ? new Response("")
    : undefined;

/** The body of GET /api/resources<path> for a file. */
const fileBody = (path: string, spec: Partial<Resource> = {}) => {
  const name = path.split("/").pop()!;
  return {
    ...dirListing("/"),
    path,
    name,
    isDir: false,
    size: 2048,
    type: "blob",
    extension: /\.[^.]*$/.exec(name)?.[0] ?? "",
    items: undefined,
    ...spec,
  };
};

const docs: ItemSpec[] = [
  { name: "sub", isDir: true },
  { name: "a.png", type: "image" },
  { name: "b.txt", type: "text" },
  { name: "c.png", type: "image" },
];

/** /docs/ and its files, each of which is shown. */
function serveDocs() {
  serve(
    get("/fb/api/resources/docs/", () =>
      Response.json(dirListing("/docs/", docs))
    ),
    ...docs
      .filter((item) => !item.isDir)
      .map((item) =>
        get(`/fb/api/resources/docs/${item.name}`, () =>
          Response.json(
            fileBody(`/docs/${item.name}`, {
              type: item.type as ResourceType,
              ...(item.type === "image" && {
                resolution: { width: 640, height: 480 },
              }),
            })
          )
        )
      )
  );
}

function loggedIn(perm: Partial<Permissions> = {}) {
  const token = makeToken({ perm });
  localStorage.setItem("jwt", token);
  serve((url) =>
    url === "/fb/api/renew" ? new Response(token, { status: 200 }) : undefined
  );
}

async function boot(path: string) {
  window.history.replaceState(null, "", path);
  const router = createAppRouter("/fb");
  render(<RouterProvider router={router} />);
  return router;
}

const where = () => window.location.pathname + window.location.search;

const requested = (url: string) =>
  requests.filter((request) => request.url === url);

const button = (name: string) => screen.getByRole("button", { name });

const inline = (path: string) => `${window.location.origin}/fb${path}`;

beforeEach(() => {
  routes = [];
  requests = [];
  fetchMock = vi.fn<typeof fetch>(async (input, init = {}) => {
    const url = String(input);
    requests.push({ method: init.method ?? "GET", url });
    for (const route of routes) {
      const res = await route(url, init);
      if (res !== undefined) return res;
    }
    return new Response("unexpected request", { status: 500 });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  const { logoutTimer } = useAuthStore.getState();
  if (logoutTimer) clearTimeout(logoutTimer);
  useAuthStore.getState().clearUser();
  useNotificationStore.getState().dismiss();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("findViewer", () => {
  const pick = (extension: string, type: ResourceType) =>
    findViewer({ extension, type }, testViewers)?.id ?? null;

  it("goes by the extension first, then by the server type", () => {
    // MPEG-TS in the MIME table: the extension wins.
    expect(pick(".ts", "video")).toBe("test-text");
    expect(pick(".jpg", "image")).toBe("test-image");
    expect(pick("", "image")).toBe("test-image");
  });

  it("ignores the case of the extension and finds nothing for the rest", () => {
    expect(pick(".PNG", "blob")).toBe("test-image");
    expect(pick(".zip", "blob")).toBeNull();
    expect(pick("", "text")).toBeNull();
  });
});

describe("adjacentFiles", () => {
  it("skips folders and stops at the ends", () => {
    const folder = {
      items: [
        { name: "sub", isDir: true },
        { name: "a", isDir: false },
        { name: "b", isDir: false },
      ],
    } as Resource;
    expect(adjacentFiles(folder, "a")).toEqual({
      previous: null,
      next: folder.items[2],
    });
    expect(adjacentFiles(folder, "b").next).toBeNull();
    expect(adjacentFiles(folder, "gone")).toEqual({
      previous: null,
      next: null,
    });
    expect(adjacentFiles(null, "a").next).toBeNull();
    // Leaving out "b" skips it, but never the file itself.
    expect(adjacentFiles(folder, "a", (item) => item.name !== "b")).toEqual({
      previous: null,
      next: null,
    });
    expect(
      adjacentFiles(folder, "b", (item) => item.name !== "b").previous
    ).toBe(folder.items[1]);
  });
});

describe("the file viewer page", () => {
  it("shows an image inline and falls back to the download when it fails", async () => {
    loggedIn();
    serveDocs();
    await boot("/fb/files/docs/a.png");

    const image = await screen.findByRole("img", { name: "a.png" });
    expect(image.getAttribute("src")).toBe(
      inline("/api/raw/docs/a.png?inline=true")
    );
    fireEvent.error(image);

    const card = await screen.findByRole("region", { name: "a.png" });
    expect(
      within(card).getByText("Preview is not available for this file.")
    ).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Download" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "a.png" })).toBeNull();
  });

  it("falls back when a viewer's chunk does not load or it throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    loggedIn();
    serve(
      get("/fb/api/resources/x.bad", () => Response.json(fileBody("/x.bad"))),
      get("/fb/api/resources/x.boom", () => Response.json(fileBody("/x.boom")))
    );
    const router = await boot("/fb/files/x.bad");

    expect(await screen.findByRole("region", { name: "x.bad" })).toBeTruthy();

    await router.navigate("/files/x.boom");
    expect(await screen.findByRole("region", { name: "x.boom" })).toBeTruthy();
  });

  it("loads nothing without the download permission", async () => {
    loggedIn({ download: false });
    serveDocs();
    await boot("/fb/files/docs/a.png");

    const card = await screen.findByRole("region", { name: "a.png" });
    expect(
      within(card).getByText("You don't have permissions to access this.")
    ).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Download" })).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
  });

  it("goes through the folder's files and back to the folder", async () => {
    loggedIn();
    serveDocs();
    await boot("/fb/files/docs/");

    fireEvent.click(await screen.findByText("a.png"), { detail: 2 });
    await screen.findByRole("img", { name: "a.png" });
    // The page reuses the listing it came from.
    expect(requested("/fb/api/resources/docs/")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Previous" })).toBeNull();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(await screen.findByRole("region", { name: "b.txt" })).toBeTruthy();
    expect(where()).toBe("/fb/files/docs/b.txt");

    fireEvent.click(button("Next"));
    await screen.findByRole("img", { name: "c.png" });
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    await screen.findByRole("region", { name: "b.txt" });

    // A swipe to the right goes back.
    const stage = screen.getByRole("region", { name: "b.txt" }).parentElement!
      .parentElement!;
    fireEvent.touchStart(stage, { touches: [{ clientX: 100, clientY: 100 }] });
    fireEvent.touchEnd(stage, {
      changedTouches: [{ clientX: 220, clientY: 110 }],
    });
    await screen.findByRole("img", { name: "a.png" });
    expect(requested("/fb/api/resources/docs/")).toHaveLength(1);

    fireEvent.keyDown(window, { key: "Escape" });
    const row = (await screen.findByText("a.png")).closest("tr")!;
    expect(where()).toBe("/fb/files/docs/");
    expect(row.getAttribute("aria-selected")).toBe("true");
  });

  it("plays a slideshow through the files of the same viewer", async () => {
    loggedIn();
    serveDocs();
    await boot("/fb/files/docs/a.png");

    // b.txt has another viewer, so the slideshow skips it.
    expect(await screen.findByText("next: c.png")).toBeTruthy();
    fireEvent.click(button("Start slideshow"));
    fireEvent.click(button("Slide"));

    await screen.findByRole("img", { name: "c.png" });
    expect(where()).toBe("/fb/files/docs/c.png");
    expect(screen.getByText("next: none")).toBeTruthy();
    // The new page goes on playing.
    fireEvent.click(button("Stop slideshow"));
    expect(button("Start slideshow")).toBeTruthy();

    // The arrows still go through every file.
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    await screen.findByRole("region", { name: "b.txt" });
  });

  it("hands the viewer the folder's cover and its previous file", async () => {
    loggedIn();
    const art: ItemSpec[] = [
      { name: "Folder.JPG", type: "image" },
      { name: "cover.txt", type: "text" },
      { name: "x.png", type: "image" },
      { name: "y.png", type: "image" },
    ];
    serve(
      get("/fb/api/resources/art/", () =>
        Response.json(dirListing("/art/", art))
      ),
      ...["x.png", "y.png"].map((name) =>
        get(`/fb/api/resources/art/${name}`, () =>
          Response.json(fileBody(`/art/${name}`, { type: "image" }))
        )
      )
    );
    await boot("/fb/files/art/y.png");

    expect(await screen.findByText("cover: Folder.JPG")).toBeTruthy();
    fireEvent.click(button("Slide back"));
    await screen.findByRole("img", { name: "x.png" });
    expect(where()).toBe("/fb/files/art/x.png");
  });

  it("lists the folder itself when opened directly", async () => {
    loggedIn();
    serveDocs();
    await boot("/fb/files/docs/b.txt");

    expect(await screen.findByRole("button", { name: "Next" })).toBeTruthy();
    expect(button("Previous")).toBeTruthy();
    expect(requested("/fb/api/resources/docs/")).toHaveLength(1);
  });

  it("moves on to the next file after a delete", async () => {
    loggedIn();
    serve(mutations);
    serveDocs();
    await boot("/fb/files/docs/a.png");

    await screen.findByRole("button", { name: "Next" });
    fireEvent.click(button("Delete"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await screen.findByRole("region", { name: "b.txt" });
    expect(where()).toBe("/fb/files/docs/b.txt");
    expect(requests.filter((request) => request.method === "DELETE")).toEqual([
      { method: "DELETE", url: "/fb/api/resources/docs/a.png" },
    ]);
    // The folder without the file is reused: b.txt is now the first.
    expect(screen.queryByRole("button", { name: "Previous" })).toBeNull();
  });

  it("shows the file's information and a checksum on request", async () => {
    loggedIn();
    serveDocs();
    serve(
      get("/fb/api/resources/docs/a.png?checksum=sha256", () =>
        Response.json({ checksums: { sha256: "0123abcd" } })
      )
    );
    await boot("/fb/files/docs/a.png");

    await screen.findByRole("img", { name: "a.png" });
    fireEvent.click(button("Info"));
    const dialog = await screen.findByRole("dialog", { name: "Properties" });
    expect(within(dialog).getByText("640 × 480")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("tab", { name: "Checksums" }));
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Calculate SHA-256" })
    );
    expect(await within(dialog).findByText("0123abcd")).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "Copy SHA-256" })
    ).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "Calculate MD5" })
    ).toBeTruthy();
  });
});

describe("a shared file", () => {
  it("shows a file inside a shared folder with the public handlers", async () => {
    serve(
      get("/fb/api/public/share/abc/photo.png", () =>
        Response.json(fileBody("/photo.png", { type: "image" }))
      )
    );
    await boot("/fb/share/abc/photo.png");

    const image = await screen.findByRole("img", { name: "photo.png" });
    expect(image.getAttribute("src")).toBe(
      inline("/api/public/dl/abc/photo.png?inline=true")
    );
    expect(screen.getByText("Download File")).toBeTruthy();
  });
});
