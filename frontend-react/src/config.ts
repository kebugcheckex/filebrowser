/**
 * Returns the React Router basename for a UIBaseURL injected by the server.
 * The server sends "" for an app at the root of a server without a BaseURL,
 * which React Router expects as "/".
 */
export function routerBasename(uiBaseURL: string | undefined): string {
  const trimmed = (uiBaseURL ?? "").replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}
