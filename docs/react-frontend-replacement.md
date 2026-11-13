# React Frontend Replacement for File Browser

| | |
| --- | --- |
| Author | _unassigned_ |
| Date | 2026-11-08, revised 2026-11-09 |
| Status | Draft |
| Module | `github.com/filebrowser/filebrowser/v2` |
| Audience | Engineers working in this fork |

## Overview

File Browser ships as one Go binary. The UI is a Vue 3 app in `frontend/`, built with Vite and embedded at compile time (`frontend/assets.go`). This design adds a new React + Material UI app in a second Vite project, `frontend-react/`, and serves it **next to** the Vue UI from the same binary and the same port:

- `<BaseURL>/` keeps serving the Vue UI, unchanged.
- `<BaseURL>/v2/` serves the React UI.
- `<BaseURL>/api/` is shared. The React app is just another client of the same API.

Both dists are built by `task build` and the release job from the first commit, so every published binary and image has `/v2/`, and anyone can try it without rebuilding or restarting anything. The React app grows one feature at a time. Feature parity is not a goal of the early versions: whatever React lacks is still one URL away at `/`. When the maintainer decides React is good enough, a cutover commit moves React to `/` and Vue to `/v1/`. A later commit deletes Vue.

## Motivation

This is a personal fork, and the rewrite is a personal preference: the maintainer likes React + Material UI and wants to build the UI that way. The Vue UI is not broken. The rewrite is not justified by performance or maintainability, and it does not need to be. That has two consequences for the design:

- The Vue UI must keep working the whole time, because it is the real product until React catches up.
- Nothing forces a deadline or a parity bar. React can ship partial features and stay partial as long as Vue covers the rest.

## Background

These facts about the current tree drive the design.

**Serving.** `cmd/root.go` calls `fs.Sub(frontend.Assets(), "dist")` and passes the result into `fbhttp.NewHandler`. `http/http.go` mounts `/api`, `/static`, and `/health`. Every other path goes to `r.NotFoundHandler`, which templates `public/index.html` (`http/static.go` `handleWithStaticData`, delimiters `[{[ ]}]`) and injects `window.FileBrowser` (name, color, `BaseURL`, `StaticURL`, auth method, `NoAuth`, `LoginPage`, `LogoutPage`, theme, thumbnails, exec, TUS settings, reCAPTCHA site key, and so on).

**CSP gap.** The router middleware sets `Content-Security-Policy: default-src 'self'; style-src 'unsafe-inline'`. Gorilla mux applies middleware only to matched routes, so the SPA document (served by the not-found handler) has **no** CSP, while `/static/*` and `/api/*` do. The index depends on that gap: its inline boot script and its `blob:` manifest would be blocked by `default-src 'self'`.

**Static files.** `/static/*` serves `.js` only through the sibling `.js.gz`. A `.js` file without a `.gz` returns 404. Other files go through `http.FileServer`. `img/*` and `custom.css` can be overridden from `Branding.Files`.

**`BaseURL` does two jobs in the Vue app.** `frontend/src/utils/constants.ts` reads `window.FileBrowser.BaseURL`. The router uses it as the history base (`createWebHistory(baseURL)`), and every API, TUS, raw, public-share, and websocket URL is built from it (`api/utils.ts`, `api/files.ts`, `api/tus.ts`, `api/pub.ts`, `api/commands.ts`, `utils/auth.ts`). An app served under a prefix therefore needs a separate value for its router base.

**Build and release.** `Taskfile.yml` `build` runs `build:frontend` (Vue) then `build:backend`. `scripts/build-image.sh` runs `task build`, and the Dockerfiles copy the prebuilt binary. The GitHub `release` job runs `task build:frontend` and then GoReleaser, which compiles `main.go` itself for each platform and embeds whatever `dist` is on disk. `frontend/dist/*` is gitignored except `dist/.gitkeep`, which keeps `//go:embed dist/*` legal on a clean tree.

**Size of the Vue UI** (measured 2026-11-08): 58 SFCs and about 10k lines, 3.1k lines of TypeScript, 3k lines of CSS, and 33 locale catalogs with English as the Transifex source. `frontend/dist` is about 12 MB, mostly the `@vitejs/plugin-legacy` twins and brotli files that the handler never serves. There are no component or end-to-end tests. The unit tests cover pure upload and conflict helpers.

## Product decisions

These are settled:

1. **Replacement, not a refactor.** A new React app. No mixed Vue/React runtime and no mechanical port of `.vue` files.
2. **Side by side under different paths.** Vue at `/`, React at `/v2/`, one process, one port. No runtime flag and no second binary or image.
3. **No parity bar.** React ships features incrementally. Users can switch between the two UIs at any time, because they share the API, the session, and the user settings.
4. **No visual parity.** Material UI's components, theme, and defaults are the UI. The Vue CSS, class names, Roboto fonts, and the `custom.css` DOM contract are not carried over. The branding color maps to `palette.primary`.
5. **Match API semantics, not pixels.** When React implements a feature, the Vue code is the behavioral reference for permissions, path encoding, share rules, and the fields it writes back.

## Goals and non-goals

**Goals**

- One binary and one port serving both UIs. Vue stays at `/` until cutover.
- Every build (`task build`, Docker images, and release artifacts) includes the React UI from the first commit.
- `go test --race ./...` and `golangci-lint` stay green on a clean tree without building either frontend.
- React dev works like Vue dev today: `go run .` plus a Vite dev server that proxies `/api`.
- Show as many file types as a browser can render, well beyond what the Vue UI previews. This is the main functional expansion of the rewrite (item 8).
- Heavy libraries (Ace, pdf.js, epubjs, three.js, the office parsers) load lazily, one chunk per viewer.

**Non-goals**

- Pixel parity or `custom.css` support in the React UI.
- Changing the Go API, BoltDB, auth methods, share enforcement, or TUS.
- An end-to-end test framework.
- Translating every locale before the React app is useful.
- Making the auth cookie `HttpOnly` or moving the JWT into the query string.
- Loading fonts or Ace from a CDN.

## Proposed design

### Serving both UIs

```mermaid
flowchart LR
  req["GET request"] --> mux{"gorilla mux"}
  mux -->|"/api/*"| api["API handlers (CSP)"]
  mux -->|"/static/*"| vs["Vue static FS (CSP)"]
  mux -->|"/v2/static/*"| rs["React static FS (CSP)"]
  mux -->|"anything else"| nf{"NotFoundHandler<br/>path is /v2 or /v2/*?"}
  nf -->|no| vi["Vue public/index.html<br/>StaticURL = BaseURL/static"]
  nf -->|yes| ri["React public/index.html<br/>StaticURL = BaseURL/v2/static<br/>UIBaseURL = BaseURL/v2"]
```

**Go changes.**

- `frontend-react/assets.go` (package `frontendreact`) embeds `dist/*`. `frontend-react/dist/.gitkeep` is committed so a clean tree compiles. The embed must live inside `frontend-react/`, because `//go:embed` cannot reach outside the package directory. Do not add a `//go:build !dev` tag to it.
- `cmd/root.go` builds both `fs.FS` values and passes both to `fbhttp.NewHandler`.
- `getStaticHandlers` takes a UI prefix (`""` or `"/v2"`). The index handler injects `StaticURL = path.Join(BaseURL, prefix, "/static")` and a new field, `UIBaseURL = path.Join(BaseURL, prefix)`. The static handler strips `prefix + "/static/"`. Everything else (branding `img/` override, `.js.gz` rule, template data) is shared.
- `/v2/static` is a normal `PathPrefix` route, so it gets the router CSP, the same as `/static` today.
- The React **index** is dispatched inside the existing `NotFoundHandler` by checking for `/v2` or a `/v2/` prefix. Do not register `/v2` as a mux route: a matched route gets the router CSP, which would block the inline boot script and the manifest blob. Keep both index documents on the same not-found path so their CSP behavior is the same.
- If the React dist was not built (a local `go run .` on a clean tree), `/v2/` returns 404 from `fs.ReadFile`, like an unbuilt Vue UI does today. Release artifacts always have it.

`UIBaseURL` is the router base. `BaseURL` keeps meaning "where the server lives", so the React app builds API, raw, TUS, and websocket URLs from `BaseURL` exactly as the copied Vue client does. Vue ignores `UIBaseURL` until cutover.

**Shared state between the UIs.** Both apps run on the same origin. The `jwt` key in `localStorage` and the `auth` cookie (`Path=/`) are shared, so logging in to one UI logs in to both, and logging out of either logs out both. User settings (`sorting`, `viewMode`, `locale`, `singleClick`, and so on) are stored on the server, so React must write the same values Vue does. For example, `viewMode` stays `list`, `mosaic`, or `mosaic gallery`.

**Links handed to other people** use the canonical paths. Share links stay `<BaseURL>/share/<hash>` (the copied `createURL`), not `/v2/share/...`. Before cutover they open in Vue. After cutover they open in React. A link should not depend on which UI created it.

### Cutover and deletion

Cutover is the maintainer's call, not a checklist. When it happens:

1. **Cutover commit.** React moves to `/` and Vue moves to `/v1/`, using the same prefix mechanism. Vue needs one small edit: the router base reads `UIBaseURL` (falling back to `BaseURL`), and the manifest `start_url` in the template uses it too. `/v2` and `/v2/*` redirect (302) to the same path without the prefix, so bookmarks keep working. The title is `feat(frontend): serve the React UI at the root path` with **no `!`**, because `commit-and-tag-version` would otherwise bump `2.63.x` to `3.0.0`, and the API does not change. `www/docs/customization.md` says that `custom.css` applies only to the Vue UI at `/v1/`.
2. **Soak.** Features React still lacks stay reachable at `/v1/`. A full rollback is reverting the cutover commit.
3. **Deletion commit.** Delete `frontend/` and its CI jobs, the `/v1` routes, and the Vue embed. Move the locale catalogs to `frontend-react/src/i18n/` and update `transifex.yml` in the same commit. The `/v2` redirect stays, because it costs nothing.

### Application stack

| Concern | Choice | Note |
| --- | --- | --- |
| UI | React 19 | |
| Bundler | Vite 8 | Same major as the Vue app, including `experimental.renderBuiltUrl` |
| Routing | React Router 7, `createBrowserRouter` | `basename` is `window.FileBrowser.UIBaseURL`. Same paths as Vue (`/login`, `/files/*`, `/share/*`, `/settings/...`, `/403`, `/404`, `/500`, catch-all into `/files`), written as splat routes |
| Components | `@mui/material` 9.x with Emotion | v9 is the current stable line. Icons come from per-icon imports |
| State | Zustand | Small stores, added only when a feature needs one |
| i18n | i18next + react-i18next | Reads `frontend/src/i18n/*.json` directly |
| Dates | dayjs | Same plugins and locale files as the Vue app |

Constraints on that stack (the "why" is under Security):

- **Styling is Emotion runtime styles only.** Do not use Pigment CSS or an extracted global stylesheet. Do not use Google Fonts or self-hosted Roboto. The MUI system font stack is fine.
- **One translation source.** Import `frontend/src/i18n/en.json` directly and add new strings to that file. Do not copy catalogs into `frontend-react/`, or Transifex will fork. The catalogs use single-brace placeholders (`{count}`), so configure i18next with `interpolation: { prefix: "{", suffix: "}", escapeValue: false }`. Because the import is outside the package, Vite dev needs `server.fs.allow` to include the repo root. A green `vite build` does not prove that dev works.
- **Theme.** `createTheme` with `cssVariables` and light and dark `colorSchemes`. `window.FileBrowser.Theme` (`""`, `light`, or `dark`) maps to `system`, `light`, or `dark`. `Color` sets `palette.primary.main`.
- **API client.** Copy the Vue API modules and the pure utilities (`api/*`, `utils/url.ts`, `utils/encodings.ts`, `utils/constants.ts`, the conflict helpers in `utils/upload.ts`, `types/*.d.ts`) into `frontend-react/src`. Replace the Pinia calls with a small session binding (get the JWT, handle a 401, handle a renewed token). Rewrite the stores, `i18n/index.ts`, `utils/theme.ts`, and all `.vue` and CSS files. Do not create a shared package yet. Port Vue fixes to the copies during coexistence.
- **No `__vue__` drag-and-drop hack.** Drop targets get their destination `url` from the row's data.

### Behavior to preserve when a feature lands

This is a reference, not a gate. A feature does not have to exist in React. If it does, it follows these rules.

- **Session.** JSON and hook auth show the login form. noauth and proxy auth (`LoginPage() == false`) boot with an empty `POST /api/login`. The JWT is kept in `localStorage` `jwt`, sent as `X-Auth`, and mirrored to the `auth=<jwt>; Path=/; SameSite=Strict` cookie written from JavaScript. `X-Renew-Token` triggers `/api/renew`. A failed renew throws but does not log out. A 401 logs out. Idle logout and `LogoutPage` behave as in `utils/auth.ts`.
- **Paths.** Resource URLs are built with `removePrefix` and `encodePath`, as `files.fetch` and `pub.fetch` do. The client never joins paths against the user's scope and never resolves symlinks.
- **Permissions.** Controls are hidden without the matching `perm.*`. The derived TypeScript flags (`copy`, `move`, `upload`, `shell`) are never sent back on `PUT /api/users`. Only the eight `users.Permissions` fields are sent, and the admin toggle sets exactly those.
- **`202` from `/api/raw` and `/api/view`** means no download permission. Treat it as an error, not as an empty file or preview.
- **Uploads and conflicts.** Use TUS when available, otherwise the `POST /api/resources` fallback. A `409` is not retried. Conflict preflight matches `checkConflict`: directories merge on upload, and the key is the raw name or path, never the encoded URL. After copy and move, follow `Copy.vue` and `Move.vue` (they differ). An upload conflict resolved with both versions checked is sent without overwrite and refused, as in `Upload.vue`. `FileListing.vue` overwrites the whole batch instead.
- **Shares.** The public browser uses only `/api/public/share`, `/api/public/dl`, and `/api/public/view`, with the password sent `encodeURIComponent`'d in `X-SHARE-PASSWORD`.
- **Preview and edit.** Every type `Files.vue` `currentView` opens still opens, and item 8 adds more. epubjs uses `requestCredentials: true`. TIFF-family images decode with `utif`. CSV larger than 5 MiB is not parsed. HTML opens in an iframe from `/api/view` with the `Editor.vue` sandbox. Markdown goes through DOMPurify. Ace modules are bundled and registered with `setModuleUrl`, never loaded from a CDN or from a runtime `basePath` (the `.js.gz` rule would 404 those files anyway).
- **Shell.** The websocket is `/api/command` under `BaseURL` and authenticates with the cookie.
- **Locales.** Copy `detectLocale` as it is, including its gaps (`sv` versus `sv-se.json`, no `ca` or `fa` branch), so that a stored `locale` means the same thing in both UIs. RTL applies to `ar` and `he`.

### Build, dev, and CI

- **Task.** Rename the current `build:frontend` to `build:frontend:vue`, add `build:frontend:react` (`pnpm install --frozen-lockfile && pnpm run build` in `frontend-react/`), and make `build:frontend` run both. `task build`, `scripts/build-image.sh`, and the release job keep calling the same task names and pick up React automatically.
- **CI.** Add React lint and test jobs that mirror the Vue ones. The `build` and `release` jobs need `cache-dependency-path` to list both lockfiles. GoReleaser stays free of a Node `before` hook. The frontend build runs once before it, and the embed is the same for every platform.
- **Vite config.** Copy the Vue `renderBuiltUrl` hook and the dev proxy (`/api`, plus `/api/command` as a websocket). The production template is `frontend-react/public/index.html`. It copies the Vue boot script and head (`window.FileBrowser`, `__prependStaticUrl`, manifest, favicon, reCAPTCHA script tag) without the `custom.css` link. `start_url` uses `UIBaseURL`. Use gzip-only compression (`vite-plugin-compression2`, `algorithms: ['gzip']`, keep the originals). Do not use `@vitejs/plugin-legacy`.
- **Dev.** Run `go run .` and `pnpm --dir frontend-react dev`, then open the Vite URL. The dev `index.html` hardcodes `window.FileBrowser` with empty `BaseURL`, `UIBaseURL`, and `StaticURL`.

### Binary size

The first slice should add roughly 1 MB to the embed (React, React Router, tree-shaken MUI, Emotion, app code, gzip twins). A fairly complete React app with every viewer of item 8 should be about 8–10 MB (pdf.js with its worker, three.js, SheetJS, Ace, and epubjs are most of it), so the coexistence binary embeds roughly 20–22 MB of frontend against about 12 MB today. Every viewer is a lazy chunk, so the entry chunk does not grow with them, and each viewer commit records its chunk size. After Vue is deleted, the embed should be smaller than today, because the legacy twins and brotli files go away. These are estimates. Measured after the scaffold commit (2026-11-10): `frontend-react/dist` is 656 KB (one 420 KB entry chunk plus its 133 KB gzip twin, the icons, and the template), against 12 MB for `frontend/dist`. After the listing commit (2026-11-10): 1 MB (a 690 KB entry chunk plus its 220 KB gzip twin). After the upload commit (2026-11-10): 1.2 MB (a 754 KB entry chunk plus its 239 KB gzip twin, and tus-js-client in a 60 KB chunk loaded on the first upload). After the file actions commit (2026-11-11): 1.2 MB (a 777 KB entry chunk plus its 246 KB gzip twin). After the search commit (2026-11-11): 1.2 MB (a 785 KB entry chunk plus its 248 KB gzip twin). After the shares commit (2026-11-11): 1.3 MB (a 796 KB entry chunk plus its 252 KB gzip twin, and the public share browser in a 25 KB route chunk). After the viewer page commit (2026-11-11): 1.3 MB (an 804 KB entry chunk plus its 254 KB gzip twin, and a 25 KB share chunk; no viewer chunks yet). After the image viewer commit (2026-11-11): 1.4 MB. The startup code is the same 809 KB, now a 576 KB entry chunk and a 232 KB chunk of the MUI modules it shares with the image viewer (gzip twins of 180 KB and 78 KB); the image viewer is a 12 KB chunk and `utif` an 84 KB one. After the video viewer commit (2026-11-11): 1.5 MB. The startup code is the same 807 KB, a 594 KB entry chunk and a 213 KB shared MUI chunk (gzip twins of 186 KB and 71 KB); the video viewer is a 9 KB chunk. After the Video.js player commit (2026-11-11): 1.9 MB. The startup code is 809 KB (807 KB before); the video viewer is a 264 KB chunk with its 73 KB gzip twin and an 88 KB stylesheet. After the PDF viewer commit (2026-11-13): 6.4 MB. The startup code does not change; pdf.js is 4.4 MB of it, loaded only where the browser has no PDF viewer of its own: a 625 KB viewer chunk and a 1.2 MB worker with their gzip twins (186 KB and 366 KB), a 230 KB stylesheet, and the 1.8 MB folder of CMaps, decoders, fonts, and icons that pdf.js reads by name. After the text viewer commit (2026-11-13): 8.5 MB of files (9.2 MB on disk by `du`). The startup code does not change; Ace is 2.1 MB of it, loaded only once a text file has been read: a 501 KB editor chunk with its 135 KB gzip twin, 57 mode chunks (877 KB, 274 KB gzipped), 48 theme chunks (196 KB), the 14 KB search box, and the 5 KB viewer chunk. Route-level code splitting is due before the entry chunk grows much further, and the viewers of item 8 are lazy from the start.

### Testing

- **Go.** A table test for the routing: `/files/a` gets the Vue index, `/v2/files/a` gets the React index with `UIBaseURL` set, `/static/x.js` and `/v2/static/x.js` come from their own FS, and the React index response has no CSP header. Use `fstest.MapFS` and no listening server.
- **Unit.** Port the conflict and upload helper tests against the copied functions. Assert that `{count}` interpolation works.
- **Component.** One Vitest + Testing Library + jsdom test in the first usable slice: an unauthenticated user is redirected to login, login succeeds, a mocked listing renders, and the download control follows `perm.download`. Also one router test with basename `/filebrowser/v2`.

### Security

The threat model does not change. The browser is untrusted. Scope, rules, share rebasing, and symlink policy are enforced in Go (`files.NewFs`, `ScopedFs`, `data.Check`, `http/public.go`). Serving React at `/v2/` exposes no new server capability: it is another client of the same authenticated API.

- **Hiding a control is not enforcement.** A control the server rejects must show the error status and must not corrupt local state.
- **No client-built paths.** Do not invent new path joiners. Building a path the API did not return, especially by joining a share hash with a filesystem path, is how earlier share and symlink advisories happened.
- **Cookie semantics are load-bearing.** `window.open` downloads, the HTML view iframe, and the shell websocket authenticate with the JavaScript-readable `auth` cookie (the server reads the cookie only on GET). Inline file responses keep `script-src 'none'` (`http/raw.go`) for that reason. Do not make the cookie `HttpOnly` and do not put the token in a URL. The React download checks the raw response with a one-byte ranged `fetch` first, so a `202` or an error shows a message instead of a blank page, then clicks a `download` link that authenticates with the same cookie.
- **CSP and styling.** The index currently has no CSP. If someone later puts the router policy on it, `style-src 'unsafe-inline'` still allows Emotion's `<style>` tags but blocks `<link rel="stylesheet">`, third-party fonts, and the inline boot script. Emotion-only styling keeps React compatible with that future. Stylesheets and fonts that a lazy viewer library needs (KaTeX, the pdf.js text layer) are the accepted exception. They come from the chunk, never from a CDN. Do not change the CSP in this project.
- **File content never runs script in the app origin.** The JWT in `localStorage` and the `auth` cookie are readable from JavaScript there, so a viewer that turns file content into DOM (Markdown, notebooks, Word documents, spreadsheets, fonts' sample text) sanitizes it with DOMPurify, or renders it into an `<iframe sandbox>` without `allow-scripts` and `allow-same-origin`. The `/api/view` iframe keeps the `Editor.vue` sandbox, which allows same-origin and relies on the server's `script-src 'none'`. SVG is shown only through `<img>` or the `/api/view` iframe, never inlined. A `blob:` URL inherits the app origin, so content extracted in the browser (archive entries) is never opened as HTML or SVG outside such a sandbox. Libraries run with their scripting options off (epubjs `allowScriptedContent: false`). Workers are Vite-emitted assets, never loaded from a runtime path.
- **No external requests.** No CDN, fonts, or telemetry. "Report issue" style links stay behind `DisableExternal`.
- **Markdown** goes through DOMPurify before `dangerouslySetInnerHTML`. HTML files render only through the sandboxed `/api/view` iframe, never through `srcdoc`.

### Alternatives considered

- **Runtime flag, one UI per process** (`--frontend=vue|react`, the previous draft of this doc). Rejected. Trying React means restarting the server and switching every user at once, and release images would carry an unbuilt React UI until cutover. Path-based serving lets both UIs run at the same time.
- **Build-time switch** (embed either Vue or React). Rejected. Switching needs a rebuild, and it is impossible to use both.
- **Second binary or image.** Rejected. Two artifacts to build, publish, and patch.
- **In-place Vue rewrite, or Vue with a Material library.** Rejected. The point is to work in React + MUI.
- **Pigment CSS or styled-components.** Rejected. Pigment extracts stylesheets (see CSP), and styled-components is not MUI's default engine.
- **Redux Toolkit or plain context for app state.** Rejected. Too much machinery for a handful of stores, and context rerenders every consumer when selection or upload progress changes.

### Risks

| Risk | Mitigation |
| --- | --- |
| A behavior regression in a React feature (path encoding, permissions, TUS `409`, share URLs) | Copy the API client instead of rewriting it. Follow the behavior rules above. Vue stays available at `/` (later `/v1/`) |
| The React index accidentally gets the router CSP and the boot script breaks | Dispatch it from `NotFoundHandler`. The Go routing test asserts that there is no CSP header |
| Bugs fixed in the Vue API client are not ported to the copy | The copied surface is small. Port fixes in the same commit or the next one |
| React writes user settings Vue does not understand | Write the same `which` fields and values as Vue while both UIs exist |
| Translations fork | Import the catalogs from `frontend/src/i18n/`. Move them only in the deletion commit, together with `transifex.yml` |
| Binary grows during coexistence | Lazy heavy libraries, gzip only, no legacy build. Measure in the first slice |
| `custom.css` users find React unstyled | Documented at cutover. Vue at `/v1/` still honors it during the soak |

### Open questions

1. **Soak length** between cutover and deletion. Not fixed. The deletion commit waits for the maintainer.
2. **Prefix name.** `/v2` is assumed here. It is one constant in Go and one in the template data, so it is cheap to change before the first release that ships it.

## Plan

Each item is one Conventional Commit on the default branch, and item 8 is one commit per file type. Items 2–13 can each ship whenever they are ready, in any order the dependencies allow. Every commit leaves the Vue UI and `go test` working.

```mermaid
flowchart TD
  c1["1 Scaffold, serve at /v2"] --> c2["2 Session and login"] --> c3["3 Listing and download"]
  c3 --> c4["4 Upload"] --> c5["5 Copy, move, rename, delete"]
  c3 --> c6["6 Search"]
  c3 --> c7["7 Shares"]
  c3 --> c81["8.1 Viewer page"] --> c86["8.6 Text and code"] --> c9["9 Editor"]
  c81 --> c8x["8.2–8.5, 8.7–8.18 One viewer per file type"]
  c2 --> c10["10 Settings"]
  c3 --> c11["11 Shell"]
  c2 --> c12["12 Signup and reCAPTCHA"]
  c3 --> c13["13 Locales and RTL"]
  c3 -.->|"maintainer decides"| c14["14 Cutover: React at /, Vue at /v1"]
  c14 --> c15["15 Delete Vue"]
```

1. **`feat(frontend): serve a React UI scaffold at /v2`**
   `frontend-react/` Vite app (stack above), `assets.go`, `dist/.gitkeep`, and `public/index.html` with `UIBaseURL`. Go: the two-FS `NewHandler`, the prefix parameter on `getStaticHandlers`, `/v2/static`, `/v2` dispatch in `NotFoundHandler`, and the routing test. Taskfile `build:frontend` builds both UIs. CI adds the React lint and test jobs and the lockfile cache paths. The page shows `window.FileBrowser.Name` in an MUI shell. Record the dist size.
2. **`feat(frontend-react): add the session client and login`**
   Copied API client with the session binding. JSON login form, noauth/proxy boot, cookie and `localStorage`, renew, idle logout, `LogoutPage`. Routes and guards: a logged-in user on `/login` goes to `/files/`, auth-required routes redirect to `/login?redirect=`, admin routes redirect to `/403`. MUI theme from `Theme` and `Color`. English i18next with the interpolation test. Router test with the `/filebrowser/v2` basename.
3. **`feat(frontend-react): list directories and download files`**
   First usable version. Listing, breadcrumbs, navigation, single-file download (hidden without `perm.download`, `202` handled), error pages for 403/404/500, abort of an in-flight fetch on navigation. Component test.
4. **`feat(frontend-react): upload files with TUS and conflict handling`**
   Upload with TUS and the fallback, conflict dialog, drag-and-drop with the row `url`, ported helper tests.
5. **`feat(frontend-react): copy, move, rename, and delete`**
   File actions and their dialogs, multi-select, multi-file archive download, and the listing preferences that write user settings (sort, view mode, `singleClick`, date format).
   Done. Sort and view mode are written with `PUT /api/users/{id}` naming only the changed field. `singleClick` and the date format are honored here but edited on the profile page in item 10. Behavior kept from the Vue UI: the server's `asc` means Z to A for names but smallest or oldest first for sizes and dates; a copy into the same folder sends `rename=true` without a conflict check; a cut-paste into the same folder does nothing; `redirectAfterCopyMove` follows a copy or move to its destination; archives are plain links, with no probe request, because a request makes the server build the archive.
6. **`feat(frontend-react): stream search results`**
   NDJSON search with abort.
   Done. A search dialog opens from the listing toolbar or with Ctrl+Shift+F and searches below the current folder, with the type shortcuts of `Search.vue`. Results render in batches as they stream in and in pages of 50. Behavior kept from the Vue UI: Enter starts a search, any edit of the query aborts it and drops the results, and Escape or the back button first stops a running search (keeping the results so far) and only then closes. Differences: a folder result's URL ends in `/`, because the server sends `dir` and the Vue client reads `isDir`; a finished search with no results says so instead of "Press enter to search...".
7. **`feat(frontend-react): add shares and the public share browser`**
   Create, list, and delete shares, and the public `/share/*` route without the auth guard.
   Done. A Share action on the listing (one item selected, with the share and download permissions) and on a file page opens a dialog that lists the item's shares and creates them with a duration, a unit, and an optional password. `settings/shares` lists the user's shares, or everyone's with their owners for an admin. The public browser at `/share/<hash>/...` is a lazy route chunk outside the auth guard. It reads only `/api/public/share` and downloads from `/api/public/dl` and `/api/public/view`, and sends the password `encodeURIComponent`'d in `X-SHARE-PASSWORD`. It shows the info box with the QR code, a read-only listing with selection, single-file and archive downloads, and a preview of the one selected image, audio, or video. Behavior kept from the Vue UI: share links are the canonical `<BaseURL>/share/<hash>`, not `/v2`; permanent shares sort first; a blank or 0 duration makes a permanent share with an empty body; a protected share offers no copyable download link without its token; the password dialog cannot be dismissed and says when the password was wrong; HTML opens through the view handler. Differences: download paths are encoded, and the `files` parameter is encoded per path, where the Vue client puts raw paths in the URL; folders come first in the share listing; deleting on the settings page waits for the server before it reports success, and the confirmation names the path; the clipboard permission fallback rejects instead of never settling when the Permissions API is missing.
8. **Viewers, one commit per file type.**
   The Vue UI previews images, audio, video, PDF, EPUB, and CSV, and opens text in the editor. The React UI should show everything a browser can render. 8.1 comes first. The others depend only on it and can ship in any order, listed here roughly by value. Each viewer is a lazy chunk with a component test of the URLs it loads and of its fallback. All of them work with the existing endpoints (`/api/raw` with `inline=true` and `Range`, `/api/view`, `/api/preview`), because changing the Go API is a non-goal.
   - **8.1 `feat(frontend-react): open files in a viewer page`**
     Replaces `FileDetails`. A registry picks the viewer from the extension first and the server `type` second. The server type is coarse (`image`, `audio`, `video`, `pdf`, `text`, `textImmutable`, `blob`) and comes from the host's MIME table, so a `.ts` file can arrive as `video` (MPEG-TS) and text over 10 MB arrives as `blob`. A viewer receives the resource with its inline and download URLs and never builds paths, so the public share browser renders a shared file with the same viewers over `/api/public/dl` and `/api/public/view`. The page has Download, Share, Rename, Delete, and an Info dialog (size, dates, resolution, checksums via `?checksum=`). It also has previous and next through the folder's files in the listing order (arrow keys, swipe), as `Preview.vue` does, and Escape back to the folder. An unknown type, or a viewer that fails (decode error, unsupported codec), falls back to a card with the download. A `202` says the user has no download permission.
     Done. `src/viewers/` holds the registry (each viewer of item 8 adds its entry, and a file without one shows the fallback card), `findViewer`, and the `ViewerFile` a viewer receives: the resource with its inline, download, and view URLs, a `/api/preview` URL for images, and the subtitle URLs. `userFile` builds them from `/api/raw`, `/api/view`, `/api/preview`, and `/api/subtitle`, and `sharedFile` from `/api/public/dl` and `/api/public/view` with the share token. `fetchContent` is the one fetch a viewer uses for content: it turns a `202` into a 403 and keeps `Range`. Each viewer is made with `lazy()` once and renders inside an error boundary, so a chunk that does not load, a render error, or the viewer's own `onFail` all show the download card. Without the download permission nothing is loaded and the card says so. The file page puts Share, Rename, Delete, Download, and Info in the toolbar, with Close pinned. The Info dialog shows the name, size, resolution, and date, and computes each checksum only when asked. Behavior kept from the Vue UI: previous and next follow the listing order with the arrow keys, the side buttons, or a swipe, and replace the history entry, so Back leaves the viewer; arrow keys inside a player are left to it; Escape opens the folder with the file selected; rename opens the file at its new name. Differences: previous and next go through every file of the folder, not only the previewable ones; a delete opens the next file (or the previous, or the folder after the last); the folder listing is reused from the listing the file was opened from and fetched only when the file is opened directly; a shared file with a viewer shows it beside the share box, and a share has no previous and next yet.
   - **8.2 `feat(frontend-react): view images`**
     Whatever the browser decodes (JPEG, PNG, GIF, WebP, AVIF, BMP, ICO, SVG, and HEIC or JPEG XL where supported), with zoom (wheel, pinch, double click), pan, fit and 1:1, and rotation of the view. With `ResizePreview`, shows `/api/preview/big` first and the full size on demand, as `Preview.vue` does. TIFF, DNG, CR2, and NEF decode with `utif` inside the chunk. Grid-view thumbnails come from `/api/preview/thumb` per `EnableThumbs`. A slideshow advances with 8.1's next.

     Done. `src/viewers/image/` is one lazy chunk (12 KB, 5 KB gzipped) for every image extension and the `image` type. `view.ts` holds the zoom, pan, and rotation math as pure functions, in pixels of the full-size file: a reduced copy is scaled up by the resolution the server measured, so switching to the full size keeps the view and 100% is one file pixel per CSS pixel. The view zooms with the wheel around the pointer (a touchpad pinch included), a two-finger pinch, a double click or double tap, the toolbar, and `+`, `-`, and `0`; it pans by dragging, turns by quarters with the toolbar or `r` and `R`, and never zooms a small image above 100% to fit it. While the image is zoomed, its touches stay in the viewer, so a swipe moves to the next file only while the image fits. TIFF, DNG, CR2, and NEF are fetched through `fetchContent` and decoded by `utif` in its own 84 KB chunk (30 KB gzipped), loaded with the first such file, into a PNG `blob:` URL that holds only pixels; the largest color image is taken, so a raw file shows its full picture rather than its embedded preview. SVG is shown through `<img>` only. The listing's mosaic and gallery views show `/api/preview/thumb` thumbnails, loaded lazily, with the file icon until they load or when they fail. Behavior kept from the Vue UI: the reduced copy comes first with `ResizePreview`, the full-size choice holds for the next images, and the neighbors are preloaded in the same size. Differences: the full-size toggle shows only for the formats the preview handler resizes (JPEG, PNG, BMP, TIFF), and every other format is shown from `/api/raw` directly; a reduced copy that fails falls back to the full size before the download card; `1:1` switches to the full size; thumbnails need the download permission (the preview handler answers `202` without it) and show only in the grid views; the slideshow (5 s per image after it loads) moves through the folder's images only, skipping the files of other viewers, keeps playing across files through the history state, and stops after the last image.
   - **8.3 `feat(frontend-react): play video`**
     Native `<video>` instead of video.js, which drops a large chunk and its stylesheet: the browser's controls, playback rate, picture-in-picture, and fullscreen. Subtitles from the server's `subtitles` list are added as `<track>`, and the position is remembered per file. A codec the browser cannot play (`canPlayType`, the `error` event) falls back to the download card.

     Done. `src/viewers/video/` is one lazy chunk (9 KB, 4 KB gzipped) for `.mp4`, `.m4v`, `.webm`, `.ogv`, `.mov`, `.mkv`, `.3gp`, `.3g2`, and the `video` type; the extensions are listed because a host MIME table without Matroska sends `.mkv` as `blob`, and `.ts` is left to the type because it is more often TypeScript. The `<video>` keeps the browser's controls and is sized to the picture's aspect ratio inside the stage (`useSize`, moved to `src/viewers/useSize.ts` and shared with the image viewer), so the native controls sit on the picture at any width. Under it, a bar adds back and forward 10 s, a speed menu (0.5× to 3×), and picture-in-picture where the browser has it. Keys: `k` or space play and pause, `j` and `l` skip 10 s, `m` mutes, `f` toggles fullscreen, `<` and `>` step the speed; a key with a modifier, or one typed into a field or a dialog, is left alone. Each entry of the server's `subtitles` list becomes a `<track>` from `/api/subtitle` (which converts SRT and ASS to VTT), labelled with the subtitle file's name after the video's (`movie.en.srt` gives `en`) and given a language when that part looks like one; the first track is on. The position is kept in localStorage, keyed by the inline URL's path and dropped when the modification time changes, saved every 5 s of playback, on pause, seek, leaving the file, and `pagehide`, forgotten within 10 s of either end, and capped at the 100 latest files. A format that browsers rarely play (AVI, WMV, FLV, MPEG-PS, RealMedia, MPEG-TS) is checked with `canPlayType` before anything loads, and any media error other than an abort shows the download card; a file the browser plays without a picture (an unknown video codec with known audio) shows a notice above it. Touches on the video stay in the viewer, so dragging the timeline does not swipe to the next file. Behavior kept from the Vue UI: when a video was playing as the user moved to the next or previous file, the next video starts playing too. Differences: no video.js, so its chunk, its stylesheet, and its skin go away; the speed holds for the next videos; the position is remembered; a `.webm` arrives as `audio` from Go's MIME table, so it plays here but gets no subtitles (the server lists them only for `video`), and a shared video has none either, because the share API has no subtitle endpoint.

     Then (2026-11-11), `feat(frontend-react): play video in the Video.js v10 player`: the native controls and the bar under them gave way to the Video.js v10 player (`@videojs/react` 10.3.0, Apache-2.0, GA since 2026-10-01). The viewer renders `VideoPlayer` > `VideoSkin` (the default skin, `@videojs/react/video/skin.css`) > `Video`. `Video` renders a plain `<video>` and forwards its props, events, children, and ref, so the subtitle tracks, the `canPlay` gate, the remembered positions, the speed that holds for the next videos, the autoplay into the neighbors, the no-picture notice, the sizing to the picture, and the error fallback stay as they were. The skin brings its control bar, a settings menu with the speed (`defaultPlaybackRates` is the old 0.5× to 3× list), a captions menu, picture-in-picture, fullscreen, Cast and AirPlay buttons where the browser has them, tap and double-tap gestures, and status indicators. It takes the app's primary color and font through `--media-accent-color`, `--media-accent-text-color`, and `--media-font-family`. The chunk is 264 KB (74 KB gzipped) of script and 88 KB (10 KB gzipped) of CSS, against 9 KB before; the startup code does not change. Notes for later:
     - Keys. The skin's own shortcuts (space and `k`, `j` and `l`, the arrows, `m`, `f`, `c`, `i`, `0`–`9`, `<` and `>`) listen on the player, so they only answer once it has the focus. The viewer keeps a window listener with the same keys for the rest of the page and leaves the player's keys to the skin; the arrows stay the page's previous and next, and `FilePage` skips them inside `[data-player]`. The default skin has no visible back and forward 10 s buttons.
     - Text. Without an `I18nProvider` the player shows its English labels: it loads no locale pack and does not ask the browser's Translator API for one. Wire its provider to the app's language once the React UI has its own locales. The four bar strings 8.3 added to `en.json` are gone.
     - CSP. The skin sets inline styles, so a future CSP for the React index document needs `style-src 'unsafe-inline'`. The player makes no external requests (a help link in the chunk is never rendered).
     - Suspense. The viewer is a lazy chunk under a Suspense boundary, and once its fallback has shown, React holds the revealed tree back for a moment (the fallback throttle). The `<video>` already exists and loads then, and React drops the events it fires before the commit, so `loadedmetadata` was missed and the position, the ratio, and the saving were lost. The mount effect now catches up on a `readyState` of `HAVE_METADATA` or an `error` it finds. 8.3's native viewer had the same race, which its small chunk rarely lost.
     - Tests. jsdom's `textTracks`, `audioTracks`, and `videoTracks` are no EventTargets, which the player's store listens to, so the test stubs them; jsdom fires no `volumechange` or `ratechange` on a property set, so the tests fire them.
     - Customizing. A packaged skin only takes its CSS custom properties. To add, remove, or rearrange controls (visible 10 s skip buttons, say), copy the skin's source into the project from the Video.js shadcn registry (`https://shadcn.videojs.org/r/react/{name}.json`, item `@videojs/video`) with `pnpm dlx shadcn@latest registry add @videojs=…` and `pnpm dlx shadcn@latest add @videojs/video`; `npx shadcn@latest view @videojs/video` shows it first. Pick the plain CSS styling (`media-*` classes and a `skin.css`), since the React catalog defaults to Tailwind 4.3+, which this UI does not use; write `components.json` by hand rather than run `shadcn init`, which rewrites the global stylesheet's theme tokens; and pin the copy to the installed `@videojs/react` version, because the registry serves the current source. The copy is then ours: an update re-adds it with `--overwrite` and the local edits come back from the diff. The Compat (plain), Neutral (cleaner), and Scaffold (minimal, to restyle) skins are packaged alternatives with the same controls. The package's bundled docs (`node_modules/@videojs/react/docs/guides/skins.md`, `customize-skins.md`, `installation-shadcn.md`) cover this.
   - **8.4 `feat(frontend-react): play audio`**
     Native `<audio>` that continues with the next audio file of the folder, like the Vue autoplay. Media Session metadata and keys, and a cover from a `cover` or `folder` image found in the listing.

     Done, in the Video.js v10 audio player (`AudioPlayer` > `AudioSkin` > `Audio` from `@videojs/react/audio`) rather than a native `<audio>`, so that audio and video look and behave alike. `src/viewers/audio/` is one lazy chunk (20 KB, 6 KB gzipped, and 53 KB of CSS) for `.mp3`, `.m4a`, `.m4b`, `.aac`, `.flac`, `.wav`, `.ogg`, `.oga`, `.opus`, `.weba`, and the `audio` type. The extensions are listed because a host without a MIME table makes the server sniff the content, which sends an `.m4a` as `video` and an `.ogg` as `blob`. The Video.js core the two players share is now its own chunk (179 KB, 56 KB gzipped), loaded with the first of them, so the video chunk is 88 KB and the total for a video is what it was. What the two players share sits in `src/viewers/media/controls.ts`: the speeds, the skip, `canPlayExtension`, the page keys (`usePageKeys`: `k` and space, `j` and `l`, `m`, `<` and `>`, and `f` for video only), and `Autoplay`, the neighbors that start playing when the file before them was playing as it was left. The skin brings play, back and forward 10 s, the timeline, the time, a volume popover, and a settings menu with the speed. Above it are the folder's cover and the file's name. The cover is the first of `cover`, `folder`, `front`, and `album` (in any case) with a JPEG, PNG, WebP, AVIF, GIF, or BMP extension (`findCover` in `src/viewers/cover.ts`), from `/api/preview/big`. The file page finds it in the folder's listing and hands it to every viewer as `cover`. Without a cover, or when it fails to load, a note icon stands in. A file that plays to its end opens the next audio file of the folder, which starts playing. The last one stops. Media Session: the title is the name without its extension, the album is the folder's name, and the artwork is the cover. Play, pause, seek backward and forward, seek to, previous (the start of the file first, after 3 s, then the file before), and next (none without a next file) are wired up, and the position state follows the length, the position, and the speed. The metadata and the handlers are cleared when the viewer goes. `Siblings` has `openPrevious` for this. Formats browsers rarely play (WMA, RealAudio, APE, WavPack, MIDI, AMR, AIFF, AC-3, DTS) are checked with `canPlayType` before anything loads, and any media error other than an abort shows the download card. Behavior kept from the Vue UI: when a file was playing as the user moved to the next or previous one, that one starts playing too. Differences: the player is Video.js, not the browser's; a file that ends opens the next one, where the Vue UI stopped; the speed holds for the next audio files, apart from the video speed; the system's media controls show the file and move through the folder; a shared file has no cover, because a shared file comes without its folder. Not done: the position is not remembered (it is for video), and tags (ID3, Vorbis comments, embedded art) are not read, because the server does not send them and reading them would mean fetching parts of every file.
   - **8.5 `feat(frontend-react): view PDF documents`**
     The browser's own viewer in an iframe of the inline URL when `navigator.pdfViewerEnabled`. Otherwise, as on most phones, pdf.js in a lazy chunk with its bundled worker: page navigation, zoom, text selection, and find.

     Done. `src/viewers/pdf/` takes `.pdf` and the `pdf` type. `PdfViewer` (a 2 KB chunk) first fetches the first byte of the inline URL through `fetchContent`, so that a `202` shows the forbidden card and a missing or refused file the download card, instead of an error page in a frame or a parse error. Where `navigator.pdfViewerEnabled` is true it then shows the inline URL in an iframe, as `Preview.vue` does with an `<object>`. The frame is not sandboxed, because Chrome's PDF viewer does not run in a sandboxed frame; the inline response keeps its `script-src 'none'` CSP and `nosniff`, and the viewer is remounted for every file, so the frame adds no history entries. Elsewhere (Android, most phones) `PdfJsViewer` loads with pdf.js (`pdfjs-dist` 6.5.438, Apache-2.0) and its viewer components, a 625 KB chunk (186 KB gzipped) with the 230 KB `pdf_viewer.css`, the accepted stylesheet exception. The document is read with Range requests from the inline URL in pdf.js's worker, a Vite-emitted module worker of 1.2 MB (366 KB gzipped), started with the first document and kept. `PDFViewer` lays out the pages in a scrolling column and renders the visible ones, with the text layer for selection and copy and the link layer; links to other sites open in a new tab with `noopener noreferrer`, links inside the document move to their page. The toolbar has previous and next page, the page number to type into, zoom out and in, and a menu with automatic, fit page, fit width, and 50% to 400%. Find (the toolbar, Ctrl+F, Enter and Shift+Enter, F3, Ctrl+G) highlights every match and counts them. Keys: `+`, `-`, and `0` zoom, `n` and `j` go to the next page, `p` and `k` to the previous one. A two-finger pinch zooms around its midpoint (pdf.js's `TouchManager`), as Ctrl+wheel and a touchpad pinch do around the pointer; a swipe moves to the next file only while the pages fit the width, and two-finger touches stay in the viewer. A protected document asks for its password, says when it is wrong, and shows the download card when the dialog is cancelled. A document pdf.js cannot read shows the download card. Security: no XFA, no form fields (`AnnotationMode.ENABLE`), and no scripting manager, so the document's JavaScript never runs. pdf.js reads its CMaps, the Symbol and ZapfDingbats fonts, its image decoders, and the annotation icons from base URLs by fixed names, so `vite.config.ts` copies them unhashed from the package into `assets/pdfjs-<version>/` (1.8 MB: 1.2 MB of CMaps, 620 KB of decoders with their gzip twins, 48 KB of fonts, 10 KB of icons), where the dev server's `/node_modules/pdfjs-dist/` stands in. No WebAssembly (`useWasm: false`): the worker runs under the router CSP of the static files, `default-src 'self'`, which blocks WebAssembly compilation, so JPEG 2000 and JBIG2 images decode with the JavaScript builds of pdf.js's decoders, imported by the worker from that folder, and ICC colour management (the `qcms` WebAssembly module and its CMYK profile) is left out. Checked end to end in Chromium against the Go binary: the worker and the decoder load from their `.js.gz` twins, a JPEG 2000 page renders, find highlights, and an encrypted document opens with its password. Differences from the Vue UI: phones without a PDF viewer get one instead of the browser's download prompt; a refused or missing file shows the card instead of an empty frame. Not done: thumbnails and an outline sidebar, printing and saving from pdf.js (Download is in the toolbar), and the remembered page.
   - **8.6 `feat(frontend-react): view text and code`**
     Read-only Ace (bundled with `setModuleUrl`) for `text` and `textImmutable`: the mode from the extension, line numbers, a wrap toggle, and a theme that follows the MUI color scheme. A text file over 10 MB (a `blob` with a text extension, such as a log) shows its first and last 1 MiB from `Range` requests.

     Done. `src/viewers/text/` takes `text`, `textImmutable`, and, by extension, code and text that the server types otherwise: `.txt`, `.log`, `.csv`, `.tsv`, `.json`, `.jsonl`, `.ndjson`, `.geojson`, `.xml`, `.sql`, `.md`, `.yaml`, `.yml`, `.srt`, `.vtt`, `.diff`, `.patch`, `.ts`, `.mts`, `.cts`, `.m3u`, `.m3u8`, and `.pls`. A file over the server's 10 MiB limit arrives as `blob`; a `.ts` or `.mts` arrives as `video` (MPEG-TS) and a playlist as `audio` from Go's MIME table. The later viewers that take some of these extensions (CSV, Markdown, JSON) go above this entry in the registry. `TextViewer` (a 5 KB chunk, 2 KB gzipped) loads the content first and Ace after it, so a file that turns out to be binary never loads Ace. A user's file comes from the `content` of its resource with no request. A shared file, or a file of another type up to 10 MiB, is fetched whole from the inline URL. A larger file is read with two `Range` requests (`bytes=0-1048575` and `bytes=-1048576`), cut to whole lines, and shown as the head, a line `[… 12 MiB not shown …]`, and the tail, with a notice above it. The lines after the cut have no line numbers, because they are not known without reading the middle. A server that ignores the Range gives the head only, and the body is cancelled after 1 MiB. The start of everything is checked for binary content by the server's own test (a byte up to 8 in the first 8 KiB), and a whole fetch stops as soon as that test fails. This check matters even for `content`: the server tests only files without a `text/` MIME type, and Debian's table maps `.ts` to Qt Linguist, so an MPEG-TS video arrives as `text` with its bytes in `content`. A binary file shows the download card. `TextEditor` (501 KB, 135 KB gzipped) is Ace (`ace-builds` 1.45.2, BSD-3-Clause, pinned exactly), read-only, with no worker, no print margin, and the ResizeObserver on. Ace's modules are bundled through `ace.config.setModuleLoader` with dynamic imports rather than `setModuleUrl`, so Vite hashes them and gives them gzip twins like any other chunk, and nothing is loaded by URL. The mode comes from the file name through Ace's `ext-modelist`. 57 modes are bundled (877 KB, 274 KB gzipped, one chunk each; all 199 would add about 7 MB): the common languages, configuration, and markup formats, without PHP (500 KB alone), Vue, PL/pgSQL, Objective-C, and the rarer ones, which show as plain text. All 48 themes are bundled (196 KB) so that every user's `aceEditorTheme` works. The user's theme is used when it is set, or `chrome` and `twilight` follow the MUI color scheme. The search box (`ext-searchbox`, 14 KB) loads on Ctrl+F. The commands that would load unbundled extensions (settings menu, go to line, error navigation, the command palette, mode select) are removed. Wrapping is on by default, as in `Editor.vue`, and the toggle above the editor is remembered in localStorage (`filebrowser:textWrap`). The previous and next buttons of the file page now sit above the layers a viewer makes (Ace's gutter is at `z-index` 4). Checked end to end in Chromium against the Go binary: Go and TypeScript highlight, a 12 MiB log makes two Range requests and shows the marker, an MPEG-TS `.ts` shows the download card, search opens, the dark scheme switches the theme, the arrow keys move to the next file while the editor is not focused, and only the app's own chunks load. Differences from the Vue UI: Ace is bundled instead of loaded from jsDelivr, so the viewer works offline and under a strict CSP; the viewer is read-only until item 9; a text file over 10 MiB shows its ends instead of the download card; a binary file with a text MIME type shows the download card instead of garbage; and wrapping can be turned off.
   - **8.7 `feat(frontend-react): render Markdown`**
     `marked` with GFM and `marked-katex-extension`, through DOMPurify, with a source toggle. Relative images and links resolve against the file's own inline URL, as the browser does for the HTML view, and the server still checks every request. Links to sibling files open in the app.
   - **8.8 `feat(frontend-react): render HTML pages`**
     An iframe of `/api/view` with the `Editor.vue` sandbox (the server also sends `script-src 'none'`), with a source toggle.
   - **8.9 `feat(frontend-react): view CSV and TSV tables`**
     Parsed in a worker into a virtualized table with a sticky header, column sort, and a filter. The delimiter comes from the extension or is sniffed. The 5 MiB cut-off of `CsvViewer.vue` rises to a limit measured in the commit. Above it, the file opens in 8.6.
   - **8.10 `feat(frontend-react): read EPUB books`**
     epubjs with `requestCredentials: true` and scripted content off. Table of contents, font size, and the reading location remembered per book.
   - **8.11 `feat(frontend-react): browse JSON data`**
     JSON, JSON Lines, and GeoJSON as a collapsible tree with copyable key paths and a raw toggle. Above a size limit, the file opens in 8.6.
   - **8.12 `feat(frontend-react): render Jupyter notebooks`**
     `.ipynb` without a kernel: Markdown cells through 8.7, code cells highlighted with Ace's static highlighter, and outputs as text, PNG, JPEG, or SVG `<img>`, with HTML outputs sanitized.
   - **8.13 `feat(frontend-react): view Word documents`**
     `.docx` with `docx-preview`, rendered into a sandboxed iframe. The binary `.doc` format is not supported.
   - **8.14 `feat(frontend-react): view spreadsheets`**
     `.xlsx`, `.xls`, and `.ods` with SheetJS, with sheet tabs and computed values shown. Pin the vendor tarball, because the npm `xlsx` 0.18.5 has unfixed advisories.
   - **8.15 `feat(frontend-react): preview fonts`**
     `.ttf`, `.otf`, `.woff`, and `.woff2` loaded with `FontFace` from the inline URL, with editable sample text at several sizes and the common character ranges.
   - **8.16 `feat(frontend-react): list zip archives`**
     `.zip` (and `.jar`, `.apk`, `.epub` as a fallback) listed with zip.js over `Range` reads of `/api/raw`, without fetching the whole file. An entry opens in the viewer for its type from memory, within the sandbox rule above, or downloads. tar, 7z, and RAR are not listed, because they need the whole file.
   - **8.17 `feat(frontend-react): read comic books`**
     `.cbz` through 8.16's reader: pages in name order, fit width or height, and two-page and right-to-left modes. `.cbr` (RAR) is not supported.
   - **8.18 `feat(frontend-react): view 3D models`**
     glTF and GLB, STL, and OBJ with three.js and orbit controls. The external buffers and textures of a glTF file resolve against its inline URL.

   Not planned:
   - Maps for GPX, KML, or GeoJSON, which need tiles from external servers.
   - PowerPoint and OpenDocument presentations, the binary `.doc` format, and RAR, 7z, or tar contents.
   - Anything that needs conversion on the server, such as video transcoding or office-to-PDF.
9. **`feat(frontend-react): edit text files`**
   Makes the 8.6 viewer editable when the user has `perm.modify`, with save, Ctrl+S, and the save-or-discard prompt. Text opens in the editor as `Files.vue` does, and CSV opens in it with `?edit=true`. The Markdown and HTML previews beside the editor reuse 8.7 and 8.8.
10. **`feat(frontend-react): add profile, global, user, and command settings`**
11. **`feat(frontend-react): add the command shell`**
12. **`feat(frontend-react): support signup and reCAPTCHA`**
13. **`feat(frontend-react): load all locales and RTL`**
    `import.meta.glob` over `frontend/src/i18n/*.json`, the copied `detectLocale`, matching dayjs locales, and the RTL Emotion cache for `ar` and `he`.
14. **`feat(frontend): serve the React UI at the root path`**
    No `!`. React moves to `/`, Vue to `/v1/` (Vue router base and `start_url` read `UIBaseURL`), `/v2/*` redirects, the customization doc is updated.
15. **`chore(frontend): remove the Vue UI`**
    After the soak. Delete `frontend/`, the Vue CI jobs, and `/v1`. Move the catalogs and update `transifex.yml`, `Taskfile.yml`, and `AGENTS.md`. Rollback is `git revert`.

## References

- `cmd/root.go` (`fs.Sub`, `NewHandler`), `frontend/assets.go`.
- `http/http.go` (router, CSP middleware, `NotFoundHandler`), `http/static.go` (`handleWithStaticData`, `getStaticHandlers`, `.js.gz` rule, branding overrides), `http/raw.go` (`202` without download permission, inline CSP), `http/auth.go` (token extractor), `http/public.go` (share rebase).
- `frontend/src/utils/constants.ts`, `utils/auth.ts`, `api/*`, `router/index.ts`, `i18n/index.ts`, `views/Files.vue`, `views/files/*`, `components/prompts/Copy.vue`, `Move.vue`, `components/settings/Permissions.vue`, `views/settings/Profile.vue`.
- `frontend/public/index.html`, `frontend/vite.config.ts`, `Taskfile.yml`, `.github/workflows/ci.yaml`, `.goreleaser.yml`, `scripts/build-image.sh`, `transifex.yml`.
