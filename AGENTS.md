# AGENTS.md

This file provides guidance to coding agents working with code in this repository.

File Browser is a single-binary web file manager: a Go backend (module `github.com/filebrowser/filebrowser/v2`) with a Vue 3 + TypeScript frontend in `frontend/` that is embedded into the binary.

A React + Material UI replacement is being built in `frontend-react/` and served from the same binary at `<BaseURL>/v2/` while the Vue UI stays at `/`. See `docs/react-frontend-replacement.md` for the plan.

## Fork status and development workflow

The original `filebrowser/filebrowser` upstream repository has been archived. This repository is the maintainer's personal fork, developed rapidly with AI coding agents. Implement requested features as well as bug and security fixes according to the maintainer's goals.

- Work and commit directly on the existing default branch (`main` or `master`). Do not create feature branches or require a pull request unless the maintainer explicitly requests that workflow.
- Treat issues and pull requests as optional inputs. They may be reviewed, but do not promise review, responses, or merging.
- Recommend that external contributors maintain their own forks so their development does not depend on acceptance here.
- Follow this fork's workflow when inherited upstream contribution guidance differs.

## Commands

Tooling: Go 1.26, Node >= 24, pnpm >= 10, [Task](https://taskfile.dev).

```bash
task build                 # frontend (pnpm install + build) then backend binary ./filebrowser
task build:frontend        # frontend only -> frontend/dist
task build:backend         # go build with version ldflags

# Backend
go run .                   # serve on 127.0.0.1:8080, DB and root default to the cwd
go test --race ./...       # what CI runs
go test ./http -run TestPublicShareHandlerRules -v   # single package / test
golangci-lint run          # config in .golangci.yml (gocritic, govet, revive)

# Frontend (run inside frontend/)
pnpm install
pnpm run dev               # Vite dev server; proxies /api (incl. websocket /api/command) to 127.0.0.1:8080
pnpm run build             # runs vue-tsc typecheck, then vite build
pnpm run lint              # eslint src/  (lint:fix to autofix)
pnpm run test              # vitest run
pnpm exec vitest run src/utils/__tests__/upload.test.ts   # single test file

# React frontend (run inside frontend-react/; same script names)
pnpm run dev               # Vite dev server with the same /api proxy; open its URL at /
pnpm run build             # tsc -b typecheck, then vite build -> frontend-react/dist
```

`task build:frontend` builds both UIs (`build:frontend:vue` and `build:frontend:react`).

For frontend development, run the Go backend and `pnpm run dev` together and use the Vite server's URL. `frontend/dist` is embedded via `//go:embed` (`frontend/assets.go`), so a Go build without building the frontend first produces a binary with an empty UI.

`go generate` (via `go-enum`) produces `http/preview_enum.go` and `img/service_enum.go`; regenerate them when you change the enums in `http/preview.go` or `img/service.go`.

Use Conventional Commits for commit messages (`fix(scope): ...`, `chore: ...`); the release tooling (`commit-and-tag-version`) builds the CHANGELOG from them. If a pull request is requested, its title must also follow Conventional Commits, as enforced by CI.

## Architecture

### Backend request flow
- `main.go` → `cmd/` (cobra + viper). `cmd/root.go` holds the server flags and startup. The other `cmd/*.go` files are CLI subcommands (`config`, `users`, `rules`, `cmds`) that edit the BoltDB directly. Every flag can also be set through an env var or the config file. `go run . docs` regenerates `www/docs/cli`.
- `storage/storage.go` groups the stores (`users`, `share`, `auth`, `settings`). The only backend is BoltDB via storm (`storage/bolt/`). Settings live in the DB rather than a config file: `settings.Settings` holds runtime settings you can edit in the UI, and `settings.Server` holds server/listen settings.
- `http/http.go` builds the gorilla/mux router. Handlers use the `handleFunc(w, r, *data) (int, error)` signature and are wrapped by `handle` (`http/data.go`), which loads settings from the store on every request and turns a non-zero returned status into the error response. Handlers that return `0` have written the response themselves. Authenticated routes are wrapped with `withUser`/`withAdmin` (`http/auth.go`). The JWT comes from the `X-Auth` header or, for GETs, the `auth` cookie.
- `http/static.go` serves the SPAs. `getStaticHandlers` is called once per UI with a prefix (`""` for Vue, `ReactUIPrefix` = `/v2` for React). Both index documents are dispatched from the router's `NotFoundHandler` so they do not get the router CSP; do not register `/v2` as a mux route. The index template receives `UIBaseURL` (the router base) next to `BaseURL` (where the API lives). `index.html` is a Go `html/template` that uses the `[{[ ]}]` delimiters and receives branding and settings values. The Vite build config (`renderBuiltUrl`) emits those placeholders so the app works under any `baseURL`.

### Filesystem access and security model
- Each user has a scope, which is an `afero` filesystem rooted at their directory. `files.NewFs` returns a `ScopedFs` (`files/scoped.go`) that refuses to follow symlinks leading outside the scope, unless `--followExternalSymlinks` is set. Go through the user's `Fs` for all file access and never through `os` directly.
- `data.Check` (`http/data.go`) implements `rules.Checker`, combining the global rules and the per-user allow/deny rules (`rules/`) plus the hide-dotfiles setting. Public shares rebase the fs onto the share root and set `checkerPrefix` so rules still match against real paths. Anything that lists, reads, or writes paths (listing, search, archive download, TUS upload, copy/move) has to respect `Check` and the user `Perm` flags (`users/permissions.go`).
- Many recent commits fix security advisories (GHSA) about share and symlink escapes. Treat changes to `files/`, `http/share.go`, `http/public.go`, `http/raw.go`, and `http/tus_handlers.go` as security-sensitive, and add a regression test next to the existing `*_symlink_test.go` / `*_test.go` files.

### Other subsystems
- `auth/`: pluggable `Auther` implementations (`json`, `proxy`, `hook`, `none`). To add a provider, implement it in `auth/`, then wire it into `cmd/config.go` (flags and parsing) and `storage/bolt/auth.go` (`authBackend.Get`).
- `runner/`: the command runner and event hooks (`before_*`/`after_*` commands around upload, save, rename, and so on, run via `Runner.RunHook`), plus the websocket shell at `/api/command`. It is disabled by default (`--disableExec=true`).
- Uploads use the TUS protocol (`http/tus_handlers.go`). The upload cache is in memory or in Redis (`upload_cache_*.go`).
- `img/` + `diskcache/`: thumbnail and preview resizing with an on-disk cache.

### Frontend (`frontend/src`)
- Vue 3 Composition API with Pinia stores (`stores/`), vue-router (`router/`), and vue-i18n.
- `api/` wraps the backend REST endpoints; `utils/upload.ts` + `api/tus.ts` handle uploads.
- `views/files/` contains the listing, editor (Ace), and preview (video.js, epub, etc.) views; modal dialogs live in `components/prompts/`.
- Translations are synced from Transifex. Edit only `i18n/en.json`, because the other locale files are overwritten by automated `chore: update translations` commits.
