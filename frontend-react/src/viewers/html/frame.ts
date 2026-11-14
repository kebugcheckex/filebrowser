/**
 * The sandbox of the HTML preview in Editor.vue. No `allow-scripts`, so the
 * page runs no script, on top of the `script-src 'none'` the view handler
 * sends. `allow-same-origin` lets the page's stylesheets and images load
 * with the auth cookie, which the server checks like any other request.
 * Popups let a `target="_blank"` link open, outside the sandbox.
 */
export const HTML_SANDBOX =
  "allow-same-origin allow-popups allow-popups-to-escape-sandbox";

/**
 * The view URL with a key that changes when the file does, so the frame does
 * not show a copy the browser cached before an edit.
 */
export function frameURL(viewURL: string, modified: string): string {
  const url = new URL(viewURL, window.location.href);
  const key = Date.parse(modified);
  if (!Number.isNaN(key)) url.searchParams.set("key", String(key));
  return url.toString();
}
