const base64url = (value: unknown) =>
  btoa(JSON.stringify(value))
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

export const testPermissions = {
  admin: false,
  copy: true,
  create: true,
  delete: true,
  download: true,
  execute: true,
  modify: true,
  move: true,
  rename: true,
  share: true,
  shell: false,
  upload: true,
};

/**
 * Builds an unsigned token shaped like the ones http/auth.go issues. The
 * client only decodes tokens; the signature is checked by the server.
 */
export function makeToken(
  user: Partial<Omit<IUser, "perm">> & { perm?: Partial<Permissions> } = {},
  expiresInSeconds = 7200
): string {
  const { perm, ...rest } = user;
  return [
    base64url({ alg: "HS256", typ: "JWT" }),
    base64url({
      user: {
        id: 1,
        username: "alice",
        locale: "en",
        viewMode: "list",
        singleClick: false,
        commands: [],
        lockPassword: false,
        hideDotfiles: false,
        dateFormat: false,
        aceEditorTheme: "",
        ...rest,
        perm: { ...testPermissions, ...perm },
      },
      iss: "File Browser",
      exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
    }),
    "signature",
  ].join(".");
}
