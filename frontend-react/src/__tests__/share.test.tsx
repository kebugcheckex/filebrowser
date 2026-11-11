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

// A server started with --baseURL /fb: this UI at /fb/v2, the API at /fb/api.
vi.hoisted(() => {
  Object.assign(window.FileBrowser, {
    BaseURL: "/fb",
    UIBaseURL: "/fb/v2",
    StaticURL: "/fb/v2/static",
  });
});

type Handler = (
  url: string,
  init: RequestInit
) => Response | Promise<Response> | undefined;

interface Request {
  method: string;
  url: string;
  body?: unknown;
  password: string | null;
}

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let routes: Handler[];
let requests: Request[];
let clicked: HTMLAnchorElement[];
let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;

/** Answers requests with the first route that returns a response. */
function serve(...handlers: Handler[]) {
  routes.push(...handlers);
}

const get =
  (path: string, body: () => Response): Handler =>
  (url, init) =>
    url === path && (init.method ?? "GET") === "GET" ? body() : undefined;

/** Answers every request that is not a GET with `status`. */
const mutations =
  (respond: (url: string) => Response = () => new Response("")): Handler =>
  (url, init) =>
    (init.method ?? "GET") !== "GET" && url !== "/fb/api/renew"
      ? respond(url)
      : undefined;

/** A folder of share abc, at `path` with or without its trailing slash. */
const publicDir =
  (path: string, items: ItemSpec[]): Handler =>
  (url) => {
    const at = `/fb/api/public/share/abc${encodeURI(path).replace(/#/g, "%23")}`;
    return url.replace(/\/$/, "") === at.replace(/\/$/, "")
      ? Response.json(dirListing(path, items))
      : undefined;
  };

const shared = [
  { name: "notes.txt", size: 10, type: "text" },
  { name: "a#b", isDir: true },
  { name: "photo.jpg", size: 2048, type: "image" },
];

function loggedIn(perm: Partial<Permissions> = {}) {
  const token = makeToken({ perm });
  localStorage.setItem("jwt", token);
  serve((url) =>
    url === "/fb/api/renew" ? new Response(token, { status: 200 }) : undefined
  );
}

async function boot(path: string) {
  window.history.replaceState(null, "", path);
  const router = createAppRouter("/fb/v2");
  render(<RouterProvider router={router} />);
  return router;
}

const where = () => window.location.pathname + window.location.search;

const row = (name: string) => screen.getByText(name).closest("tr")!;

const button = (name: string) => screen.getByRole("button", { name });

const rows = (table: HTMLElement) =>
  within(table)
    .getAllByRole("row")
    .slice(1)
    .map((tr) => tr.textContent);

const notification = () => useNotificationStore.getState().current?.message;

beforeEach(() => {
  routes = [];
  requests = [];
  clicked = [];
  fetchMock = vi.fn<typeof fetch>(async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    requests.push({
      method,
      url,
      ...(typeof init.body === "string" && { body: JSON.parse(init.body) }),
      password: new Headers(init.headers).get("X-SHARE-PASSWORD"),
    });
    for (const route of routes) {
      const res = await route(url, init);
      if (res !== undefined) return res;
    }
    return new Response("unexpected request", { status: 500 });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    clicked.push(this);
  });
  writeText = vi.fn(async () => {});
  vi.stubGlobal("isSecureContext", true);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
});

afterEach(() => {
  const { logoutTimer } = useAuthStore.getState();
  if (logoutTimer) clearTimeout(logoutTimer);
  useAuthStore.getState().clearUser();
  useNotificationStore.getState().dismiss();
  Reflect.deleteProperty(navigator, "clipboard");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the public share browser", () => {
  it("opens without a session and lists the folders first", async () => {
    serve(publicDir("/", shared));
    await boot("/fb/v2/share/abc");

    const table = await screen.findByRole("table", { name: "Files" });
    expect(rows(table).map((text) => text?.split(/[\d—]/)[0])).toEqual([
      "a#b",
      "notes.txt",
      "photo.jpg",
    ]);
    expect(where()).toBe("/fb/v2/share/abc");
    expect(requests.map((r) => r.url)).toEqual(["/fb/api/public/share/abc"]);
    expect(screen.getByText("Download Folder")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Download" }).getAttribute("href")
    ).toBe(`${window.location.origin}/fb/api/public/dl/abc/`);
  });

  it("opens a folder with a double click and goes back with the breadcrumbs", async () => {
    serve(
      publicDir("/", shared),
      publicDir("/a#b/", [{ name: "inner.txt", size: 1 }])
    );
    await boot("/fb/v2/share/abc/");

    fireEvent.click(await screen.findByText("a#b"), { detail: 2 });

    expect(await screen.findByText("inner.txt")).toBeTruthy();
    expect(where()).toBe("/fb/v2/share/abc/a%23b/");
    expect(requests.at(-1)?.url).toBe("/fb/api/public/share/abc/a%23b/");

    const crumbs = screen.getByRole("navigation", { name: "Path" });
    fireEvent.click(within(crumbs).getAllByRole("link")[0]);

    expect(await screen.findByText("notes.txt")).toBeTruthy();
    expect(where()).toBe("/fb/v2/share/abc/");
  });

  it("asks for the password, says when it is wrong, and downloads with the token", async () => {
    serve((url, init) => {
      if (!url.startsWith("/fb/api/public/share/abc")) return undefined;
      const password = new Headers(init.headers).get("X-SHARE-PASSWORD");
      return password === "s%C3%A9same"
        ? Response.json({ ...dirListing("/", shared), token: "tok" })
        : new Response("", { status: 401 });
    });
    await boot("/fb/v2/share/abc");

    let dialog = await screen.findByRole("dialog", { name: "Password" });
    expect(within(dialog).queryByText("Wrong credentials")).toBeNull();
    const input = () => within(dialog).getByLabelText("Password");

    fireEvent.change(input(), { target: { value: "wrong" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Submit" }));
    expect(await within(dialog).findByText("Wrong credentials")).toBeTruthy();
    // Escape does not dismiss it.
    fireEvent.keyDown(dialog, { key: "Escape" });
    dialog = screen.getByRole("dialog", { name: "Password" });

    fireEvent.change(input(), { target: { value: "sésame" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Submit" }));

    expect(await screen.findByText("notes.txt")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(requests.map((r) => r.password)).toEqual([
      "",
      "wrong",
      "s%C3%A9same",
    ]);
    // The session was never involved.
    expect(where()).toBe("/fb/v2/share/abc");
    expect(
      screen.getByRole("link", { name: "Download" }).getAttribute("href")
    ).toBe(`${window.location.origin}/fb/api/public/dl/abc/?token=tok`);

    serve(
      get("/fb/api/public/dl/abc/notes.txt?token=tok", () => new Response("x"))
    );
    fireEvent.click(screen.getByText("notes.txt"), { detail: 1 });
    fireEvent.click(button("Download"));

    await vi.waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0].getAttribute("href")).toBe(
      "/fb/api/public/dl/abc/notes.txt?token=tok"
    );
    expect(clicked[0].download).toBe("notes.txt");
  });

  it("downloads several items as an archive of the format picked", async () => {
    serve(publicDir("/", shared));
    await boot("/fb/v2/share/abc");

    fireEvent.click(await screen.findByText("a#b"), { detail: 1 });
    fireEvent.click(screen.getByText("notes.txt"), {
      detail: 1,
      ctrlKey: true,
    });
    expect(row("a#b").getAttribute("aria-selected")).toBe("true");
    expect(row("notes.txt").getAttribute("aria-selected")).toBe("true");

    fireEvent.click(button("Download"));
    const dialog = await screen.findByRole("dialog", {
      name: "Download files",
    });
    fireEvent.click(within(dialog).getByText("zip"));

    expect(clicked.map((link) => link.getAttribute("href"))).toEqual([
      "/fb/api/public/dl/abc/?files=%2Fa%2523b%2C%2Fnotes.txt&algo=zip",
    ]);
  });

  it("previews the one image selected", async () => {
    serve(publicDir("/", shared));
    await boot("/fb/v2/share/abc");

    fireEvent.click(await screen.findByText("photo.jpg"), { detail: 1 });

    expect(
      screen.getByRole("img", { name: "photo.jpg" }).getAttribute("src")
    ).toBe(`${window.location.origin}/fb/api/public/dl/abc/photo.jpg`);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("img", { name: "photo.jpg" })).toBeNull();
  });

  it("shows a shared file with its download and open links", async () => {
    serve(
      get("/fb/api/public/share/abc", () =>
        Response.json({
          ...dirListing("/"),
          path: "/page one.html",
          name: "page one.html",
          isDir: false,
          size: 2048,
          type: "text",
          extension: ".html",
          items: undefined,
        })
      )
    );
    await boot("/fb/v2/share/abc");

    expect(await screen.findByText("Download File")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(
      screen.getByRole("link", { name: "Download" }).getAttribute("href")
    ).toBe(`${window.location.origin}/fb/api/public/dl/abc/page%20one.html`);
    // HTML opens through the view handler.
    expect(
      screen.getByRole("link", { name: "Open file" }).getAttribute("href")
    ).toBe(`${window.location.origin}/fb/api/public/view/abc/page%20one.html`);
    expect(document.title).toBe("page one.html - Share - File Browser");
  });

  it("shows the error of a share that is gone", async () => {
    serve(
      get("/fb/api/public/share/abc", () => new Response("", { status: 404 }))
    );
    await boot("/fb/v2/share/abc");

    expect(
      await screen.findByText("This location can't be reached.")
    ).toBeTruthy();
    expect(where()).toBe("/fb/v2/share/abc");
  });
});

describe("sharing from the files listing", () => {
  const files = get("/fb/api/resources/", () =>
    Response.json(
      dirListing("/", [{ name: "notes.txt", size: 10, type: "text" }])
    )
  );
  const inTwoDays = () => Math.floor(Date.now() / 1000) + 2 * 86400 + 60;

  it("creates a share with a duration and a password, then deletes it", async () => {
    loggedIn();
    serve(
      files,
      get("/fb/api/share/notes.txt", () => Response.json([])),
      mutations((url) =>
        url.startsWith("/fb/api/share/notes.txt")
          ? Response.json({
              hash: "h1",
              path: "/notes.txt",
              expire: inTwoDays(),
              hasPassword: true,
            })
          : new Response("")
      )
    );
    await boot("/fb/v2/files/");

    fireEvent.click(await screen.findByText("notes.txt"), { detail: 1 });
    fireEvent.click(button("Share"));
    const dialog = await screen.findByRole("dialog", { name: "Share" });

    // Without shares it opens on the form.
    fireEvent.change(within(dialog).getByLabelText("Share Duration"), {
      target: { value: "2" },
    });
    fireEvent.mouseDown(within(dialog).getByRole("combobox"));
    fireEvent.click(await screen.findByRole("option", { name: "Days" }));
    fireEvent.change(within(dialog).getByLabelText("Optional password"), {
      target: { value: " pw " },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Share" }));

    const table = await within(dialog).findByRole("table");
    expect(rows(table)).toEqual(["h1in 2 days"]);
    expect(
      requests
        .filter((r) => r.url.startsWith("/fb/api/share/"))
        .filter((r) => r.method === "POST")
        .map(({ url, body }) => ({
          url,
          body,
        }))
    ).toEqual([
      {
        url: "/fb/api/share/notes.txt?expires=2&unit=days",
        body: { password: "pw", expires: "2", unit: "days" },
      },
    ]);
    // A protected share has no download link without its token.
    expect(
      within(dialog)
        .getByRole<HTMLButtonElement>("button", {
          name: "Copy download link to clipboard",
        })
        .hasAttribute("disabled")
    ).toBe(true);

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Copy to clipboard" })
    );
    await vi.waitFor(() => expect(notification()).toBe("Link copied!"));
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/fb/share/h1`
    );

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    // With no shares left, it goes back to the form.
    expect(
      await within(dialog).findByLabelText("Optional password")
    ).toBeTruthy();
    expect(requests.at(-1)).toMatchObject({
      method: "DELETE",
      url: "/fb/api/share/h1",
    });
  });

  it("lists the permanent shares first and copies a download link", async () => {
    loggedIn();
    serve(
      files,
      get("/fb/api/share/notes.txt", () =>
        Response.json([
          { hash: "soon", path: "/notes.txt", expire: inTwoDays() },
          { hash: "forever", path: "/notes.txt", expire: 0 },
        ])
      ),
      mutations(() =>
        Response.json({ hash: "new", path: "/notes.txt", expire: 0 })
      )
    );
    await boot("/fb/v2/files/");

    fireEvent.contextMenu(await screen.findByText("notes.txt"));
    fireEvent.click(within(await screen.findByRole("menu")).getByText("Share"));
    const dialog = await screen.findByRole("dialog", { name: "Share" });
    const table = await within(dialog).findByRole("table");
    expect(rows(table)).toEqual(["foreverPermanent", "soonin 2 days"]);

    fireEvent.click(
      within(table).getAllByRole("button", {
        name: "Copy download link to clipboard",
      })[0]
    );
    await vi.waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        `${window.location.origin}/fb/api/public/dl/forever?inline=true`
      )
    );

    // A new permanent share, with nothing filled in, sends an empty body.
    fireEvent.click(within(dialog).getByRole("button", { name: "New" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Share" }));
    expect(await within(dialog).findByText("new")).toBeTruthy();
    expect(requests.at(-1)).toMatchObject({
      method: "POST",
      url: "/fb/api/share/notes.txt",
      body: {},
    });
  });

  it("offers no share without the share or the download permission", async () => {
    loggedIn({ download: false });
    serve(files);
    await boot("/fb/v2/files/");

    fireEvent.click(await screen.findByText("notes.txt"), { detail: 1 });

    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
  });
});

describe("the share management page", () => {
  it("lists every share with its owner for an admin and deletes after asking", async () => {
    loggedIn({ admin: true });
    serve(
      get("/fb/api/shares", () =>
        Response.json([
          { hash: "h1", path: "/docs/", expire: 0, userID: 1 },
          { hash: "h2", path: "/b.txt", expire: 0, userID: 2 },
        ])
      ),
      get("/fb/api/users", () =>
        Response.json([
          { id: 1, username: "alice" },
          { id: 2, username: "bob" },
        ])
      ),
      mutations()
    );
    await boot("/fb/v2/settings/shares");

    const table = await screen.findByRole("table");
    expect(rows(table)).toEqual(["/docs/Permanentalice", "/b.txtPermanentbob"]);
    expect(
      within(table).getByRole("link", { name: "/docs/" }).getAttribute("href")
    ).toBe(`${window.location.origin}/fb/share/h1`);

    fireEvent.click(
      within(row("/docs/")).getByRole("button", { name: "Delete" })
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "Are you sure you wish to delete this share(/docs/)?"
      )
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await vi.waitFor(() => expect(notification()).toBe("Share deleted!"));
    expect(rows(table)).toEqual(["/b.txtPermanentbob"]);
    expect(requests.at(-1)).toMatchObject({
      method: "DELETE",
      url: "/fb/api/share/h1",
    });
  });

  it("lists only the user's shares without asking for the users", async () => {
    loggedIn();
    serve(
      get("/fb/api/shares", () =>
        Response.json([{ hash: "h1", path: "/docs/", expire: 0, userID: 1 }])
      )
    );
    await boot("/fb/v2/settings/shares");

    const table = await screen.findByRole("table");
    expect(rows(table)).toEqual(["/docs/Permanent"]);
    expect(within(table).queryByText("Username")).toBeNull();
    expect(requests.some((r) => r.url === "/fb/api/users")).toBe(false);
  });
});
