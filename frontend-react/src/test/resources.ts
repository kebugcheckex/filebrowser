type FetchHandler = (url: string, init: RequestInit) => Response;

export interface ItemSpec {
  name: string;
  isDir?: boolean;
  size?: number;
  type?: string;
  modified?: string;
  isSymlink?: boolean;
}

/**
 * The JSON body of GET /api/resources<path> for a directory, shaped like
 * files.FileInfo: `path` is the decoded path inside the user's scope, with a
 * trailing slash for anything but the root, and `name` is "" for the root.
 */
export function dirListing(path: string, items: ItemSpec[] = []) {
  const name = path.split("/").filter(Boolean).pop() ?? "";
  const dirPath = path.endsWith("/") ? path : path + "/";
  return {
    path,
    name,
    size: 4096,
    extension: "",
    modified: "2026-01-02T03:04:05Z",
    mode: 2147484141,
    isDir: true,
    isSymlink: false,
    type: "",
    numDirs: items.filter((item) => item.isDir).length,
    numFiles: items.filter((item) => !item.isDir).length,
    sorting: { by: "name", asc: false },
    items: items.map((item) => ({
      path: dirPath + item.name,
      name: item.name,
      size: item.size ?? (item.isDir ? 4096 : 0),
      extension: item.isDir ? "" : (/\.[^.]*$/.exec(item.name)?.[0] ?? ""),
      modified: item.modified ?? "2026-01-02T03:04:05Z",
      mode: item.isDir ? 2147484141 : 420,
      isDir: item.isDir ?? false,
      isSymlink: item.isSymlink ?? false,
      type: item.type ?? (item.isDir ? "" : "blob"),
    })),
  };
}

/**
 * Answers GET <apiBase>/api/resources/<path> with an empty directory named
 * after the path, and passes every other request to `next`.
 */
export function withEmptyListings(
  next: FetchHandler,
  apiBase = ""
): FetchHandler {
  const prefix = `${apiBase}/api/resources`;
  return (url, init) => {
    if (url.startsWith(prefix) && (init.method ?? "GET") === "GET") {
      const path = decodeURIComponent(url.slice(prefix.length)) || "/";
      return Response.json(dirListing(path));
    }
    return next(url, init);
  };
}
