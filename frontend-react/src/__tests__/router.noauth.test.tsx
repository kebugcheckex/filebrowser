import { render, screen } from "@testing-library/react";
// react-router/dom resolves to a CommonJS build under Vitest, which brings a
// second copy of the router contexts. The RouterProvider from react-router is
// the same component without the flushSync option the tests do not use.
import { RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import "@/i18n";
import { createAppRouter } from "@/router";
import { useAuthStore } from "@/stores/auth";
import { makeToken } from "@/test/jwt";

// What http/static.go injects for --auth.method=noauth: no login page.
vi.hoisted(() => {
  Object.assign(window.FileBrowser, {
    NoAuth: true,
    AuthMethod: "noauth",
    LoginPage: false,
  });
});

afterEach(() => {
  const { logoutTimer } = useAuthStore.getState();
  if (logoutTimer) clearTimeout(logoutTimer);
  useAuthStore.getState().clearUser();
  vi.unstubAllGlobals();
});

it("logs in with empty credentials at boot and offers no logout", async () => {
  const fetchMock = vi.fn<typeof fetch>(
    async () => new Response(makeToken({ username: "admin" }), { status: 200 })
  );
  vi.stubGlobal("fetch", fetchMock);
  window.history.replaceState(null, "", "/v2/files/");

  render(<RouterProvider router={createAppRouter("/v2")} />);

  expect(await screen.findByText("Signed in as admin.")).toBeTruthy();
  expect(window.location.pathname).toBe("/v2/files/");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/login",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ username: "", password: "", recaptcha: "" }),
    })
  );
  expect(screen.queryByRole("button", { name: "Logout" })).toBeNull();
});
