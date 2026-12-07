import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
// See router.test.tsx for why RouterProvider comes from react-router.
import { RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ace } from "ace-builds";
import "@/i18n";
import { createAppRouter } from "@/router";
import { useAuthStore } from "@/stores/auth";
import { useClipboardStore } from "@/stores/clipboard";
import { useNotificationStore } from "@/stores/notifications";
import { usePreferencesStore } from "@/stores/preferences";
import { abortUploads, useUploadStore } from "@/stores/upload";
import { makeToken } from "@/test/jwt";
import { controlledStream } from "@/test/stream";
import { dirListing, type ItemSpec } from "@/test/resources";
import { FakeXHR } from "@/test/xhr";
import { breadcrumbItems } from "@/utils/breadcrumbs";

// A server started with --baseURL /fb: this UI at /fb and the API at /fb/api.
vi.hoisted(() => {
  Object.assign(window.FileBrowser, {
    BaseURL: "/fb",
    UIBaseURL: "/fb",
    StaticURL: "/fb/static",
  });
});

// Without TUS, uploads go through the resources API on XMLHttpRequest, which
// FakeXHR stands in for.
vi.mock("tus-js-client", () => ({
  isSupported: false,
  Upload: class {},
  DetailedError: class extends Error {},
}));

type Handler = (
  url: string,
  init: RequestInit
) => Response | Promise<Response> | undefined;

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let routes: Handler[];
let clicked: HTMLAnchorElement[];

/** Answers requests with the first route that returns a response. */
function serve(...handlers: Handler[]) {
  routes.push(...handlers);
}

const login =
  (token: string): Handler =>
  (url, init) =>
    url === "/fb/api/login" && init.method === "POST"
      ? new Response(token, { status: 200 })
      : undefined;

const renew =
  (token: string): Handler =>
  (url) =>
    url === "/fb/api/renew" ? new Response(token, { status: 200 }) : undefined;

const resource =
  (path: string, body: () => Response | Promise<Response>): Handler =>
  (url) =>
    url === `/fb/api/resources${path}` ? body() : undefined;

const dir = (path: string, items: ItemSpec[] = []) =>
  resource(encodeURI(path).replace(/#/g, "%23"), () =>
    Response.json(dirListing(path, items))
  );

const root = [
  { name: "docs", isDir: true },
  { name: "a#b", isDir: true },
  { name: "report.pdf", size: 2048, type: "pdf" },
  { name: "notes.txt", size: 10, type: "text" },
];

function loggedIn(perm: Partial<Permissions> = {}) {
  const token = makeToken({ perm });
  localStorage.setItem("jwt", token);
  serve(renew(token));
}

async function boot(path: string) {
  window.history.replaceState(null, "", path);
  const router = createAppRouter("/fb");
  render(<RouterProvider router={router} />);
  return router;
}

const where = () => window.location.pathname + window.location.search;

const row = (name: string) => screen.getByText(name).closest("tr")!;

const requested = (url: string) =>
  fetchMock.mock.calls.filter(([input]) => String(input) === url);

beforeEach(() => {
  routes = [];
  clicked = [];
  fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    for (const route of routes) {
      const res = await route(String(input), init ?? {});
      if (res !== undefined) return res;
    }
    return new Response("unexpected request", { status: 500 });
  });
  vi.stubGlobal("fetch", fetchMock);
  FakeXHR.install();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    clicked.push(this);
  });
});

afterEach(() => {
  const { logoutTimer } = useAuthStore.getState();
  if (logoutTimer) clearTimeout(logoutTimer);
  useAuthStore.getState().clearUser();
  useNotificationStore.getState().dismiss();
  useClipboardStore.getState().reset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("breadcrumbItems", () => {
  it("keeps the URLs encoded and decodes the labels", () => {
    expect(breadcrumbItems("/files/a%23b/c%20d/", "/files")).toEqual([
      { name: "a#b", url: "/files/a%23b/" },
      { name: "c d", url: "/files/a%23b/c%20d/" },
    ]);
  });

  it("keeps the last four levels and elides the first of them", () => {
    expect(
      breadcrumbItems("/files/1/2/3/4/5", "/files").map((item) => item.name)
    ).toEqual(["...", "3", "4", "5"]);
  });

  it("shows a segment that does not decode as it is", () => {
    expect(breadcrumbItems("/files/100%/", "/files")).toEqual([
      { name: "100%", url: "/files/100%/" },
    ]);
  });
});

describe("the file listing", () => {
  it("logs in, lists the directory and downloads a selected file", async () => {
    serve(login(makeToken()), dir("/", root));
    await boot("/fb/files/");

    fireEvent.change(await screen.findByLabelText("Username"), {
      target: { value: "alice" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    const table = await screen.findByRole("table", { name: "Files" });
    expect(where()).toBe("/fb/files/");
    expect(document.title).toBe("My files - Files - File Browser");
    // Folders first, then files, in the order the server sent them.
    expect(
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((tr) => tr.querySelector("td:nth-child(1)")?.textContent)
    ).toEqual(["docs", "a#b", "report.pdf", "notes.txt"]);
    expect(within(row("report.pdf")).getByText("2 KiB")).toBeTruthy();
    expect(within(row("docs")).getByText("—")).toBeTruthy();

    fireEvent.click(row("report.pdf"), { detail: 1 });
    expect(row("report.pdf").getAttribute("aria-selected")).toBe("true");

    serve((url, init) => {
      const headers = init.headers as Record<string, string>;
      return url === "/fb/api/raw/report.pdf" && headers.Range === "bytes=0-0"
        ? new Response("x", { status: 206 })
        : undefined;
    });
    fireEvent.click(screen.getByRole("button", { name: "Download" }));

    await vi.waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0].getAttribute("href")).toBe("/fb/api/raw/report.pdf");
    expect(clicked[0].download).toBe("report.pdf");
    expect(where()).toBe("/fb/files/");
  });

  it("offers no download without the download permission", async () => {
    loggedIn({ download: false });
    serve(dir("/", root));
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("report.pdf"), { detail: 1 });

    expect(row("report.pdf").getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
  });

  it("downloads a selected folder as an archive in the format picked", async () => {
    loggedIn();
    serve(dir("/", root));
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("docs"), { detail: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Download files",
    });
    fireEvent.click(within(dialog).getByText("tar.gz"));

    expect(clicked).toHaveLength(1);
    expect(clicked[0].getAttribute("href")).toBe(
      "/fb/api/raw/docs/?algo=targz"
    );
    // No request: the link makes the server build the archive.
    expect(requested("/fb/api/raw/docs/?algo=targz")).toHaveLength(0);
  });

  it("downloads several items, or the whole folder, as one archive", async () => {
    loggedIn();
    serve(dir("/", root));
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("a#b"), { detail: 1 });
    fireEvent.click(screen.getByText("report.pdf"), {
      detail: 1,
      ctrlKey: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByText("zip"));

    expect(clicked[0].getAttribute("href")).toBe(
      "/fb/api/raw/?files=%2Fa%2523b%2F%2C%2Freport.pdf&algo=zip"
    );

    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByText("zip"));

    expect(clicked[1].getAttribute("href")).toBe("/fb/api/raw/?algo=zip");
  });

  it("reports a refused download instead of saving an empty file", async () => {
    loggedIn();
    serve(dir("/", root), (url) =>
      url === "/fb/api/raw/report.pdf"
        ? new Response(null, { status: 202 })
        : undefined
    );
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("report.pdf"), { detail: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Download" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "403 Forbidden"
    );
    expect(clicked).toHaveLength(0);
  });

  it("downloads an empty file, which cannot satisfy the range", async () => {
    loggedIn();
    serve(dir("/", root), (url) =>
      url === "/fb/api/raw/notes.txt"
        ? new Response("", { status: 416 })
        : undefined
    );
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("notes.txt"), { detail: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Download" }));

    await vi.waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0].getAttribute("href")).toBe("/fb/api/raw/notes.txt");
  });

  it("opens folders, keeps names encoded and selects the folder it came from", async () => {
    loggedIn();
    serve(
      dir("/", root),
      dir("/a#b/", [{ name: "inner", isDir: true }]),
      dir("/a#b/inner/", [{ name: "deep.txt" }])
    );
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("a#b"), { detail: 2 });
    fireEvent.click(await screen.findByText("inner"), { detail: 2 });

    expect(await screen.findByText("deep.txt")).toBeTruthy();
    expect(where()).toBe("/fb/files/a%23b/inner/");
    expect(requested("/fb/api/resources/a%23b/inner/")).toHaveLength(1);
    expect(document.title).toBe("inner - Files - File Browser");

    const trail = screen.getByRole("navigation");
    expect(within(trail).getByText("inner").getAttribute("aria-current")).toBe(
      "page"
    );
    fireEvent.click(within(trail).getByText("a#b"));

    expect(await screen.findByText("inner")).toBeTruthy();
    expect(where()).toBe("/fb/files/a%23b/");
    expect(row("inner").getAttribute("aria-selected")).toBe("true");

    fireEvent.click(within(trail).getByRole("link", { name: "Home" }));
    expect(await screen.findByText("docs")).toBeTruthy();
    expect(row("a#b").getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(row("a#b").getAttribute("aria-selected")).toBe("false");
  });

  it("opens on a single click when the user asks for it", async () => {
    const token = makeToken({ singleClick: true });
    localStorage.setItem("jwt", token);
    serve(renew(token), dir("/", root), dir("/docs/"));
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("docs"), { detail: 1 });

    expect(await screen.findByText("It feels lonely here...")).toBeTruthy();
    expect(where()).toBe("/fb/files/docs/");
  });

  it("opens the focused row with Enter", async () => {
    loggedIn();
    serve(dir("/", root), dir("/docs/"));
    await boot("/fb/files/");

    fireEvent.keyDown(await screen.findByText("docs"), { key: "Enter" });

    expect(await screen.findByText("It feels lonely here...")).toBeTruthy();
  });

  it("cancels the request for a location the user left", async () => {
    loggedIn();
    let slowSignal: AbortSignal | undefined;
    serve(
      (url, init) => {
        if (url !== "/fb/api/resources/slow/") return undefined;
        slowSignal = init.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError"))
          );
        });
      },
      dir("/docs/", [{ name: "fast.txt" }])
    );
    const router = await boot("/fb/files/slow/");
    await vi.waitFor(() => expect(slowSignal).toBeDefined());

    await act(() => router.navigate("/files/docs/"));

    expect(await screen.findByText("fast.txt")).toBeTruthy();
    expect(slowSignal!.aborted).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    [404, "This location can't be reached."],
    [403, "You don't have permissions to access this."],
    [500, "Something really went wrong."],
  ])("shows the error page for a %i", async (status, message) => {
    loggedIn();
    serve(resource("/gone/", () => new Response("", { status })));
    await boot("/fb/files/gone/");

    expect(await screen.findByText(message)).toBeTruthy();
    // The trail stays, so the user can go back up.
    expect(screen.getByRole("link", { name: "Home" })).toBeTruthy();
  });

  it("shows a file with its download", async () => {
    loggedIn();
    serve(
      resource("/report.pdf", () =>
        Response.json({
          ...dirListing("/"),
          path: "/report.pdf",
          name: "report.pdf",
          isDir: false,
          size: 2048,
          type: "pdf",
          extension: ".pdf",
          items: undefined,
        })
      ),
      (url) =>
        url === "/fb/api/raw/report.pdf"
          ? new Response("x", { status: 206 })
          : undefined
    );
    await boot("/fb/files/report.pdf");

    expect(
      await screen.findByRole("heading", { name: "report.pdf" })
    ).toBeTruthy();
    // No viewer takes a PDF yet, so the card offers the download, as does
    // the toolbar.
    const card = screen.getByRole("region", { name: "report.pdf" });
    expect(
      within(card).getByText("Preview is not available for this file.")
    ).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Download" }));

    await vi.waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0].getAttribute("href")).toBe("/fb/api/raw/report.pdf");
  });
});

/** A folder whose items may change between loads. */
const liveDir = (path: string, items: () => ItemSpec[]) =>
  resource(encodeURI(path).replace(/#/g, "%23"), () =>
    Response.json(dirListing(path, items()))
  );

interface Change {
  method: string;
  url: string;
  body?: unknown;
}
let changes: Change[];

/** Records every request that is not a GET and answers it with `status`. */
const mutations =
  (status = 200): Handler =>
  (url, init) => {
    const method = init.method ?? "GET";
    if (method === "GET" || url === "/fb/api/renew") return undefined;
    changes.push({
      method,
      url,
      ...(typeof init.body === "string" && { body: JSON.parse(init.body) }),
    });
    return new Response("", { status });
  };

const patch = (url: string): Change => ({ method: "PATCH", url });

/** A drag of rows inside the page, which carries no files. */
const rowDrag = () => ({
  dataTransfer: {
    types: ["application/x-filebrowser-items"],
    files: [],
    setData: vi.fn(),
    effectAllowed: "",
    dropEffect: "",
  },
});

const button = (name: string) => screen.getByRole("button", { name });

describe("file actions", () => {
  beforeEach(() => {
    changes = [];
  });

  it("deletes the selection after asking and selects what took its place", async () => {
    loggedIn();
    let items = root;
    serve(
      mutations(),
      liveDir("/", () => items)
    );
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("report.pdf"), { detail: 1 });
    fireEvent.click(button("Delete"));
    const dialog = await screen.findByRole("dialog", { name: "Delete files" });
    expect(
      within(dialog).getByText(
        "Are you sure you wish to delete this file/folder?"
      )
    ).toBeTruthy();

    items = root.filter((item) => item.name !== "report.pdf");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await vi.waitFor(() => expect(screen.queryByText("report.pdf")).toBeNull());
    expect(changes).toEqual([
      { method: "DELETE", url: "/fb/api/resources/report.pdf" },
    ]);
    expect(row("notes.txt").getAttribute("aria-selected")).toBe("true");
    expect(where()).toBe("/fb/files/");
  });

  it("selects a range with Shift and asks before deleting it with the Delete key", async () => {
    loggedIn();
    serve(mutations(), dir("/", root));
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("docs"), { detail: 1 });
    fireEvent.click(screen.getByText("report.pdf"), {
      detail: 1,
      shiftKey: true,
    });
    expect(
      ["docs", "a#b", "report.pdf", "notes.txt"].map((name) =>
        row(name).getAttribute("aria-selected")
      )
    ).toEqual(["true", "true", "true", "false"]);

    fireEvent.keyDown(window, { key: "Delete" });
    const dialog = await screen.findByRole("dialog", { name: "Delete files" });
    expect(
      within(dialog).getByText("Are you sure you wish to delete 3 file(s)?")
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(changes).toEqual([]);
  });

  it("toggles with Ctrl and Ctrl+A without checkboxes", async () => {
    loggedIn();
    serve(dir("/", root));
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("docs"), { detail: 1 });
    fireEvent.click(screen.getByText("notes.txt"), {
      detail: 1,
      ctrlKey: true,
    });
    fireEvent.click(screen.getByText("docs"), { detail: 1, metaKey: true });
    expect(row("docs").getAttribute("aria-selected")).toBe("false");
    expect(row("notes.txt").getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("checkbox")).toBeNull();

    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    expect(
      screen
        .getAllByRole("row")
        .slice(1)
        .every((tr) => tr.getAttribute("aria-selected") === "true")
    ).toBe(true);
  });

  it("shows checkboxes when the settings ask for them", async () => {
    loggedIn();
    serve(dir("/", root), dir("/docs/"));
    await boot("/fb/files/");

    await screen.findByText("docs");
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("switch", {
        name: "Show a checkbox on each item",
      })
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(usePreferencesStore.getState().showCheckboxes).toBe(true);

    fireEvent.click(screen.getByText("notes.txt"), {
      detail: 1,
      ctrlKey: true,
    });
    expect(row("notes.txt").getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select a#b" }));
    expect(row("a#b").getAttribute("aria-selected")).toBe("true");
    expect(row("notes.txt").getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    const all = screen.getByRole("checkbox", { name: "Select all" });
    expect((all as HTMLInputElement).checked).toBe(true);

    fireEvent.click(all);
    expect(
      screen
        .getAllByRole("row")
        .slice(1)
        .every((tr) => tr.getAttribute("aria-selected") === "false")
    ).toBe(true);

    // With checkboxes to select with, a plain click opens.
    fireEvent.click(screen.getByText("docs"), { detail: 1 });
    expect(await screen.findByText("It feels lonely here...")).toBeTruthy();
    expect(where()).toBe("/fb/files/docs/");
  });

  it("renames with F2 and refuses a name that is taken", async () => {
    loggedIn();
    let items = root;
    serve(
      mutations(),
      liveDir("/", () => items)
    );
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("notes.txt"), { detail: 1 });
    fireEvent.keyDown(window, { key: "F2" });
    const dialog = await screen.findByRole("dialog", { name: "Rename" });
    const input = within(dialog).getByRole<HTMLInputElement>("textbox");
    expect(input.value).toBe("notes.txt");
    const submit = within(dialog).getByRole<HTMLButtonElement>("button", {
      name: "Rename",
    });
    expect(submit.disabled).toBe(true);

    fireEvent.change(input, { target: { value: "report.pdf" } });
    expect(
      within(dialog).getByText(
        "A file or folder with this name already exists."
      )
    ).toBeTruthy();
    expect(submit.disabled).toBe(true);

    fireEvent.change(input, { target: { value: "to do.txt" } });
    items = root.map((item) =>
      item.name === "notes.txt" ? { ...item, name: "to do.txt" } : item
    );
    fireEvent.click(submit);

    expect(await screen.findByText("to do.txt")).toBeTruthy();
    expect(changes).toEqual([
      patch(
        "/fb/api/resources/notes.txt?action=rename&destination=%2Fto%2520do.txt&override=false&rename=false"
      ),
    ]);
    expect(row("to do.txt").getAttribute("aria-selected")).toBe("true");
  });

  it("copies the selection into the folder picked and stays", async () => {
    loggedIn();
    serve(
      mutations(),
      dir("/", root),
      dir("/docs/", [{ name: "inner", isDir: true }])
    );
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("report.pdf"), { detail: 1 });
    fireEvent.click(screen.getByText("notes.txt"), {
      detail: 1,
      ctrlKey: true,
    });
    fireEvent.click(button("Copy file"));
    const dialog = await screen.findByRole("dialog", { name: "Copy" });
    const picker = within(dialog).getByRole("list", {
      name: "Currently navigating on:",
    });

    // Only folders can be the destination.
    expect(await within(picker).findByText("a#b")).toBeTruthy();
    expect(within(picker).queryByText("report.pdf")).toBeNull();
    expect(within(picker).queryByText("..")).toBeNull();

    fireEvent.click(within(picker).getByText("docs"), { detail: 2 });
    expect(await within(picker).findByText("inner")).toBeTruthy();
    expect(within(picker).getByText("..")).toBeTruthy();
    expect(within(dialog).getByText("/files/docs/")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Copy" }));

    await vi.waitFor(() => expect(changes).toHaveLength(2));
    expect(changes).toEqual([
      patch(
        "/fb/api/resources/report.pdf?action=copy&destination=%2Fdocs%2Freport.pdf&override=false&rename=false"
      ),
      patch(
        "/fb/api/resources/notes.txt?action=copy&destination=%2Fdocs%2Fnotes.txt&override=false&rename=false"
      ),
    ]);
    expect(where()).toBe("/fb/files/");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not move into the folder the items are in, or a folder into itself", async () => {
    loggedIn();
    serve(dir("/", root));
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("docs"), { detail: 1 });
    fireEvent.click(button("Move file"));
    const dialog = await screen.findByRole("dialog", { name: "Move" });
    const picker = within(dialog).getByRole("list");

    expect(await within(picker).findByText("a#b")).toBeTruthy();
    expect(within(picker).queryByText("docs")).toBeNull();
    const move = within(dialog).getByRole<HTMLButtonElement>("button", {
      name: "Move",
    });
    expect(move.disabled).toBe(true);

    fireEvent.click(within(picker).getByText("a#b"), { detail: 1 });
    expect(move.disabled).toBe(false);
    fireEvent.click(within(picker).getByText("a#b"), { detail: 1 });
    expect(move.disabled).toBe(true);
  });

  it("asks about names taken in the destination and follows the move there", async () => {
    const token = makeToken({ redirectAfterCopyMove: true });
    localStorage.setItem("jwt", token);
    serve(
      renew(token),
      mutations(),
      dir("/", root),
      dir("/docs/", [{ name: "report.pdf", size: 1 }])
    );
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("report.pdf"), { detail: 1 });
    fireEvent.click(button("Move file"));
    const dialog = await screen.findByRole("dialog", { name: "Move" });
    fireEvent.click(await within(dialog).findByText("docs"), { detail: 1 });
    fireEvent.click(within(dialog).getByRole("button", { name: "Move" }));

    fireEvent.click(
      await screen.findByText("Replace all files in destination folder")
    );

    await vi.waitFor(() => expect(where()).toBe("/fb/files/docs/"));
    expect(changes).toEqual([
      patch(
        "/fb/api/resources/report.pdf?action=rename&destination=%2Fdocs%2Freport.pdf&override=true&rename=false"
      ),
    ]);
    await vi.waitFor(() =>
      expect(row("report.pdf").getAttribute("aria-selected")).toBe("true")
    );
  });

  it("keeps both versions of a copy when told to", async () => {
    loggedIn();
    serve(
      mutations(),
      dir("/", root),
      dir("/docs/", [{ name: "notes.txt", size: 1 }])
    );
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("notes.txt"), { detail: 1 });
    fireEvent.click(button("Copy file"));
    const dialog = await screen.findByRole("dialog", { name: "Copy" });
    fireEvent.click(await within(dialog).findByText("docs"), { detail: 1 });
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy" }));
    fireEvent.click(
      await screen.findByText("Rename all files (create a copy)")
    );

    await vi.waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0]).toEqual(
      patch(
        "/fb/api/resources/notes.txt?action=copy&destination=%2Fdocs%2Fnotes.txt&override=false&rename=true"
      )
    );
  });

  it("copies with Ctrl+C and Ctrl+V into the same folder as a new copy", async () => {
    loggedIn();
    serve(mutations(), dir("/", root));
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("notes.txt"), { detail: 1 });
    fireEvent.keyDown(window, { key: "c", ctrlKey: true });
    fireEvent.keyDown(window, { key: "v", ctrlKey: true });

    await vi.waitFor(() => expect(changes).toHaveLength(1));
    // Without a conflict check: the server picks the new name.
    expect(changes[0]).toEqual(
      patch(
        "/fb/api/resources/notes.txt?action=copy&destination=%2Fnotes.txt&override=false&rename=true"
      )
    );
    await vi.waitFor(() =>
      expect(requested("/fb/api/resources/")).toHaveLength(2)
    );
    expect(useClipboardStore.getState().items).toHaveLength(1);
  });

  it("moves with Ctrl+X and Ctrl+V into another folder", async () => {
    loggedIn();
    // The file shows up in docs once it is moved.
    serve(
      mutations(),
      dir("/", root),
      liveDir("/docs/", () =>
        changes.length > 0 ? [{ name: "report.pdf", size: 2048 }] : []
      )
    );
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("report.pdf"), { detail: 1 });
    fireEvent.keyDown(window, { key: "x", ctrlKey: true });
    // Pasting where it is changes nothing.
    fireEvent.keyDown(window, { key: "v", ctrlKey: true });

    fireEvent.click(screen.getByText("docs"), { detail: 2 });
    expect(await screen.findByText("It feels lonely here...")).toBeTruthy();
    fireEvent.keyDown(window, { key: "v", ctrlKey: true });

    expect(await screen.findByText("report.pdf")).toBeTruthy();
    expect(changes).toEqual([
      patch(
        "/fb/api/resources/report.pdf?action=rename&destination=%2Fdocs%2Freport.pdf&override=false&rename=false"
      ),
    ]);
    expect(row("report.pdf").getAttribute("aria-selected")).toBe("true");
    expect(useClipboardStore.getState().items).toEqual([]);
  });

  it("moves rows dragged onto a folder, or copies them with Ctrl", async () => {
    loggedIn();
    serve(mutations(), dir("/", root), dir("/docs/"));
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("report.pdf"), { detail: 1 });
    fireEvent.click(screen.getByText("notes.txt"), {
      detail: 1,
      ctrlKey: true,
    });
    expect(row("report.pdf").draggable).toBe(true);
    fireEvent.dragStart(row("report.pdf"), rowDrag());
    // Not onto a file, or onto a dragged folder.
    expect(fireEvent.dragOver(row("notes.txt"), rowDrag())).toBe(true);
    expect(fireEvent.dragOver(row("docs"), rowDrag())).toBe(false);
    fireEvent.drop(row("docs"), rowDrag());

    await vi.waitFor(() => expect(changes).toHaveLength(2));
    expect(changes.map((change) => change.url)).toEqual([
      "/fb/api/resources/report.pdf?action=rename&destination=%2Fdocs%2Freport.pdf&override=false&rename=false",
      "/fb/api/resources/notes.txt?action=rename&destination=%2Fdocs%2Fnotes.txt&override=false&rename=false",
    ]);

    fireEvent.dragStart(row("notes.txt"), rowDrag());
    // jsdom has no DragEvent, so the init cannot carry the modifier keys.
    const drop = createEvent.drop(row("a#b"), rowDrag());
    Object.defineProperty(drop, "ctrlKey", { value: true });
    fireEvent(row("a#b"), drop);

    await vi.waitFor(() => expect(changes).toHaveLength(3));
    expect(changes[2].url).toBe(
      "/fb/api/resources/notes.txt?action=copy&destination=%2Fa%2523b%2Fnotes.txt&override=false&rename=false"
    );
  });

  it("shows the progress of a move that takes a while", async () => {
    loggedIn();
    // The server holds each move until the test releases it.
    const held: (() => void)[] = [];
    serve(
      (_url, init) =>
        init.method === "PATCH"
          ? new Promise<Response>((resolve) =>
              held.push(() => resolve(new Response("", { status: 200 })))
            )
          : undefined,
      dir("/", root),
      dir("/docs/")
    );
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("report.pdf"), { detail: 1 });
    fireEvent.click(screen.getByText("notes.txt"), {
      detail: 1,
      ctrlKey: true,
    });
    fireEvent.dragStart(row("report.pdf"), rowDrag());
    fireEvent.drop(row("docs"), rowDrag());

    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("Moving 2 items");
    expect(status.textContent).toContain("0 of 2 done");
    expect(held).toHaveLength(2);

    held[0]();
    await vi.waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("1 of 2 done")
    );
    held[1]();
    await vi.waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("creates a folder and selects it", async () => {
    loggedIn();
    FakeXHR.install(200);
    let items = root;
    serve(liveDir("/", () => items));
    await boot("/fb/files/");
    await screen.findByText("docs");

    fireEvent.click(button("New folder"));
    const dialog = await screen.findByRole("dialog", { name: "New directory" });
    fireEvent.change(within(dialog).getByRole("textbox"), {
      target: { value: "my dir" },
    });
    items = [...root, { name: "my dir", isDir: true }];
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));

    expect(await screen.findByText("my dir")).toBeTruthy();
    expect(FakeXHR.requests.map((xhr) => [xhr.method, xhr.url])).toEqual([
      ["POST", "/fb/api/resources/my%20dir/?override=false"],
    ]);
    expect(row("my dir").getAttribute("aria-selected")).toBe("true");
  });

  it("offers the actions of a row in its context menu", async () => {
    loggedIn();
    serve(dir("/", root));
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByText("notes.txt"));

    expect(row("notes.txt").getAttribute("aria-selected")).toBe("true");
    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent)
    ).toEqual([
      "Share",
      "Rename",
      "Copy file",
      "Move file",
      "Delete",
      "Download",
      "New folder",
      "Properties",
    ]);

    fireEvent.click(within(menu).getByText("Rename"));
    expect(await screen.findByRole("dialog", { name: "Rename" })).toBeTruthy();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("hides the actions the user has no permission for", async () => {
    loggedIn({ create: false, rename: false, delete: false });
    serve(dir("/", root));
    await boot("/fb/files/");

    fireEvent.click(await screen.findByText("notes.txt"), { detail: 1 });

    for (const name of [
      "Rename",
      "Copy file",
      "Move file",
      "Delete",
      "New folder",
    ]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(button("Download")).toBeTruthy();
    expect(row("notes.txt").draggable).toBe(false);

    fireEvent.keyDown(window, { key: "F2" });
    fireEvent.keyDown(window, { key: "Delete" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("saves the sorting the user picks and reloads", async () => {
    loggedIn();
    serve(mutations(), dir("/", root));
    await boot("/fb/files/");
    await screen.findByText("docs");

    fireEvent.click(screen.getByTitle("Sort by size"));

    await vi.waitFor(() =>
      expect(requested("/fb/api/resources/")).toHaveLength(2)
    );
    expect(changes).toEqual([
      {
        method: "PUT",
        url: "/fb/api/users/1",
        body: {
          what: "user",
          which: ["sorting"],
          data: { id: 1, sorting: { by: "size", asc: true } },
        },
      },
    ]);
  });

  const fileAt = (path: string): Handler =>
    resource(encodeURI(path), () =>
      Response.json({
        ...dirListing("/"),
        path,
        name: path.split("/").pop(),
        isDir: false,
        size: 2048,
        type: "pdf",
        extension: ".pdf",
        items: undefined,
      })
    );

  it("renames a file from its page and opens it at the new name", async () => {
    loggedIn();
    serve(
      mutations(),
      fileAt("/docs/report.pdf"),
      fileAt("/docs/final report.pdf"),
      dir("/docs/", [{ name: "report.pdf" }, { name: "other.pdf" }])
    );
    await boot("/fb/files/docs/report.pdf");

    fireEvent.click(await screen.findByRole("button", { name: "Rename" }));
    const dialog = await screen.findByRole("dialog", { name: "Rename" });
    const input = within(dialog).getByRole("textbox");
    const submit = within(dialog).getByRole<HTMLButtonElement>("button", {
      name: "Rename",
    });

    fireEvent.change(input, { target: { value: "other.pdf" } });
    // The names next to it load first.
    expect(
      await within(dialog).findByText(
        "A file or folder with this name already exists."
      )
    ).toBeTruthy();

    fireEvent.change(input, { target: { value: "final report.pdf" } });
    await vi.waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);

    expect(
      await screen.findByRole("heading", { name: "final report.pdf" })
    ).toBeTruthy();
    expect(where()).toBe("/fb/files/docs/final%20report.pdf");
    expect(changes).toEqual([
      patch(
        "/fb/api/resources/docs/report.pdf?action=rename&destination=%2Fdocs%2Ffinal%2520report.pdf&override=false&rename=false"
      ),
    ]);
  });

  it("deletes a file from its page and opens its folder", async () => {
    loggedIn();
    serve(mutations(), fileAt("/docs/report.pdf"), dir("/docs/"));
    await boot("/fb/files/docs/report.pdf");

    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    fireEvent.click(
      within(
        await screen.findByRole("dialog", { name: "Delete files" })
      ).getByRole("button", { name: "Delete" })
    );

    expect(await screen.findByText("It feels lonely here...")).toBeTruthy();
    expect(where()).toBe("/fb/files/docs/");
    expect(changes).toEqual([
      { method: "DELETE", url: "/fb/api/resources/docs/report.pdf" },
    ]);
  });

  it("offers no rename or delete on a file page without the permissions", async () => {
    loggedIn({ rename: false, delete: false });
    serve(fileAt("/docs/report.pdf"));
    await boot("/fb/files/docs/report.pdf");

    expect(
      await screen.findByRole("heading", { name: "report.pdf" })
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("shows thumbnails of the images in the grid, and the icon without one", async () => {
    const token = makeToken({ viewMode: "mosaic" });
    localStorage.setItem("jwt", token);
    serve(
      renew(token),
      dir("/", [
        { name: "docs", isDir: true },
        { name: "photo.jpg", type: "image" },
        { name: "broken.png", type: "image" },
        { name: "notes.txt", type: "text" },
      ])
    );
    await boot("/fb/files/");

    const grid = await screen.findByRole("listbox", { name: "Files" });
    const thumbs = grid.querySelectorAll("img");
    const key = Date.parse("2026-01-02T03:04:05Z");
    expect([...thumbs].map((img) => img.getAttribute("src"))).toEqual([
      `${window.location.origin}/fb/api/preview/thumb/photo.jpg?inline=true&key=${key}`,
      `${window.location.origin}/fb/api/preview/thumb/broken.png?inline=true&key=${key}`,
    ]);
    expect(thumbs[0].getAttribute("loading")).toBe("lazy");

    // One that does not load leaves the icon.
    fireEvent.error(thumbs[1]);
    expect(grid.querySelectorAll("img")).toHaveLength(1);
    expect(
      within(
        screen.getByText("broken.png").closest('[role="option"]')!
      ).getByTestId("ImageIcon")
    ).toBeTruthy();
  });

  it("shows no thumbnails without the download permission", async () => {
    const token = makeToken({ viewMode: "mosaic", perm: { download: false } });
    localStorage.setItem("jwt", token);
    serve(renew(token), dir("/", [{ name: "photo.jpg", type: "image" }]));
    await boot("/fb/files/");

    const grid = await screen.findByRole("listbox", { name: "Files" });
    expect(within(grid).getByText("photo.jpg")).toBeTruthy();
    expect(grid.querySelectorAll("img")).toHaveLength(0);
  });

  it("switches the view and saves it", async () => {
    loggedIn();
    serve(mutations(), dir("/", root));
    await boot("/fb/files/");
    await screen.findByText("docs");

    fireEvent.click(button("Switch view"));

    const grid = await screen.findByRole("listbox", { name: "Files" });
    expect(within(grid).getAllByRole("option")).toHaveLength(4);
    expect(useAuthStore.getState().user?.viewMode).toBe("mosaic");
    await vi.waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({
      what: "user",
      which: ["viewMode"],
      data: { id: 1, viewMode: "mosaic" },
    });

    fireEvent.click(within(grid).getByText("docs"), { detail: 1 });
    expect(
      screen
        .getByText("docs")
        .closest('[role="option"]')!
        .getAttribute("aria-selected")
    ).toBe("true");
  });
});

const recursive = (path: string, entries: ItemSpec[] = []): Handler =>
  resource(`/recursive${encodeURI(path)}`, () =>
    Response.json(
      entries.map((item) => ({
        path: path + item.name,
        name: item.name,
        size: item.size ?? 0,
        modified: "2026-01-02T03:04:05Z",
        isDir: item.isDir ?? false,
      }))
    )
  );

const pick = (...files: File[]) =>
  fireEvent.change(screen.getByTestId("upload-files"), {
    target: { files },
  });

/** A drag from outside the page, carrying the given files. */
const dragOf = (...files: File[]) => ({
  dataTransfer: { types: ["Files"], files, items: undefined },
});

describe("uploading", () => {
  afterEach(() => {
    // An unfinished batch would leak into the next test.
    abortUploads();
  });

  it("offers no upload without the create permission", async () => {
    loggedIn({ create: false });
    serve(dir("/", root));
    await boot("/fb/files/");

    expect(await screen.findByText("docs")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull();
  });

  it("uploads picked files, shows the progress and reloads the listing", async () => {
    loggedIn();
    serve(dir("/", root), recursive("/", root));
    await boot("/fb/files/");
    await screen.findByText("docs");
    const finished = useUploadStore.getState().finished;

    fireEvent.click(screen.getByRole("button", { name: "Upload" }));
    expect(screen.getByRole("menuitem", { name: "File" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Folder" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    const file = new File(["hello"], "new file#1.txt");
    pick(file);

    await vi.waitFor(() => expect(FakeXHR.requests).toHaveLength(1));
    const [xhr] = FakeXHR.requests;
    expect(xhr.method).toBe("POST");
    expect(xhr.url).toBe("/fb/api/resources/new%20file%231.txt?override=false");
    expect(xhr.body).toBe(file);
    const panel = await screen.findByRole("region", { name: "Upload" });
    expect(within(panel).getByText("Uploading 1 files...")).toBeTruthy();

    act(() => xhr.respond(200));

    await vi.waitFor(() =>
      expect(useUploadStore.getState().finished).toBe(finished + 1)
    );
    await vi.waitFor(() =>
      expect(requested("/fb/api/resources/")).toHaveLength(2)
    );
    expect(screen.queryByRole("region", { name: "Upload" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks about files that exist and replaces them when told to", async () => {
    loggedIn();
    serve(dir("/", root), recursive("/", root));
    await boot("/fb/files/");
    await screen.findByText("docs");

    pick(new File(["new"], "notes.txt"), new File(["x"], "fresh.txt"));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "The destination folder there are 1 files with same name."
      )
    ).toBeTruthy();
    // An upload cannot keep both versions.
    expect(
      within(dialog).queryByText("Rename all files (create a copy)")
    ).toBeNull();
    expect(FakeXHR.requests).toHaveLength(0);

    fireEvent.click(
      within(dialog).getByText("Replace all files in destination folder")
    );

    await vi.waitFor(() => expect(FakeXHR.requests).toHaveLength(2));
    expect(FakeXHR.requests.map((xhr) => xhr.url).sort()).toEqual([
      "/fb/api/resources/fresh.txt?override=false",
      "/fb/api/resources/notes.txt?override=true",
    ]);
    for (const xhr of FakeXHR.requests) act(() => xhr.respond(200));
  });

  it("skips the files that exist when told to", async () => {
    loggedIn();
    serve(dir("/", root), recursive("/", root));
    await boot("/fb/files/");
    await screen.findByText("docs");

    pick(new File(["new"], "notes.txt"));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByText(
        "Skip all conflicting files"
      )
    );

    // Nothing is left to send, so nothing changed to reload.
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(FakeXHR.requests).toHaveLength(0);
    expect(useUploadStore.getState().pending).toBe(0);
    expect(requested("/fb/api/resources/")).toHaveLength(1);
  });

  it("uploads files dropped on a folder into that folder", async () => {
    loggedIn();
    serve(dir("/", root), dir("/docs/"), recursive("/docs/"));
    await boot("/fb/files/");
    const target = await screen.findByText("docs");
    const file = new File(["x"], "dropped.txt");

    fireEvent.dragEnter(target, dragOf(file));
    fireEvent.dragOver(target, dragOf(file));
    expect(
      screen.getByText("Drop files to upload them here: docs")
    ).toBeTruthy();
    // Highlighted as the target, without selecting it.
    expect(row("docs").classList.contains("Mui-selected")).toBe(true);
    expect(getComputedStyle(row("notes.txt")).opacity).toBe("0.5");

    fireEvent.drop(target, dragOf(file));

    expect(screen.queryByText(/Drop files to upload them here/)).toBeNull();
    await vi.waitFor(() => expect(FakeXHR.requests).toHaveLength(1));
    expect(FakeXHR.requests[0].url).toBe(
      "/fb/api/resources/docs/dropped.txt?override=false"
    );
    expect(requested("/fb/api/resources/docs/")).toHaveLength(1);
    act(() => FakeXHR.requests[0].respond(200));
  });

  it("uploads files dropped beside the rows into the current folder", async () => {
    loggedIn();
    serve(dir("/", root), recursive("/", root));
    await boot("/fb/files/");
    await screen.findByText("docs");
    const file = new File(["x"], "dropped.txt");

    fireEvent.dragEnter(document.body, dragOf(file));
    fireEvent.dragOver(document.body, dragOf(file));
    expect(screen.getByText("Drop files to upload them here")).toBeTruthy();
    fireEvent.drop(document.body, dragOf(file));

    await vi.waitFor(() => expect(FakeXHR.requests).toHaveLength(1));
    expect(FakeXHR.requests[0].url).toBe(
      "/fb/api/resources/dropped.txt?override=false"
    );
    act(() => FakeXHR.requests[0].respond(200));
  });

  it("aborts the uploads after asking", async () => {
    loggedIn();
    serve(dir("/", root), recursive("/", root));
    await boot("/fb/files/");
    await screen.findByText("docs");

    pick(new File(["x"], "big.bin"));
    const panel = await screen.findByRole("region", { name: "Upload" });
    await vi.waitFor(() => expect(FakeXHR.requests).toHaveLength(1));

    fireEvent.click(
      within(panel).getByRole("button", { name: "Abort upload" })
    );
    const confirm = await screen.findByRole("dialog");
    expect(
      within(confirm).getByText("Are you sure you wish to abort?")
    ).toBeTruthy();
    fireEvent.click(within(confirm).getByRole("button", { name: "OK" }));

    expect(FakeXHR.requests[0].aborted).toBe(true);
    await vi.waitFor(() =>
      expect(screen.queryByRole("region", { name: "Upload" })).toBeNull()
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("search", () => {
  let searches: {
    url: string;
    signal: AbortSignal;
    stream: ReturnType<typeof controlledStream>;
  }[];

  const searchRoute: Handler = (url, init) => {
    if (!url.startsWith("/fb/api/search/")) return undefined;
    const signal = init.signal!;
    const stream = controlledStream(signal);
    searches.push({ url, signal, stream });
    return new Response(stream.body, { status: 200 });
  };

  const searchFor = (query: string) => {
    const input = screen.getByRole("textbox", { name: "Search..." });
    fireEvent.change(input, { target: { value: query } });
    fireEvent.keyDown(input, { key: "Enter" });
  };

  const line = (dir: boolean, path: string) =>
    JSON.stringify({ dir, path }) + "\n";

  beforeEach(() => {
    searches = [];
  });

  it("searches the current folder and opens a result", async () => {
    loggedIn();
    serve(
      dir("/docs/", [{ name: "a.txt" }]),
      dir("/docs/sub/", [{ name: "found.txt" }]),
      searchRoute
    );
    await boot("/fb/files/docs/");
    await screen.findByText("a.txt");

    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Type to search...")).toBeTruthy();
    searchFor("report");

    await vi.waitFor(() => expect(searches).toHaveLength(1));
    expect(searches[0].url).toBe("/fb/api/search/docs/?query=report");
    expect(
      within(dialog).getByRole("button", { name: "Stop searching" })
    ).toBeTruthy();
    searches[0].stream.write(
      line(true, "sub") + "\n" + line(false, "sub/report #1.pdf")
    );

    const file = await within(dialog).findByRole("link", {
      name: "./sub/report #1.pdf",
    });
    expect(file.getAttribute("href")).toBe(
      "/fb/files/docs/sub/report%20%231.pdf"
    );
    expect(within(dialog).getByRole("status").textContent).toBe("2");

    searches[0].stream.end();
    await vi.waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Close" })).toBeTruthy()
    );

    fireEvent.click(within(dialog).getByRole("link", { name: "./sub" }));
    expect(await screen.findByText("found.txt")).toBeTruthy();
    expect(where()).toBe("/fb/files/docs/sub/");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("stops with Escape, keeps the results and drops them on an edit", async () => {
    loggedIn();
    serve(dir("/", root), searchRoute);
    await boot("/fb/files/");
    await screen.findByText("docs");

    fireEvent.keyDown(window, { key: "F", ctrlKey: true, shiftKey: true });
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Images" }));
    const input = within(dialog).getByRole<HTMLInputElement>("textbox", {
      name: "Search...",
    });
    expect(input.value).toBe("type:image ");
    fireEvent.keyDown(input, { key: "Enter" });

    await vi.waitFor(() => expect(searches).toHaveLength(1));
    expect(searches[0].url).toBe("/fb/api/search/?query=type%3Aimage");
    searches[0].stream.write(line(false, "cat.png"));
    expect(await within(dialog).findByText("./cat.png")).toBeTruthy();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(searches[0].signal.aborted).toBe(true);
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(within(dialog).getByText("./cat.png")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeTruthy();

    fireEvent.change(input, { target: { value: "type:image dog" } });
    expect(within(dialog).queryByText("./cat.png")).toBeNull();
    expect(within(dialog).getByText("Press enter to search...")).toBeTruthy();

    fireEvent.keyDown(input, { key: "Escape" });
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("says when nothing was found, and shows a failed search", async () => {
    loggedIn();
    serve(dir("/", root), searchRoute);
    await boot("/fb/files/");
    await screen.findByText("docs");

    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByRole("dialog");
    searchFor("nothing");
    await vi.waitFor(() => expect(searches).toHaveLength(1));
    searches[0].stream.end();
    expect(await screen.findByText("No results.")).toBeTruthy();

    routes.unshift((url) =>
      url.startsWith("/fb/api/search/")
        ? new Response("500 Internal Server Error", { status: 500 })
        : undefined
    );
    searchFor("broken");
    expect(await screen.findByText("500 Internal Server Error")).toBeTruthy();
    expect(screen.queryByText("No results.")).toBeNull();
  });
});

describe("properties", () => {
  let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;

  beforeEach(() => {
    writeText = vi.fn(async () => {});
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
  });

  /** The value shown for `label` in the dialog's list of properties. */
  const property = (dialog: HTMLElement, label: string) =>
    within(dialog).queryByText(label, { selector: "dt" })?.nextElementSibling
      ?.textContent ?? null;

  const properties = () => screen.findByRole("dialog", { name: "Properties" });

  /** Answers GET /api/dirsize<path> with a finished walk of `totals`. */
  const sizes =
    (path: string, totals: Partial<DirSize> = {}) =>
    (url: string) =>
      url === `/fb/api/dirsize${path}`
        ? new Response(
            JSON.stringify({ files: 0, dirs: 0, size: 0, ...totals }) +
              "\n" +
              JSON.stringify({
                files: 0,
                dirs: 0,
                size: 0,
                ...totals,
                done: true,
              }) +
              "\n"
          )
        : undefined;

  /** The walks requested, each answered by a stream the test writes. */
  let walks: {
    url: string;
    signal: AbortSignal;
    stream: ReturnType<typeof controlledStream>;
  }[];
  const walkRoute: Handler = (url, init) => {
    if (!url.startsWith("/fb/api/dirsize/")) return undefined;
    const stream = controlledStream(init.signal);
    walks.push({ url, signal: init.signal!, stream });
    return new Response(stream.body, { status: 200 });
  };
  const progress = (totals: Partial<DirSize>) =>
    JSON.stringify({ files: 0, dirs: 0, size: 0, ...totals }) + "\n";

  beforeEach(() => {
    walks = [];
  });

  it("shows a file's properties from its context menu and copies its path", async () => {
    loggedIn();
    serve(dir("/", root));
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByText("notes.txt"));
    const menu = await screen.findByRole("menu");
    fireEvent.click(within(menu).getByText("Properties"));

    const dialog = await properties();
    expect(within(dialog).getByText("notes.txt")).toBeTruthy();
    expect(within(dialog).getByText("Text (.txt)")).toBeTruthy();
    expect(property(dialog, "Location")).toBe("/");
    expect(property(dialog, "Full path")).toBe("/notes.txt");
    expect(property(dialog, "Size")).toBe("10 bytes");
    expect(property(dialog, "Permissions")).toBe("-rw-r--r--");
    expect(property(dialog, "Contents")).toBeNull();
    expect(within(dialog).getByRole("tab", { name: "Checksums" })).toBeTruthy();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Copy full path" })
    );
    await vi.waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("/notes.txt")
    );

    fireEvent.click(within(dialog).getByRole("button", { name: "OK" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows the folder's properties from the empty space around the items", async () => {
    loggedIn();
    serve(
      dir("/", root),
      sizes("/", { files: 40, dirs: 6, size: 5000, sizeOnDisk: 8192 }),
      (url) =>
        url === "/fb/api/usage/"
          ? Response.json({ total: 2 * 1024 ** 4, used: 1024 ** 4 })
          : undefined
    );
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByRole("table"));
    const menu = await screen.findByRole("menu");
    fireEvent.click(within(menu).getByText("Properties"));

    const dialog = await properties();
    expect(within(dialog).getByText("Folder")).toBeTruthy();
    expect(property(dialog, "Location")).toBeNull();
    expect(property(dialog, "Full path")).toBe("/");
    // The whole tree, as the server counted it.
    await vi.waitFor(() =>
      expect(property(dialog, "Contents")).toBe("40 files, 6 folders")
    );
    expect(property(dialog, "Size")).toContain("5,000 bytes");
    expect(property(dialog, "Size on disk")).toContain("8,192 bytes");
    // The root of the user's files shows the volume too.
    await vi.waitFor(() =>
      expect(property(dialog, "Free space")).toMatch(/ free of /)
    );
    expect(within(dialog).queryByRole("button", { name: "Stop" })).toBeNull();
    expect(property(dialog, "Permissions")).toBe("drwxr-xr-x");
    // A folder has no checksums, so there are no tabs.
    expect(within(dialog).queryByRole("tab")).toBeNull();
  });

  it("sums the selection on Alt+Enter, with its folders", async () => {
    loggedIn();
    serve(
      dir("/", root),
      sizes("/docs/", { files: 2, size: 100 }),
      sizes("/a%23b/", { files: 1, size: 200 })
    );
    await boot("/fb/files/");

    await screen.findByText("notes.txt");
    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    fireEvent.keyDown(window, { key: "Enter", altKey: true });

    const dialog = await properties();
    expect(within(dialog).getByText("4 items")).toBeTruthy();
    expect(within(dialog).getByText("2 files, 2 folders")).toBeTruthy();
    expect(property(dialog, "Location")).toBe("/");
    // The two files from the listing and the two folders' totals.
    await vi.waitFor(() =>
      expect(property(dialog, "Size")).toBe("2.3 KiB (2,358 bytes)")
    );
  });

  it("opens the folder an item is in from its location", async () => {
    loggedIn();
    serve(dir("/docs/", [{ name: "a.txt", size: 3 }]), dir("/", root));
    await boot("/fb/files/docs/");

    fireEvent.click(await screen.findByText("a.txt"), { detail: 1 });
    fireEvent.click(button("Properties"));
    const dialog = await properties();
    expect(property(dialog, "Full path")).toBe("/docs/a.txt");
    fireEvent.click(within(dialog).getByRole("button", { name: "/docs" }));

    // The location is the folder already open, so the listing stays.
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(where()).toBe("/fb/files/docs/");
  });

  /** Answers GET /api/properties<path> with `body`, filled in like a stat. */
  const stat =
    (path: string, body: Partial<ResourceProperties> = {}) =>
    (url: string) =>
      url === `/fb/api/properties${path}`
        ? Response.json({
            path,
            name: path.split("/").filter(Boolean).pop() ?? "",
            isDir: path.endsWith("/"),
            isSymlink: false,
            type: "",
            size: 0,
            modified: "2026-01-02T03:04:05Z",
            mode: 420,
            ...body,
          })
        : undefined;

  it("adds the times, the space and the owner the server reports", async () => {
    loggedIn();
    serve(
      dir("/", root),
      stat("/notes.txt", {
        mime: "text/plain",
        size: 10,
        sizeOnDisk: 4096,
        created: "2025-05-06T07:08:09Z",
        accessed: "2026-03-04T05:06:07Z",
        changed: "2026-01-02T03:04:05Z",
        mode: 0o640,
        links: 2,
        owner: { uid: 1000, user: "media", gid: 100, group: "users" },
      })
    );
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByText("notes.txt"));
    fireEvent.click(
      within(await screen.findByRole("menu")).getByText("Properties")
    );
    const dialog = await properties();

    expect(
      await within(dialog).findByText("Text (.txt) · text/plain")
    ).toBeTruthy();
    expect(property(dialog, "Size")).toBe("10 bytes");
    expect(property(dialog, "Size on disk")).toContain("4,096 bytes");
    expect(property(dialog, "Created")).toContain("2025");
    expect(property(dialog, "Accessed")).not.toBeNull();
    expect(property(dialog, "Metadata changed")).not.toBeNull();
    expect(property(dialog, "Permissions")).toBe("-rw-r-----");
    expect(property(dialog, "Hard links")).toBe("2");
    expect(property(dialog, "Owner")).toBe("media (1000)");
    expect(property(dialog, "Group")).toBe("users (100)");
    expect(within(dialog).queryByText(/could not be loaded/)).toBeNull();
  });

  it("counts a folder up as the server walks it", async () => {
    loggedIn();
    serve(
      dir("/", root),
      stat("/docs/", { numDirs: 1, numFiles: 3 }),
      walkRoute
    );
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByText("docs"));
    fireEvent.click(
      within(await screen.findByRole("menu")).getByText("Properties")
    );
    const dialog = await properties();

    // Until the count reports, what is directly inside.
    await vi.waitFor(() =>
      expect(property(dialog, "Contents")).toBe(
        "3 files, 1 folder directly inside"
      )
    );
    expect(walks.map((walk) => walk.url)).toEqual(["/fb/api/dirsize/docs/"]);
    expect(
      within(dialog).getByRole("progressbar", { name: "Counting the contents" })
    ).toBeTruthy();

    walks[0].stream.write(progress({ files: 120, dirs: 9, size: 3000 }));
    await vi.waitFor(() =>
      expect(property(dialog, "Contents")).toBe("120 files, 9 folders")
    );
    expect(property(dialog, "Size")).toContain("3,000 bytes");
    expect(within(dialog).getByRole("button", { name: "Stop" })).toBeTruthy();

    walks[0].stream.write(
      progress({ files: 300, dirs: 20, size: 9000, errors: 2, done: true })
    );
    walks[0].stream.end();
    await vi.waitFor(() =>
      expect(property(dialog, "Contents")).toBe("300 files, 20 folders")
    );
    expect(property(dialog, "Size")).toBe("8.79 KiB (9,000 bytes)");
    expect(within(dialog).queryByRole("progressbar")).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Stop" })).toBeNull();
    expect(
      within(dialog).getByText("2 folders could not be read.")
    ).toBeTruthy();
  });

  it("stops counting and keeps the partial totals", async () => {
    loggedIn();
    serve(dir("/", root), walkRoute);
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByText("docs"));
    fireEvent.click(
      within(await screen.findByRole("menu")).getByText("Properties")
    );
    const dialog = await properties();
    await vi.waitFor(() => expect(walks).toHaveLength(1));
    walks[0].stream.write(progress({ files: 5, dirs: 1, size: 500 }));
    await vi.waitFor(() =>
      expect(property(dialog, "Contents")).toBe("5 files, 1 folder")
    );

    fireEvent.click(within(dialog).getByRole("button", { name: "Stop" }));
    expect(walks[0].signal.aborted).toBe(true);
    await vi.waitFor(() =>
      expect(property(dialog, "Contents")).toBe("At least 5 files, 1 folder")
    );
    expect(property(dialog, "Size")).toContain("At least 500 bytes");
    expect(within(dialog).queryByRole("progressbar")).toBeNull();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Count again" })
    );
    await vi.waitFor(() => expect(walks).toHaveLength(2));
    expect(within(dialog).getByRole("progressbar")).toBeTruthy();
  });

  it("closing the dialog stops the count", async () => {
    loggedIn();
    serve(dir("/", root), walkRoute);
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByText("docs"));
    fireEvent.click(
      within(await screen.findByRole("menu")).getByText("Properties")
    );
    const dialog = await properties();
    await vi.waitFor(() => expect(walks).toHaveLength(1));

    fireEvent.click(within(dialog).getByRole("button", { name: "OK" }));
    await vi.waitFor(() => expect(walks[0].signal.aborted).toBe(true));
  });

  it("marks totals cut off or stopped by the server's time limit", async () => {
    loggedIn();
    serve(dir("/", root), walkRoute);
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByText("docs"));
    fireEvent.click(
      within(await screen.findByRole("menu")).getByText("Properties")
    );
    const dialog = await properties();
    await vi.waitFor(() => expect(walks).toHaveLength(1));
    walks[0].stream.write(
      progress({ files: 7, dirs: 2, size: 70, timedOut: true, done: true })
    );
    walks[0].stream.end();

    await vi.waitFor(() =>
      expect(property(dialog, "Contents")).toBe("At least 7 files, 2 folders")
    );
    expect(
      within(dialog).getByText(
        "Counting stopped at the server's time limit, so the totals are incomplete."
      )
    ).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "Count again" })
    ).toBeTruthy();
  });

  it("retries a count the server turned away once, then gives up", async () => {
    loggedIn();
    let tries = 0;
    serve(dir("/", root), (url) => {
      if (!url.startsWith("/fb/api/dirsize/")) return undefined;
      tries++;
      return new Response("429 Too Many Requests", { status: 429 });
    });
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByText("docs"));
    fireEvent.click(
      within(await screen.findByRole("menu")).getByText("Properties")
    );
    const dialog = await properties();

    expect(
      await within(dialog).findByText(
        "The size of the folder could not be calculated.",
        {},
        { timeout: 3000 }
      )
    ).toBeTruthy();
    expect(tries).toBe(2);
    expect(property(dialog, "Size")).toBe("—Count again");
  });

  it("shows where a link points and copies it", async () => {
    loggedIn();
    serve(
      dir("/", [{ name: "latest.txt", size: 4, isSymlink: true }]),
      stat("/latest.txt", { symlink: { target: "/docs/real.txt" } })
    );
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByText("latest.txt"));
    fireEvent.click(
      within(await screen.findByRole("menu")).getByText("Properties")
    );
    const dialog = await properties();

    await vi.waitFor(() =>
      expect(property(dialog, "Symbolic link")).toBe("→ /docs/real.txt")
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Copy link target" })
    );
    await vi.waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("/docs/real.txt")
    );
  });

  it("says when a link points outside the user's files", async () => {
    loggedIn();
    serve(
      dir("/", [{ name: "away", size: 4, isSymlink: true }]),
      stat("/away", { symlink: { outsideScope: true } })
    );
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByText("away"));
    fireEvent.click(
      within(await screen.findByRole("menu")).getByText("Properties")
    );
    const dialog = await properties();

    await vi.waitFor(() =>
      expect(property(dialog, "Symbolic link")).toBe(
        "Points outside your files"
      )
    );
  });

  it("keeps the listing's properties when the server cannot say more", async () => {
    loggedIn();
    serve(dir("/", root));
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByText("notes.txt"));
    fireEvent.click(
      within(await screen.findByRole("menu")).getByText("Properties")
    );
    const dialog = await properties();

    expect(
      await within(dialog).findByText("Some properties could not be loaded.")
    ).toBeTruthy();
    expect(property(dialog, "Size")).toBe("10 bytes");
    expect(property(dialog, "Created")).toBeNull();
  });

  it("asks for nothing more about a selection", async () => {
    loggedIn();
    serve(dir("/", root));
    await boot("/fb/files/");

    await screen.findByText("notes.txt");
    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    fireEvent.keyDown(window, { key: "Enter", altKey: true });
    await properties();

    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("/api/properties")
      )
    ).toBe(false);
  });

  it("offers no checksums without the download permission", async () => {
    loggedIn({ download: false });
    serve(dir("/", root));
    await boot("/fb/files/");

    fireEvent.contextMenu(await screen.findByText("notes.txt"));
    fireEvent.click(
      within(await screen.findByRole("menu")).getByText("Properties")
    );

    const dialog = await properties();
    expect(property(dialog, "Size")).toBe("10 bytes");
    expect(within(dialog).queryByRole("tab")).toBeNull();
  });
});

describe("editing a text file", () => {
  const notesURL = "/fb/api/resources/docs/notes.txt";
  const rawURL = `${window.location.origin}/fb/api/raw/docs/notes.txt?inline=true`;
  let saved: { url: string; body: unknown }[];
  let disk: Uint8Array;
  let modified: string;

  /** GET and PUT of /docs/notes.txt, kept in `disk`, and its folder. */
  function notesFile() {
    serve(
      dir("/docs/", [{ name: "notes.txt", type: "text" }]),
      (url, init) => {
        if (url !== notesURL) return undefined;
        if (init.method === "PUT") {
          saved.push({ url, body: init.body });
          disk = new TextEncoder().encode(String(init.body));
          modified = "2026-01-02T03:04:06Z";
          return new Response("", { status: 200 });
        }
        return Response.json({
          ...dirListing("/"),
          path: "/docs/notes.txt",
          name: "notes.txt",
          isDir: false,
          size: disk.length,
          type: "text",
          extension: ".txt",
          modified,
          // What the server's JSON encoding makes of invalid UTF-8.
          content: new TextDecoder().decode(disk),
          items: undefined,
        });
      },
      (url) =>
        url === rawURL ? new Response(disk.slice(), { status: 200 }) : undefined
    );
  }

  /** The Ace editor on the page, once Ace is in its element. */
  function ace() {
    return vi.waitFor(() => {
      const element = screen.getByTestId("text-editor") as unknown as {
        env?: { editor: Ace.Editor };
      };
      expect(element.env).toBeDefined();
      return element.env!.editor;
    });
  }

  /** Types `text` at the end, and waits for the page to see the change. */
  async function type(text: string) {
    const editor = await ace();
    editor.navigateFileEnd();
    editor.insert(text);
    await vi.waitFor(() => expect(saveButton().disabled).toBe(false));
  }

  const saveButton = () =>
    screen.getByRole<HTMLButtonElement>("button", { name: "Save" });

  async function edit() {
    const router = await boot("/fb/files/docs/notes.txt");
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    await ace();
    return router;
  }

  beforeEach(() => {
    saved = [];
    disk = new TextEncoder().encode("hello\n");
    modified = "2026-01-02T03:04:05Z";
  });

  it("saves the changes with PUT and shows them once closed", async () => {
    loggedIn();
    notesFile();
    await edit();
    const editor = await ace();

    expect(editor.getValue()).toBe("hello\n");
    expect(editor.getReadOnly()).toBe(false);
    // Nothing to save yet; previous, next and the file actions are gone.
    expect(saveButton().disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();

    await type("world\n");
    fireEvent.click(saveButton());

    await vi.waitFor(() =>
      expect(saved).toEqual([{ url: notesURL, body: "hello\nworld\n" }])
    );
    await vi.waitFor(() => expect(saveButton().disabled).toBe(true));
    // The page has the file again, as saved.
    await vi.waitFor(() => expect(requested(notesURL)).toHaveLength(3));

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await vi.waitFor(async () =>
      expect((await ace()).getValue()).toBe("hello\nworld\n")
    );
    expect((await ace()).getReadOnly()).toBe(true);
    expect(where()).toBe("/fb/files/docs/notes.txt");
  });

  it("saves with Ctrl+S", async () => {
    loggedIn();
    notesFile();
    await edit();
    await type("!");

    fireEvent.keyDown(window, { key: "s", ctrlKey: true });

    await vi.waitFor(() =>
      expect(saved).toEqual([{ url: notesURL, body: "hello\n!" }])
    );
  });

  it("asks before closing with changes, and discards them", async () => {
    loggedIn();
    notesFile();
    await edit();
    await type("draft");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain(
      "Are you sure you wish to discard the changes you've made?"
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Discard" }));

    await vi.waitFor(async () =>
      expect((await ace()).getReadOnly()).toBe(true)
    );
    expect((await ace()).getValue()).toBe("hello\n");
    expect(saved).toEqual([]);
  });

  it("keeps the changes when leaving the page is canceled, and saves them on the way out", async () => {
    loggedIn();
    notesFile();
    serve(dir("/"));
    const router = await edit();
    await type("draft");

    // A link to another page of the app.
    act(() => {
      void router.navigate("/files/");
    });
    let dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(where()).toBe("/fb/files/docs/notes.txt");
    expect((await ace()).getValue()).toBe("hello\ndraft");

    act(() => {
      void router.navigate("/files/");
    });
    dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save changes" })
    );
    await vi.waitFor(() => expect(where()).toBe("/fb/files/"));
    expect(saved).toEqual([{ url: notesURL, body: "hello\ndraft" }]);
  });

  it("does not edit a file that is not UTF-8", async () => {
    loggedIn();
    disk = new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x0a]); // "café" in Latin-1
    notesFile();
    await boot("/fb/files/docs/notes.txt");
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Only UTF-8 text files can be edited."
    );
    await vi.waitFor(async () =>
      expect((await ace()).getReadOnly()).toBe(true)
    );
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("offers no Edit without the permission to modify", async () => {
    loggedIn({ modify: false });
    notesFile();
    await boot("/fb/files/docs/notes.txt");
    await ace();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});
