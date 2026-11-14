import createDOMPurify, { type DOMPurify } from "dompurify";
import { Marked } from "marked";
import { gfmHeadingId } from "marked-gfm-heading-id";
import type { ViewerFile } from "@/viewers/types";

/**
 * Turns Markdown into HTML, with GitHub Flavored Markdown, GitHub's heading
 * ids, and KaTeX math as MathML (as Editor.vue renders it), which needs no
 * stylesheet or fonts. KaTeX is a chunk of its own, loaded only for a
 * document with a `$` in it.
 *
 * The result is not safe to show; it goes through `sanitize` first.
 */
export async function parseMarkdown(source: string): Promise<string> {
  const marked = new Marked({ gfm: true }, gfmHeadingId());
  if (source.includes("$")) {
    const { default: markedKatex } = await import("marked-katex-extension");
    marked.use(markedKatex({ output: "mathml", throwOnError: false }));
  }
  return marked.parse(source, { async: false });
}

/** What the links and images of a document resolve against. */
export interface LinkBase {
  /**
   * The file's inline URL. Relative sources resolve against it, as the
   * browser does for the HTML view, and take its query (`inline`, a share's
   * `token`), so an image next to the file loads through the same handler.
   */
  inlineURL: string;
  /** The file's page in the app; without it relative links go nowhere. */
  page?: ViewerFile["page"];
  /** The href of an app route, with the router's basename. */
  href: (route: string) => string;
  /** Whether images from other sites load. */
  external: boolean;
}

export interface Sanitized {
  html: string;
  /** How many sources from other sites were left out. */
  blocked: number;
}

/** The prefix DOMPurify gives every `id` and `name`, as GitHub does. */
export const ID_PREFIX = "user-content-";

/** An app route a link opens, set on the link by the sanitizer. */
export const ROUTE_ATTRIBUTE = "data-route";

/** A source left out because it is on another site. */
const BLOCKED_ATTRIBUTE = "data-blocked";

const SCHEME = /^[a-z][a-z\d+.-]*:/i;

/** A reference without a scheme, a host, or a leading slash. */
const isRelative = (ref: string) =>
  !SCHEME.test(ref) && !ref.startsWith("/") && !ref.startsWith("\\");

/** Any origin, for resolving routes, which are paths only. */
const ROUTE_ORIGIN = "http://route.invalid";

let purifier: DOMPurify | null = null;
/** The base of the sanitize call running now; hooks run synchronously. */
let current: { base: LinkBase; blocked: number } | null = null;

function getPurifier(): DOMPurify {
  if (purifier !== null) return purifier;
  purifier = createDOMPurify(window);
  purifier.addHook("afterSanitizeAttributes", (node) => {
    if (current !== null && node instanceof Element) rewrite(node, current);
  });
  return purifier;
}

/**
 * Makes the parsed HTML safe to put into the app's DOM: no script, no
 * styles (a `<style>` would restyle the whole app), no forms, no inline SVG,
 * no frames, and every `id` and `name` prefixed so that none shadows a
 * property of `document`. MathML stays for KaTeX.
 *
 * Then, as the browser does with a page from /api/view: relative sources
 * resolve against the inline URL, and relative links against the file's page
 * in the app, where they open with the router as long as they stay inside the
 * scope (`/files/`) or the share. Links to other sites open in a new tab.
 * Sources from other sites are left out unless `base.external`, so that
 * opening a file does not tell another server about it. Every request the
 * document makes is still checked by the server.
 */
export function sanitize(html: string, base: LinkBase): Sanitized {
  const purify = getPurifier();
  current = { base, blocked: 0 };
  try {
    const clean = purify.sanitize(html, {
      USE_PROFILES: { html: true, mathMl: true },
      // KaTeX wraps its MathML in <semantics> with the TeX source in an
      // <annotation>, which the browser does not show. Without them the
      // TeX would show as text after every formula.
      ADD_TAGS: ["semantics", "annotation"],
      FORBID_TAGS: [
        "style",
        "form",
        "button",
        "select",
        "option",
        "optgroup",
        "textarea",
        "dialog",
      ],
      // `background` loads an image like `src`; `srcset` is not resolved.
      FORBID_ATTR: ["style", "srcset", "background"],
      ALLOW_DATA_ATTR: false,
      SANITIZE_NAMED_PROPS: true,
    });
    return { html: clean, blocked: current.blocked };
  } finally {
    current = null;
  }
}

function rewrite(node: Element, state: { base: LinkBase; blocked: number }) {
  const { base } = state;
  const tag = node.localName;

  if (tag === "input") {
    // GFM task lists; nothing else of a form is kept.
    if (node.getAttribute("type")?.toLowerCase() === "checkbox") {
      node.setAttribute("disabled", "");
      node.removeAttribute("name");
    } else {
      node.remove();
    }
    return;
  }

  for (const name of ["src", "poster"]) {
    const ref = node.getAttribute(name);
    if (ref === null) continue;
    const url = resolveSource(ref.trim(), base.inlineURL);
    if (url === null) {
      node.removeAttribute(name);
    } else if (url.external && !base.external) {
      node.removeAttribute(name);
      node.setAttribute(BLOCKED_ATTRIBUTE, "");
      state.blocked++;
    } else {
      node.setAttribute(name, url.href);
    }
  }
  if (tag === "img") {
    node.setAttribute("loading", "lazy");
    node.setAttribute("referrerpolicy", "no-referrer");
  }

  const href = node.getAttribute("href");
  if (href === null) return;
  if (tag !== "a") {
    node.removeAttribute("href");
    return;
  }
  const link = resolveLink(href.trim(), base);
  if (link === null) {
    node.removeAttribute("href");
  } else if (link.kind === "fragment") {
    node.setAttribute("href", `#${link.fragment}`);
  } else if (link.kind === "route") {
    node.setAttribute("href", base.href(link.route));
    node.setAttribute(ROUTE_ATTRIBUTE, link.route);
  } else {
    node.setAttribute("href", link.href);
    if (link.web) {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
  }
}

function resolveSource(
  ref: string,
  inlineURL: string
): { href: string; external: boolean } | null {
  let base: URL;
  let url: URL;
  try {
    base = new URL(inlineURL, window.location.href);
    url = new URL(ref, base);
  } catch {
    return null;
  }
  // DOMPurify lets data: through for images only, and they load nothing.
  if (url.protocol === "data:") return { href: url.href, external: false };
  if (url.origin !== base.origin) return { href: url.href, external: true };
  if (isRelative(ref)) {
    for (const [key, value] of base.searchParams) {
      if (!url.searchParams.has(key)) url.searchParams.set(key, value);
    }
  }
  return { href: url.href, external: false };
}

type Link =
  | { kind: "fragment"; fragment: string }
  | { kind: "route"; route: string }
  | { kind: "url"; href: string; web: boolean };

function resolveLink(ref: string, base: LinkBase): Link | null {
  if (ref.startsWith("#")) return { kind: "fragment", fragment: ref.slice(1) };

  if (SCHEME.test(ref) || ref.startsWith("//")) {
    let url: URL;
    try {
      url = new URL(ref, window.location.href);
    } catch {
      return null;
    }
    const web = url.protocol === "http:" || url.protocol === "https:";
    return { kind: "url", href: url.href, web };
  }

  const { page } = base;
  if (page === undefined) return null;
  let url: URL;
  let self: URL;
  try {
    self = new URL(page.url, ROUTE_ORIGIN);
    url = new URL(ref, self);
  } catch {
    return null;
  }
  if (url.origin !== self.origin) return null;
  let path = url.pathname;
  // `..` up to the root itself, which the URL leaves without its slash.
  if (`${path}/` === page.root) path = page.root;
  if (!path.startsWith(page.root)) return null;
  if (path === self.pathname && url.hash !== "") {
    return { kind: "fragment", fragment: url.hash.slice(1) };
  }
  return { kind: "route", route: path + url.hash };
}

/**
 * The element a fragment points to in a sanitized document: the heading or
 * named anchor whose `id` or `name` is the fragment with ID_PREFIX.
 */
export function findFragment(
  container: Element,
  fragment: string
): Element | null {
  if (fragment === "") return null;
  let decoded = fragment;
  try {
    decoded = decodeURIComponent(fragment);
  } catch {
    // Not percent-encoded after all.
  }
  const wanted = [decoded, decoded.toLowerCase()].map((id) => ID_PREFIX + id);
  for (const id of wanted) {
    for (const element of container.querySelectorAll("[id], a[name]")) {
      if (element.id === id || element.getAttribute("name") === id) {
        return element;
      }
    }
  }
  return null;
}
