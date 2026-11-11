import { act, fireEvent, render, screen, within } from "@testing-library/react";
// See router.test.tsx for why RouterProvider comes from react-router.
import { RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { createAppRouter } from "@/router";
import { useAuthStore } from "@/stores/auth";
import { useNotificationStore } from "@/stores/notifications";
import { makeToken } from "@/test/jwt";
import { dirListing, type ItemSpec } from "@/test/resources";
import { breadcrumbItems } from "@/utils/breadcrumbs";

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
  const router = createAppRouter("/fb/v2");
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
    await boot("/fb/v2/files/");

    fireEvent.change(await screen.findByLabelText("Username"), {
      target: { value: "alice" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    const table = await screen.findByRole("table", { name: "Files" });
    expect(where()).toBe("/fb/v2/files/");
    expect(document.title).toBe("My files - Files - File Browser");
    // Folders first, then files, in the order the server sent them.
    expect(
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((tr) => tr.querySelector("td")?.textContent)
    ).toEqual(["docs", "a#b", "report.pdf", "notes.txt"]);
    expect(within(row("report.pdf")).getByText("2 KiB")).toBeTruthy();
    expect(within(row("docs")).getByText("—")).toBeTruthy();

    // Nothing selected: nothing to download yet.
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();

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
    expect(where()).toBe("/fb/v2/files/");
  });

  it("offers no download without the download permission", async () => {
    loggedIn({ download: false });
    serve(dir("/", root));
    await boot("/fb/v2/files/");

    fireEvent.click(await screen.findByText("report.pdf"), { detail: 1 });

    expect(row("report.pdf").getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
  });

  it("does not download a folder on its own", async () => {
    loggedIn();
    serve(dir("/", root));
    await boot("/fb/v2/files/");

    fireEvent.click(await screen.findByText("docs"), { detail: 1 });

    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
  });

  it("reports a refused download instead of saving an empty file", async () => {
    loggedIn();
    serve(dir("/", root), (url) =>
      url === "/fb/api/raw/report.pdf"
        ? new Response(null, { status: 202 })
        : undefined
    );
    await boot("/fb/v2/files/");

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
    await boot("/fb/v2/files/");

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
    await boot("/fb/v2/files/");

    fireEvent.click(await screen.findByText("a#b"), { detail: 2 });
    fireEvent.click(await screen.findByText("inner"), { detail: 2 });

    expect(await screen.findByText("deep.txt")).toBeTruthy();
    expect(where()).toBe("/fb/v2/files/a%23b/inner/");
    expect(requested("/fb/api/resources/a%23b/inner/")).toHaveLength(1);
    expect(document.title).toBe("inner - Files - File Browser");

    const trail = screen.getByRole("navigation");
    expect(within(trail).getByText("inner").getAttribute("aria-current")).toBe(
      "page"
    );
    fireEvent.click(within(trail).getByText("a#b"));

    expect(await screen.findByText("inner")).toBeTruthy();
    expect(where()).toBe("/fb/v2/files/a%23b/");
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
    await boot("/fb/v2/files/");

    fireEvent.click(await screen.findByText("docs"), { detail: 1 });

    expect(await screen.findByText("It feels lonely here...")).toBeTruthy();
    expect(where()).toBe("/fb/v2/files/docs/");
  });

  it("opens the focused row with Enter", async () => {
    loggedIn();
    serve(dir("/", root), dir("/docs/"));
    await boot("/fb/v2/files/");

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
    const router = await boot("/fb/v2/files/slow/");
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
    await boot("/fb/v2/files/gone/");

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
    await boot("/fb/v2/files/report.pdf");

    expect(
      await screen.findByRole("heading", { name: "report.pdf" })
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "current UI" }).getAttribute("href")
    ).toBe("/fb/files/report.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Download" }));

    await vi.waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0].getAttribute("href")).toBe("/fb/api/raw/report.pdf");
  });
});
