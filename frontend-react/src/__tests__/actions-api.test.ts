import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { files as api, users } from "@/api";
import { useAuthStore } from "@/stores/auth";

// A server started with --baseURL /fb.
vi.hoisted(() => {
  Object.assign(window.FileBrowser, { BaseURL: "/fb", UIBaseURL: "/fb/v2" });
});

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let clicked: HTMLAnchorElement[];

const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url: String(url),
    method: init?.method,
    body: init?.body,
  }));

beforeEach(() => {
  useAuthStore.setState({ jwt: "the-token" });
  fetchMock = vi.fn<typeof fetch>(
    async () => new Response("", { status: 200 })
  );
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

describe("downloadArchive", () => {
  it("archives a single folder on its own path", () => {
    api.downloadArchive("zip", "/files/a%23b/");

    expect(clicked[0].getAttribute("href")).toBe("/fb/api/raw/a%23b/?algo=zip");
    expect(clicked[0].download).toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
    // The link does not stay in the page.
    expect(clicked[0].isConnected).toBe(false);
  });

  it("lists several items in the files parameter", () => {
    api.downloadArchive("tarzst", "/files/a%23b/", "/files/x,y.txt");

    expect(clicked[0].getAttribute("href")).toBe(
      "/fb/api/raw/?files=%2Fa%2523b%2F%2C%2Fx%2Cy.txt&algo=tarzst"
    );
  });
});

describe("move and copy", () => {
  it("sends one PATCH per item with the encoded destination", async () => {
    await api.move([
      { from: "/files/a%20b.txt", to: "/files/dir/a%20b.txt" },
      { from: "/files/c.txt", to: "/files/dir/c.txt", overwrite: true },
    ]);
    await api.copy([{ from: "/files/c.txt", to: "/files/c.txt" }], false, true);

    expect(calls()).toEqual([
      {
        url: "/fb/api/resources/a%20b.txt?action=rename&destination=%2Fdir%2Fa%2520b.txt&override=false&rename=false",
        method: "PATCH",
        body: undefined,
      },
      {
        url: "/fb/api/resources/c.txt?action=rename&destination=%2Fdir%2Fc.txt&override=true&rename=false",
        method: "PATCH",
        body: undefined,
      },
      {
        url: "/fb/api/resources/c.txt?action=copy&destination=%2Fc.txt&override=false&rename=true",
        method: "PATCH",
        body: undefined,
      },
    ]);
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      "X-Auth": "the-token",
    });
  });

  it("rejects with the server's message", async () => {
    fetchMock.mockResolvedValue(new Response("409 Conflict", { status: 409 }));

    await expect(
      api.move([{ from: "/files/a", to: "/files/b" }])
    ).rejects.toMatchObject({ message: "409 Conflict", status: 409 });
  });
});

describe("remove", () => {
  it("deletes the resource", async () => {
    await api.remove("/files/dir/a%23b.txt");

    expect(calls()).toEqual([
      {
        url: "/fb/api/resources/dir/a%23b.txt",
        method: "DELETE",
        body: undefined,
      },
    ]);
  });
});

describe("users.update", () => {
  it("sends only the fields named in which", async () => {
    await users.update({ id: 3, viewMode: "mosaic" }, ["viewMode"]);

    const [{ url, method, body }] = calls();
    expect([url, method]).toEqual(["/fb/api/users/3", "PUT"]);
    expect(JSON.parse(String(body))).toEqual({
      what: "user",
      which: ["viewMode"],
      data: { id: 3, viewMode: "mosaic" },
    });
  });

  it("adds the current password when one is given", async () => {
    await users.update({ id: 3, password: "new" }, ["password"], "old");

    expect(JSON.parse(String(calls()[0].body))).toMatchObject({
      current_password: "old",
    });
  });
});
