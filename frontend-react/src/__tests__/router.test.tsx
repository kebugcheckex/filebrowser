import { act, fireEvent, render, screen } from "@testing-library/react";
// react-router/dom resolves to a CommonJS build under Vitest, which brings a
// second copy of the router contexts. The RouterProvider from react-router is
// the same component without the flushSync option the tests do not use.
import { RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { routerBasename } from "@/config";
import { createAppRouter, relativeLocation, safeRedirect } from "@/router";
import { useAuthStore } from "@/stores/auth";
import { makeToken } from "@/test/jwt";
import { withEmptyListings } from "@/test/resources";

// A server started with --baseURL /filebrowser serves this UI under
// /filebrowser/v2 and its API under /filebrowser/api.
vi.hoisted(() => {
  Object.assign(window.FileBrowser, {
    BaseURL: "/filebrowser",
    UIBaseURL: "/filebrowser/v2",
    StaticURL: "/filebrowser/v2/static",
  });
});

type FetchHandler = (url: string, init: RequestInit) => Response;

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

// Directory listings come back empty, so a files page reads "It feels lonely
// here...".
function mockFetch(handler: FetchHandler) {
  const withListings = withEmptyListings(handler, "/filebrowser");
  fetchMock = vi.fn<typeof fetch>(async (input, init) =>
    withListings(String(input), init ?? {})
  );
  vi.stubGlobal("fetch", fetchMock);
}

function loginReturns(token: string) {
  mockFetch((url, init) => {
    if (url === "/filebrowser/api/login" && init.method === "POST") {
      return new Response(token, { status: 200 });
    }
    return new Response("unexpected request", { status: 500 });
  });
}

async function boot(path: string) {
  window.history.replaceState(null, "", path);
  const router = createAppRouter(routerBasename(window.FileBrowser.UIBaseURL));
  render(<RouterProvider router={router} />);
  return router;
}

const emptyListing = "It feels lonely here...";

const where = () => window.location.pathname + window.location.search;

async function submitLogin(username: string, password: string) {
  fireEvent.change(await screen.findByLabelText("Username"), {
    target: { value: username },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: password },
  });
  fireEvent.click(screen.getByRole("button", { name: "Login" }));
}

beforeEach(() => {
  mockFetch(() => new Response("unexpected request", { status: 500 }));
});

afterEach(() => {
  const { logoutTimer } = useAuthStore.getState();
  if (logoutTimer) clearTimeout(logoutTimer);
  useAuthStore.getState().clearUser();
  vi.unstubAllGlobals();
});

describe("relativeLocation", () => {
  it("strips the basename and keeps the encoded path and query", () => {
    const request = new Request(
      "http://host/filebrowser/v2/files/a%23b/?x=1#h"
    );
    expect(relativeLocation(request, "/filebrowser/v2")).toBe(
      "/files/a%23b/?x=1#h"
    );
  });

  it("maps the bare basename to the root path", () => {
    const request = new Request("http://host/filebrowser/v2");
    expect(relativeLocation(request, "/filebrowser/v2")).toBe("/");
  });

  it("leaves the path alone for a root basename", () => {
    const request = new Request("http://host/files/a");
    expect(relativeLocation(request, "/")).toBe("/files/a");
  });
});

describe("safeRedirect", () => {
  it.each([
    ["/files/a?b=1", "/files/a?b=1"],
    [null, "/files/"],
    ["", "/files/"],
    ["files/a", "/files/"],
    ["https://evil.example/", "/files/"],
    ["//evil.example/", "/files/"],
    ["/\\evil.example/", "/files/"],
  ])("maps %j to %j", (target, want) => {
    expect(safeRedirect(target)).toBe(want);
  });
});

describe("routing under the /filebrowser/v2 basename", () => {
  it("sends a logged-out user to the login page with a redirect", async () => {
    await boot("/filebrowser/v2/files/a%20b/");

    expect(await screen.findByLabelText("Username")).toBeTruthy();
    expect(where()).toBe(
      "/filebrowser/v2/login?redirect=%2Ffiles%2Fa%2520b%2F"
    );
    expect(document.title).toBe("Login - File Browser");
  });

  it("logs in through the API under the BaseURL and follows the redirect", async () => {
    const token = makeToken({ username: "alice" });
    loginReturns(token);
    await boot("/filebrowser/v2/files/a%20b/");

    await submitLogin("alice", "secret");

    expect(await screen.findByText(emptyListing)).toBeTruthy();
    expect(where()).toBe("/filebrowser/v2/files/a%20b/");
    expect(fetchMock).toHaveBeenCalledWith(
      "/filebrowser/api/login",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          username: "alice",
          password: "secret",
          recaptcha: "",
        }),
      })
    );
    expect(localStorage.getItem("jwt")).toBe(token);
    expect(document.cookie).toContain(`auth=${token}`);
    expect(document.title).toBe("a b - Files - File Browser");
  });

  it("does not follow a redirect that leaves the UI", async () => {
    loginReturns(makeToken());
    await boot(
      "/filebrowser/v2/login?redirect=" + encodeURIComponent("//evil.example/")
    );

    await submitLogin("alice", "secret");

    expect(await screen.findByText(emptyListing)).toBeTruthy();
    expect(where()).toBe("/filebrowser/v2/files/");
  });

  it("shows wrong credentials for a 403", async () => {
    mockFetch(() => new Response("403 Forbidden", { status: 403 }));
    await boot("/filebrowser/v2/login");

    await submitLogin("alice", "wrong");

    expect(await screen.findByText("Wrong credentials")).toBeTruthy();
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("renews a stored token at boot and leaves the login page", async () => {
    const stored = makeToken();
    const renewed = makeToken({ username: "renewed" });
    localStorage.setItem("jwt", stored);
    mockFetch((url, init) => {
      const headers = init.headers as Record<string, string>;
      if (url === "/filebrowser/api/renew" && headers["X-Auth"] === stored) {
        return new Response(renewed, { status: 200 });
      }
      return new Response("unexpected request", { status: 500 });
    });

    await boot("/filebrowser/v2/login");

    expect(await screen.findByText(emptyListing)).toBeTruthy();
    expect(where()).toBe("/filebrowser/v2/files/");
    expect(useAuthStore.getState().jwt).toBe(renewed);
  });

  it("treats a rejected stored token as logged out", async () => {
    localStorage.setItem("jwt", makeToken());
    mockFetch(() => new Response("401 Unauthorized", { status: 401 }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    await boot("/filebrowser/v2/files/");

    expect(await screen.findByLabelText("Username")).toBeTruthy();
    expect(where()).toBe("/filebrowser/v2/login?redirect=%2Ffiles%2F");
  });

  it("sends a non-admin user on an admin route to 403", async () => {
    localStorage.setItem("jwt", makeToken());
    mockFetch(() => new Response(makeToken(), { status: 200 }));

    await boot("/filebrowser/v2/settings/global");

    expect(
      await screen.findByText("You don't have permissions to access this.")
    ).toBeTruthy();
    expect(where()).toBe("/filebrowser/v2/403");
  });

  it("lets an admin open an admin route", async () => {
    const admin = makeToken({ perm: { admin: true } });
    localStorage.setItem("jwt", admin);
    mockFetch(() => new Response(admin, { status: 200 }));

    await boot("/filebrowser/v2/settings/users/2");

    expect(await screen.findByText("Signed in as alice.")).toBeTruthy();
    expect(where()).toBe("/filebrowser/v2/settings/users/2");
    expect(document.title).toBe("User - File Browser");
  });

  it("sends a logged-out user on an admin route to the login page", async () => {
    await boot("/filebrowser/v2/settings/global");

    expect(await screen.findByLabelText("Username")).toBeTruthy();
    expect(where()).toBe("/filebrowser/v2/login?redirect=%2Fsettings%2Fglobal");
  });

  it.each([
    ["/filebrowser/v2", "/filebrowser/v2/files/"],
    ["/filebrowser/v2/", "/filebrowser/v2/files/"],
    ["/filebrowser/v2/docs/a%23b", "/filebrowser/v2/files/docs/a%23b"],
  ])("redirects %s into /files", async (path, want) => {
    localStorage.setItem("jwt", makeToken());
    mockFetch(() => new Response(makeToken(), { status: 200 }));

    await boot(path);

    expect(await screen.findByText(emptyListing)).toBeTruthy();
    expect(where()).toBe(want);
  });

  it("logs out from the header and clears the cookie and token", async () => {
    localStorage.setItem("jwt", makeToken());
    mockFetch(() => new Response(makeToken(), { status: 200 }));
    await boot("/filebrowser/v2/files/");

    fireEvent.click(await screen.findByRole("button", { name: "Logout" }));

    expect(await screen.findByLabelText("Username")).toBeTruthy();
    expect(where()).toBe("/filebrowser/v2/login");
    expect(localStorage.getItem("jwt")).toBe("");
    expect(document.cookie).not.toContain("auth=");
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("logs out when the token expires and says why", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      loginReturns(makeToken({}, 60));
      await boot("/filebrowser/v2/login");
      await submitLogin("alice", "secret");
      expect(await screen.findByText(emptyListing)).toBeTruthy();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(61_000);
      });

      expect(
        await screen.findByText("You have been logged out due to inactivity.")
      ).toBeTruthy();
      expect(where()).toBe("/filebrowser/v2/login?logout-reason=inactivity");
    } finally {
      vi.useRealTimers();
    }
  });
});
