import {
  createBrowserRouter,
  redirect,
  type LoaderFunctionArgs,
  type RouteObject,
} from "react-router";
import { useAuthStore } from "@/stores/auth";
import { initAuth } from "@/utils/auth";
import { setNavigate } from "@/utils/navigation";
import ErrorPage from "@/views/ErrorPage";
import Files from "@/views/Files";
import Layout from "@/views/Layout";
import Loading from "@/views/Loading";
import Login from "@/views/Login";
import NotYetAvailable from "@/views/NotYetAvailable";
import Root from "@/views/Root";
import Shares from "@/views/settings/Shares";

/** Route handle read by Root to set the document title. */
export interface RouteHandle {
  title?: string;
}

/**
 * Returns the path of a request relative to the router basename, with its
 * query and hash, as the encoded string the browser sent.
 */
export function relativeLocation(request: Request, basename: string): string {
  const url = new URL(request.url);
  let path = url.pathname;
  if (basename !== "/") {
    path = path.slice(basename.length);
  }
  if (!path.startsWith("/")) {
    path = "/" + path;
  }
  return path + url.search + url.hash;
}

/**
 * Accepts a login `redirect` parameter only when it is a path inside this UI.
 * Anything else (a full URL, a protocol-relative "//host", a backslash form
 * browsers treat like one) goes to the file listing.
 */
export function safeRedirect(target: string | null): string {
  if (
    target === null ||
    !target.startsWith("/") ||
    target.startsWith("//") ||
    target.startsWith("/\\")
  ) {
    return "/files/";
  }
  return target;
}

export function appRoutes(basename: string): RouteObject[] {
  // The first route resolution waits for initAuth, as the Vue router does in
  // beforeResolve. Every guard awaits the same promise because React Router
  // runs the loaders of nested routes in parallel.
  let authReady: Promise<void> | null = null;
  const ready = () => (authReady ??= initAuth());

  const isLoggedIn = () => useAuthStore.getState().user !== null;

  const toLogin = (request: Request) =>
    redirect(
      `/login?${new URLSearchParams({
        redirect: relativeLocation(request, basename),
      }).toString()}`
    );

  const requireAuth = async ({ request }: LoaderFunctionArgs) => {
    await ready();
    return isLoggedIn() ? null : toLogin(request);
  };

  const requireAdmin = async ({ request }: LoaderFunctionArgs) => {
    await ready();
    const { user } = useAuthStore.getState();
    if (user === null) return toLogin(request);
    return user.perm.admin ? null : redirect("/403");
  };

  const loginLoader = async () => {
    await ready();
    return isLoggedIn() ? redirect("/files/") : null;
  };

  // Anything else is a path inside /files, kept encoded as the browser sent
  // it so that "%2F" or "%23" in a file name survive the redirect.
  const catchAll = ({ request }: LoaderFunctionArgs) => {
    const path = new URL(
      relativeLocation(request, basename),
      "http://localhost"
    ).pathname;
    return redirect(`/files${path}`);
  };

  const settingsRoute = (path: string, title: string, admin = false) => ({
    path,
    loader: admin ? requireAdmin : undefined,
    element: <NotYetAvailable />,
    handle: { title } satisfies RouteHandle,
  });

  return [
    {
      id: "root",
      element: <Root />,
      hydrateFallbackElement: <Loading />,
      errorElement: <ErrorPage errorCode={500} showHeader />,
      loader: async () => {
        await ready();
        return null;
      },
      children: [
        {
          path: "login",
          loader: loginLoader,
          element: <Login />,
          handle: { title: "sidebar.login" } satisfies RouteHandle,
        },
        {
          // No auth guard: the share is the credential. The browser is in
          // its own chunk with the QR code library.
          path: "share/*",
          element: <Layout />,
          children: [
            {
              path: "*",
              lazy: async () => ({
                Component: (await import("@/views/Share")).default,
              }),
              handle: { title: "buttons.share" } satisfies RouteHandle,
            },
          ],
        },
        {
          loader: requireAuth,
          element: <Layout />,
          children: [
            {
              path: "files/*",
              element: <Files />,
              handle: { title: "files.files" } satisfies RouteHandle,
            },
            {
              path: "settings",
              children: [
                { index: true, loader: () => redirect("/settings/profile") },
                settingsRoute("profile", "settings.profileSettings"),
                {
                  path: "shares",
                  element: <Shares />,
                  handle: {
                    title: "settings.shareManagement",
                  } satisfies RouteHandle,
                },
                settingsRoute("global", "settings.globalSettings", true),
                settingsRoute("users", "settings.users", true),
                settingsRoute("users/:id", "settings.user", true),
              ],
            },
          ],
        },
        {
          path: "403",
          element: <ErrorPage errorCode={403} showHeader />,
          handle: { title: "errors.forbidden" } satisfies RouteHandle,
        },
        {
          path: "404",
          element: <ErrorPage errorCode={404} showHeader />,
          handle: { title: "errors.notFound" } satisfies RouteHandle,
        },
        {
          path: "500",
          element: <ErrorPage errorCode={500} showHeader />,
          handle: { title: "errors.internal" } satisfies RouteHandle,
        },
        { index: true, loader: catchAll },
        { path: "*", loader: catchAll },
      ],
    },
  ];
}

export function createAppRouter(basename: string) {
  const router = createBrowserRouter(appRoutes(basename), { basename });
  setNavigate((to) => router.navigate(to));
  return router;
}
