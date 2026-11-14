# Backend Audit

| | |
| --- | --- |
| Date | 2026-11-11 |
| Commit audited | `795edb45` (`main`) |
| Status | Findings only, nothing fixed yet |
| Module | `github.com/filebrowser/filebrowser/v2` |
| Audience | Engineers working in this fork |

## Scope and method

The audit covers the Go backend: `http/`, `files/`, `fileutils/`, `auth/`, `users/`, `settings/`, `rules/`, `share/`, `runner/`, `search/`, `storage/`, `img/`, `diskcache/`, and `cmd/`. The two frontends were read only where they affect backend behaviour (how the `auth` cookie is set, how uploads are sent).

Every finding carries one of two labels:

- **Confirmed**: reproduced with a throwaway Go test against the real handlers. The tests were deleted afterwards and are not in the tree.
- **Read only**: found by reading the code and not run.

Line numbers refer to the audited commit.

## Summary

| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| 1 | Upload with `override=true` deletes directories and original files | High | Confirmed |
| 2 | Rules are bypassed by copying, renaming or deleting a parent directory | High | Confirmed |
| 3 | Expired tokens are accepted indefinitely under proxy auth with a custom logout page | High | Confirmed |
| 4 | Hook commands are injectable through filenames | High when exec is enabled | Confirmed |
| 5 | Hook auth wipes per-user rules on login | High for hook-auth deployments | Confirmed |
| 6 | Listing shares panics when two or more links have expired | Medium | Confirmed |
| 7 | An invalid regex rule panics on every file request | Medium | Confirmed |
| 8 | Top-level names starting with `recursive` are unreachable for GET | Medium | Confirmed |
| 9 | Empty files uploaded through the UI are deleted after three minutes | Medium | Partly confirmed |
| 10 | Command allowlist is bypassed when a shell is configured | High when exec is enabled | Read only |
| 11 | Tokens cannot be revoked | Medium | Read only |
| 12 | No rate limiting or lockout on login, signup or share passwords | Medium | Read only |
| 13 | Overwrites are not atomic | Medium | Read only |
| 14 | Shares go stale on rename and on delete by another user | Medium | Read only |
| 15 | TUS uploads cannot be vetoed by hooks and are not bounded by `Upload-Length` | Medium | Read only |

Lower-impact items are listed after the detailed findings.

Recommended order: fix 1, 2 and 3 first. They are reachable by ordinary users and cause data loss or an access-control bypass. Finding 9 is the most visible functional bug.

## Confirmed findings

### 1. Upload with `override=true` deletes directories and original files

**Where:** `http/resource.go:175`, in `resourcePostHandler`.

Any error from the upload step runs `d.user.Fs.RemoveAll(r.URL.Path)`. The cleanup assumes the path is a new, partly written file. That assumption is wrong in two cases.

- **Target is a directory.** `POST /api/resources/<existing-dir>?override=true` passes the existence and Modify checks, then `writeFile` fails because the path is a directory, and the cleanup removes the directory recursively. In the test, a user with Create and Modify but **no Delete** wiped a directory tree this way.
- **Overwrite fails.** When an overwrite fails part-way (a broken connection, a failing `before_upload` or `after_upload` hook), the cleanup deletes the file, so the original is lost rather than kept. In the test, a failing `after_upload` hook removed the existing file.

**Fix direction:** reject a POST whose target is an existing directory. Clean up only a file this request created. Better, write to a temporary file in the same directory and rename it over the target on success, which also fixes finding 13.

### 2. Rules are bypassed by acting on a parent directory

**Where:** `http/resource.go:349` (copy), `:375` (rename), `:114` (delete); `fileutils/copy.go`, `fileutils/dir.go`, `fileutils/file.go`.

`resourcePatchHandler` and `resourceDeleteHandler` call `d.Check` on the source and destination paths only. `fileutils.Copy` and `fileutils.MoveFile` take no rules checker, so nothing inspects what lies inside the directory.

Test setup: a per-user deny rule on `/dir/secret.txt`.

| Request | Result |
| --- | --- |
| Read `/dir/secret.txt` | 403, as intended |
| Archive download of `/dir/` | 200, the denied file is correctly left out |
| Copy `/dir/` to `/out-copy`, then read `/out-copy/secret.txt` | 200, contents returned |
| Rename `/dir/` to `/out-rename`, then read `/out-rename/secret.txt` | 200, contents returned |
| Delete `/dir/` | 204, the denied file is removed |

The same applies to global rules.

**Fix direction:** pass the checker into the recursive copy, and refuse a rename or delete of a directory that contains a denied path (or walk and skip, as the archive builder already does). Add a regression test next to `http/resource_test.go`.

### 3. Expired tokens are accepted indefinitely under proxy auth with a custom logout page

**Where:** `http/auth.go:69` (`renewableErr`), used in `withUser` at `:93`.

`renewableErr` returns true for `jwt.ErrTokenExpired` when the auth method is proxy and `LogoutPage` is not the default. It was meant to let `/api/renew` refresh an expired session, but the check sits in `withUser`, so it applies to every authenticated route. The proxy header is not re-checked on those routes.

In the test, a token that expired 24 hours earlier returned 200 on a file download with no proxy header sent. The same token returned 401 under JSON auth and under proxy auth with the default logout page. A token signed with the wrong key returned 401, so the attacker needs a token that was once valid.

The effect is that, in this configuration, a leaked or old token never expires, and removing someone at the identity provider does not end their access.

**Fix direction:** honour the expired-token exception only in `renewHandler`, and require a valid proxy header there.

### 4. Hook commands are injectable through filenames

**Where:** `runner/runner.go:89`.

`exec` runs `os.Expand` on each argument, replacing `$FILE`, `$DESTINATION`, `$USERNAME`, `$SCOPE` and `$TRIGGER` with their values as plain text. When a shell is configured, the whole command string is one argument, so the substitution happens before the shell parses it.

In the test, with the hook `echo uploaded $FILE`, a file named `x$(touch <marker>).txt` created the marker file in two setups:

- `Shell` set to `/bin/sh -c`.
- No `Shell` set, but the hook written as `sh -c "echo uploaded $FILE"`.

With no shell involved, the name was passed as a literal argument and nothing ran.

Any user who can name a file (upload, rename, create) can therefore run commands as the server process. `$USERNAME` is reachable through signup as well. The feature is off by default and the startup log already warns about it.

**Fix direction:** stop substituting into the command string. The values are already exported as environment variables (`runner/runner.go`, the `cmd.Env` lines), so hooks can use `"$FILE"` and let the shell expand it safely. Remove the `os.Expand` step, or limit it to the no-shell case.

### 5. Hook auth wipes per-user rules on login

**Where:** `auth/hook.go:184` (`SaveUser`), `:194` (`GetUser`).

For an existing user, when the hook returns any field besides `hook.action` or the password has changed, `GetUser` builds a fresh `users.User` and `SaveUser` stores it whole. The fresh struct does not copy `Rules` or `AceEditorTheme`, and it sets `LockPassword: true` unconditionally.

In the test, a user with one deny rule logged in through a hook that returned `user.perm.create=true`. Afterwards the user's rules were empty, the editor theme was blank, and `LockPassword` was true.

An admin's per-user deny rules are silently removed the next time that user logs in.

**Fix direction:** start from the stored user and overwrite only the fields the hook returned.

### 6. Listing shares panics when two or more links have expired

**Where:** `share/storage.go:44`, `:64`, `:106` (`All`, `FindByUserID`, `Gets`).

The pruning loop removes elements from the slice it is ranging over:

```go
for i, link := range links {
    if link.Expire != 0 && link.Expire <= time.Now().Unix() {
        ...
        links = append(links[:i], links[i+1:]...)
    }
}
```

`range` keeps the original length, so indexes run past the shortened slice.

| Input | Result |
| --- | --- |
| Two expired links | Panic: slice bounds out of range |
| Three expired links | Panic: slice bounds out of range |
| Expired, expired, live | Two links returned, one of them expired |

`net/http` recovers the panic, so the request fails rather than the server. The expired links are deleted from the database before the panic, so a retry usually succeeds. The second case shows expired links can also be returned as valid.

**Fix direction:** build a new slice of the links that are still live.

### 7. An invalid regex rule panics on every file request

**Where:** `rules/rules.go:56`.

`Regexp.MatchString` compiles lazily with `regexp.MustCompile`. Nothing validates a rule when it is saved (`http/settings.go`, `http/users.go`). A rule with `regex: true` and a nil `regexp` panics the same way.

In the test, a global rule with the pattern `(` made a file download panic. Every request that calls `Check` is affected, so one bad global rule stops file access for all users until it is removed with the CLI.

**Fix direction:** compile on save and return 400 on an error. Use `regexp.Compile` at match time and treat a failure as no match.

### 8. Top-level names starting with `recursive` are unreachable for GET

**Where:** `http/http.go:73`.

`/api/resources/recursive` is registered with `PathPrefix`, ahead of `/api/resources`. Any path that starts with those characters matches it.

In the test, `GET /api/resources/recursive-stuff/` and `GET /api/resources/recursive-stuff/a.txt` returned 404 (the handler looked up `-stuff/`), while a sibling directory listed normally. A directory named exactly `recursive` would return the recursive listing of the scope root instead of its own listing.

**Fix direction:** move the recursive listing off the resource path space, for example to `/api/recursive/...` or a query parameter on the normal listing.

### 9. Empty files uploaded through the UI are deleted after three minutes

**Where:** `http/tus_handlers.go:113`, `http/upload_cache_memory.go:41`.

`tusPostHandler` registers every upload in the cache. An upload is marked complete only in the PATCH handler. `tus-js-client` sends no PATCH for a zero-byte file (`upload.js`, the `_size === 0` branch), so the entry stays in the cache until the three-minute TTL expires, and the eviction callback then runs `os.Remove` on the file.

**What the test showed:** after a POST with `Upload-Length: 0`, the eviction fired and logged "deleting incomplete upload file".

**What it did not show:** the file disappearing from disk. The test harness resolves a scope-relative path, so the removal targeted a path that does not exist on the test machine. In production `RealPath` returns the on-disk path (`files/file.go:209`).

The same eviction also deletes a file that was created at that path by other means within the TTL after an abandoned upload.

**Fix direction:** in `tusPostHandler`, skip registration (or complete immediately and run the upload hook) when the length is zero.

## Findings from reading only

### 10. Command allowlist is bypassed when a shell is configured

**Where:** `http/commands.go:72-80`, `runner/parser.go`.

Only the first token of the command is checked against `user.Commands`. With `Shell` set, the full raw string is handed to the shell, so `ls; anything` runs whatever follows. The allowlist therefore only restricts users when no shell is configured.

Related points in the same handler:

- `cmd.Dir` (`http/commands.go:89`) is not checked against rules, and the command is not confined to the user's scope.
- Commands have no timeout and are not killed when the websocket closes.
- The output scanner (`:108`) stops on a line longer than 64 KB, which can leave the process blocked on a full pipe.

### 11. Tokens cannot be revoked

**Where:** `http/auth.go:85-102`.

A password change, a logout or a permission change does not invalidate tokens already issued. `LastUpdate` only sets the `X-Renew-Token` response header. A token can be renewed without limit. A token for a deleted user produces a 500 instead of a 401.

Permissions are reloaded from the database on each request, so a permission change does take effect. The gap is that a stolen token stays usable after the password is changed.

### 12. No rate limiting or lockout

`/api/login`, `/api/signup` and share password checks (`http/public.go`) accept unlimited attempts. reCAPTCHA is optional and covers login only.

### 13. Overwrites are not atomic

**Where:** `writeFile` in `http/resource.go`; `http/tus_handlers.go:85`.

Both paths truncate the target in place and then write. An interrupted overwrite leaves a truncated file, and for TUS the memory cache deletes it after the TTL.

### 14. Shares go stale

- Rename does not update or remove shares for the old path. A file created later at that path becomes public under the old link.
- Delete removes only the deleting user's shares (`http/resource.go:102`). Another user's share for the same path survives.
- `sharePostHandler` (`http/share.go:158`) does not call `d.Check`. Public access re-checks rules, so this is an existence oracle only.

### 15. TUS hooks and length

**Where:** `http/tus_handlers.go:232-234`.

The `upload` hook runs after the last chunk is written and its error is discarded, so a `before_upload` hook cannot reject a TUS upload the way it can reject a plain POST. The PATCH handler does not stop a client from writing past the declared `Upload-Length`, and concurrent PATCH requests to one path can interleave.

## Lower-impact items

All read only.

| Item | Where |
| --- | --- |
| `handle` calls `log.Fatalf` when settings cannot be read, so a transient DB error stops the server | `http/data.go:74` |
| `HideDotfiles` checks only the basename, so `/.git/config` is reachable by direct path. Users can also switch the setting off themselves, so it is a preference and not a control | `rules/rules.go:24`, `http/data.go:46` |
| `sensibleFields` holds `"lockPassword"` but is compared against a lowercased key, so it never matches | `http/users.go:187-198` |
| A request with no `data` object panics in user create and update | `http/users.go:150` |
| The recursive listing does not check rules on its root, has no size bound and builds the tree in memory | `http/resource.go:393` |
| `getFiles` follows in-scope directory symlinks with no loop detection | `http/raw.go:113` |
| `.srt` files are read whole into memory | `http/subtitle.go:56` |
| An admin can point `Branding.Files` at any host directory and read `img/*` and `custom.css` from it | `http/static.go:143-154` |
| Settings JSON is embedded in a single-quoted JS string, so branding values with `"` or `\` can break the UI | `http/static.go:99` |
| Index pages carry no CSP. The `auth` cookie is set from JavaScript, so it cannot be `HttpOnly` | `http/http.go`, `frontend/src/utils/auth.ts:13` |
| Unknown `/api/...` paths return the index HTML with 200 | `http/http.go` |
| `destination` is unescaped twice in the PATCH handler, so names that contain `%` are mangled | `http/resource.go` |
| A non-numeric `expires` returns 500 instead of 400 | `http/share.go` |
| `tusPostHandler` returns the wrong error variable when `MkdirAll` fails | `http/tus_handlers.go:59` |
| Proxy auth trusts the header from any client that can reach the port | `auth/proxy.go` |
| The Redis upload cache never cleans up incomplete files | `http/upload_cache_redis.go` |
| The disk cache lock map grows without bound | `diskcache/file_cache.go` |
| Rules are case-sensitive, so they can be bypassed on case-insensitive filesystems | `rules/rules.go` |
| Share hashes are 48 bits | `http/share.go` |
| Signup does not validate the username | `http/auth.go` |
| The default unix socket permission is 0666 | `cmd/root.go:92` |
| Quick setup writes the generated admin password to the log | `cmd/root.go:511` |
| The exec warning text is missing words | `cmd/root.go:379` |

## Checked and found sound

- Websocket origin check (gorilla's default same-origin check).
- Path traversal: the router cleans paths and the scoped filesystem confines access.
- Symlink escape guards on read, write, copy and archive.
- Signup forces non-admin and non-execute permissions.
- Proxy auth rejects an empty header.
- Public share access re-checks the owner's permissions and rules.
- Archive entry names are sanitised.
- The JWT signature is verified before expiry is considered.
- `fileutils.Copy` rejects a copy onto itself.

## Not covered

- The Vue and React frontends, beyond the points noted in the scope.
- Third-party dependencies and their known advisories.
- Behaviour on Windows and on case-insensitive filesystems (noted from reading only).
- The Redis upload cache against a live Redis.
- Load, concurrency and fuzz testing.
