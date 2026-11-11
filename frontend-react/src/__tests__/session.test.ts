import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchJSON, fetchURL, StatusError } from "@/api/utils";
import { useAuthStore } from "@/stores/auth";
import { makeToken } from "@/test/jwt";
import { parseToken } from "@/utils/auth";
import { setNavigate } from "@/utils/navigation";

const navigate = vi.fn();

beforeEach(() => {
  setNavigate(navigate);
  parseToken(makeToken());
});

afterEach(() => {
  const { logoutTimer } = useAuthStore.getState();
  if (logoutTimer) clearTimeout(logoutTimer);
  useAuthStore.getState().clearUser();
  setNavigate(null);
  navigate.mockReset();
  vi.unstubAllGlobals();
});

describe("the API client session binding", () => {
  it("sends the session token as X-Auth", async () => {
    const jwt = useAuthStore.getState().jwt;
    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response("{}", { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);

    await fetchJSON("/api/usage/");

    expect(fetchMock).toHaveBeenCalledWith("/api/usage/", {
      headers: { "X-Auth": jwt },
    });
  });

  it("renews the token when the server asks for it", async () => {
    const old = useAuthStore.getState().jwt;
    const renewed = makeToken({ username: "renewed" });
    const fetchMock = vi.fn<typeof fetch>(async (input) =>
      String(input) === "/api/renew"
        ? new Response(renewed, { status: 200 })
        : new Response("{}", {
            status: 200,
            headers: { "X-Renew-Token": "true" },
          })
    );
    vi.stubGlobal("fetch", fetchMock);

    await fetchURL("/api/resources/", {});

    expect(fetchMock).toHaveBeenLastCalledWith("/api/renew", {
      method: "POST",
      headers: { "X-Auth": old },
    });
    expect(useAuthStore.getState().jwt).toBe(renewed);
    expect(useAuthStore.getState().user?.username).toBe("renewed");
    expect(localStorage.getItem("jwt")).toBe(renewed);
  });

  it("throws on a failed renew without logging out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) =>
        String(input) === "/api/renew"
          ? new Response("500 Internal Server Error", { status: 500 })
          : new Response("{}", {
              status: 200,
              headers: { "X-Renew-Token": "true" },
            })
      )
    );

    await expect(fetchURL("/api/resources/", {})).rejects.toBeInstanceOf(
      StatusError
    );
    expect(useAuthStore.getState().user).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("logs out on a 401", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        async () => new Response("401 Unauthorized", { status: 401 })
      )
    );

    await expect(fetchURL("/api/resources/", {})).rejects.toMatchObject({
      status: 401,
    });
    expect(useAuthStore.getState().user).toBeNull();
    expect(localStorage.getItem("jwt")).toBe("");
    expect(navigate).toHaveBeenCalledWith("/login");
  });

  it("does not log out on a 401 from an unauthenticated request", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        async () => new Response("401 Unauthorized", { status: 401 })
      )
    );

    await expect(
      fetchURL("/api/public/share/abc", {}, false)
    ).rejects.toMatchObject({ status: 401 });
    expect(useAuthStore.getState().user).not.toBeNull();
  });

  it("marks an aborted request as canceled", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => {
        // What fetch rejects with after AbortController.abort(). Not a
        // DOMException: jsdom's is not an instance of this realm's Error.
        throw Object.assign(new Error("aborted"), { name: "AbortError" });
      })
    );

    await expect(fetchURL("/api/resources/", {})).rejects.toMatchObject({
      status: 0,
      is_canceled: true,
    });
  });
});
