// Pure helpers for the properties dialog: paths, kinds and permissions as
// they are shown, from the fields of a listing item.

/** A path as shown: without the trailing slash of a folder, "/" for the root. */
export function displayPath(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

/** The folder a path is in, or null for the root. */
export function parentPath(path: string): string | null {
  const shown = displayPath(path);
  if (shown === "/") return null;
  const slash = shown.lastIndexOf("/");
  return slash <= 0 ? "/" : shown.slice(0, slash);
}

/**
 * The folder that all `paths` are in. Null when they are in several
 * folders, or when one of them is the root.
 */
export function commonParent(paths: string[]): string | null {
  const parents = paths.map(parentPath);
  const first = parents[0] ?? null;
  return parents.every((parent) => parent === first) ? first : null;
}

export type Kind =
  | "folder"
  | "image"
  | "video"
  | "audio"
  | "pdf"
  | "text"
  | "file"
  | "brokenLink";

/** The kind of an item, by the type the server lists it with. */
export function kindOf(item: Pick<ResourceBase, "isDir" | "type">): Kind {
  if (item.isDir) return "folder";
  // invalid_link (a broken symlink) is missing from ResourceType.
  switch (item.type as string) {
    case "image":
    case "video":
    case "audio":
    case "pdf":
    case "text":
      return item.type as Kind;
    case "textImmutable":
      return "text";
    case "invalid_link":
      return "brokenLink";
    default:
      return "file";
  }
}

// The bits of Go's os.FileMode, which the server sends as `mode`.
const SETUID = 1 << 23;
const SETGID = 1 << 22;
const STICKY = 1 << 20;

/**
 * The permission bits of a Go os.FileMode as `ls -l` shows them, such as
 * "drwxr-xr-x" or "-rwsr-xr-x".
 */
export function modeString(mode: number, isDir: boolean): string {
  const letters = "rwxrwxrwx";
  const chars = [isDir ? "d" : "-"];
  for (let i = 0; i < 9; i++) {
    chars.push(mode & (1 << (8 - i)) ? letters[i] : "-");
  }
  const special = (index: number, flag: number, letter: string) => {
    if (mode & flag) {
      chars[index] = chars[index] === "x" ? letter : letter.toUpperCase();
    }
  };
  special(3, SETUID, "s");
  special(6, SETGID, "s");
  special(9, STICKY, "t");
  return chars.join("");
}
