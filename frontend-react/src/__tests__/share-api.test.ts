import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pub, share } from "@/api";
import { useAuthStore } from "@/stores/auth";
import { sortShares } from "@/utils/shares";
import { clickSelection } from "@/views/files/selection";

// A server started with --baseURL /fb.
vi.hoisted(() => {
  Object.assign(window.FileBrowser, { BaseURL: "/fb", UIBaseURL: "/fb/v2" });
});

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let answer: () => Response;
let clicked: HTMLAnchorElement[];

const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url: String(url),
    method: init?.method,
    body: init?.body,
  }));

const header = (index: number, name: string) =>
  new Headers(fetchMock.mock.calls[index][1]?.headers).get(name);

beforeEach(() => {
  useAuthStore.setState({ jwt: "the-token" });
  answer = () => Response.json([]);
  fetchMock = vi.fn<typeof fetch>(async () => answer());
  vi.stubGlobal("fetch", fetchMock);
  clicked = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    clicked.push(this);
  });
});

afterEach(() => {
  useAuthStore.getState().clearUser();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("share", () => {
  it("gets and deletes the shares of a path with the session", async () => {
    await share.get("/files/a%23b/c.txt");
    await share.remove("abc123");

    expect(calls()).toEqual([
      { url: "/fb/api/share/a%23b/c.txt", method: undefined, body: undefined },
      { url: "/fb/api/share/abc123", method: "DELETE", body: undefined },
    ]);
    expect(header(0, "X-Auth")).toBe("the-token");
  });

  it("creates a permanent share with an empty body", async () => {
    answer = () => Response.json({ hash: "h", path: "/c.txt", expire: 0 });

    expect(await share.create("/files/c.txt")).toEqual({
      hash: "h",
      path: "/c.txt",
      expire: 0,
    });
    expect(calls()).toEqual([
      { url: "/fb/api/share/c.txt", method: "POST", body: "{}" },
    ]);
  });

  it("sends the duration and the password", async () => {
    answer = () => Response.json({ hash: "h", path: "/c.txt", expire: 1 });

    await share.create("/files/c.txt", "pw", "3", "days");

    expect(calls()).toEqual([
      {
        url: "/fb/api/share/c.txt?expires=3&unit=days",
        method: "POST",
        body: JSON.stringify({ password: "pw", expires: "3", unit: "days" }),
      },
    ]);
  });

  it("links to the canonical share path, not this UI's", () => {
    expect(share.getShareURL({ hash: "abc" })).toBe(
      `${window.location.origin}/fb/share/abc`
    );
  });
});

describe("pub", () => {
  const listing = {
    path: "/",
    name: "shared",
    isDir: true,
    items: [
      { path: "/a#b", name: "a#b", isDir: true },
      { path: "/x y.txt", name: "x y.txt", isDir: false },
    ],
  };

  it("fetches with the password encoded", async () => {
    answer = () => Response.json(listing);

    const req = await pub.fetch("/share/abc", "p@ss wörd");

    expect(calls()[0].url).toBe("/fb/api/public/share/abc");
    expect(header(0, "X-SHARE-PASSWORD")).toBe("p%40ss%20w%C3%B6rd");
    expect(req.url).toBe("/share/abc/");
    expect(req.hash).toBe("abc");
    expect(req.items.map((item) => item.url)).toEqual([
      "/share/abc/a%23b/",
      "/share/abc/x%20y.txt",
    ]);
  });

  it("keeps the session when a share asks for its password", async () => {
    answer = () => new Response("", { status: 401 });

    await expect(pub.fetch("/share/abc")).rejects.toMatchObject({
      status: 401,
    });
    expect(useAuthStore.getState().jwt).toBe("the-token");
  });

  it("builds the download and view URLs with the token", () => {
    const access = { hash: "abc", token: "t k" };

    expect(pub.getDownloadURL(access, "/a#b/x y.txt")).toBe(
      `${window.location.origin}/fb/api/public/dl/abc/a%23b/x%20y.txt?token=t+k`
    );
    expect(pub.getDownloadURL({ hash: "abc" }, "", true)).toBe(
      `${window.location.origin}/fb/api/public/dl/abc?inline=true`
    );
    expect(pub.getViewURL(access, "/i.html")).toBe(
      `${window.location.origin}/fb/api/public/view/abc/i.html?token=t+k`
    );
  });

  it("checks a file, then downloads it from its encoded path", async () => {
    answer = () => new Response("x", { status: 206 });

    await pub.download(
      { hash: "abc", token: "tok" },
      "/a#b/x y.txt",
      "x y.txt"
    );

    expect(calls()[0].url).toBe(
      "/fb/api/public/dl/abc/a%23b/x%20y.txt?token=tok"
    );
    expect(header(0, "Range")).toBe("bytes=0-0");
    expect(clicked[0].getAttribute("href")).toBe(
      "/fb/api/public/dl/abc/a%23b/x%20y.txt?token=tok"
    );
    expect(clicked[0].download).toBe("x y.txt");
  });

  it("downloads an empty file, which no range fits", async () => {
    answer = () => new Response("", { status: 416 });

    await pub.download({ hash: "abc" }, "/empty", "empty");

    expect(clicked[0].getAttribute("href")).toBe(
      "/fb/api/public/dl/abc/empty?"
    );
  });

  it("archives one folder on its path, and several items in files", () => {
    pub.downloadArchive("zip", { hash: "abc" }, "/a#b/");
    pub.downloadArchive(
      "targz",
      { hash: "abc", token: "tok" },
      "/a#b/",
      "/x,y.txt"
    );

    expect(clicked.map((link) => link.getAttribute("href"))).toEqual([
      "/fb/api/public/dl/abc/a%23b/?algo=zip",
      "/fb/api/public/dl/abc/?files=%2Fa%2523b%2F%2C%2Fx%252Cy.txt&algo=targz&token=tok",
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("sortShares", () => {
  it("puts the permanent shares first, then the ones expiring soonest", () => {
    const links = [
      { hash: "b", path: "/", expire: 300 },
      { hash: "p", path: "/", expire: 0 },
      { hash: "a", path: "/", expire: 100 },
    ];

    expect(sortShares(links).map((link) => link.hash)).toEqual(["p", "a", "b"]);
    expect(links.map((link) => link.hash)).toEqual(["b", "p", "a"]);
  });
});

describe("clickSelection", () => {
  // Shown in the order 2, 0, 1, 3.
  const order = [2, 0, 1, 3];
  const plain = { toggle: false, range: false };

  it("selects only the item clicked", () => {
    expect(clickSelection([0, 1], order, 3, plain)).toEqual([3]);
  });

  it("toggles an item with Ctrl", () => {
    const toggle = { toggle: true, range: false };
    expect(clickSelection([0], order, 1, toggle)).toEqual([0, 1]);
    expect(clickSelection([0, 1], order, 0, toggle)).toEqual([1]);
  });

  it("selects the range shown from the first item selected with Shift", () => {
    const range = { toggle: false, range: true };
    expect(clickSelection([2], order, 1, range)).toEqual([2, 0, 1]);
    expect(clickSelection([1], order, 2, range)).toEqual([1, 2, 0]);
    expect(clickSelection([], order, 1, range)).toEqual([1]);
  });
});
