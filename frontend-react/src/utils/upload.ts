// checkConflict and scanFiles are copied from frontend/src/utils/upload.ts.
// handleFiles there queues the uploads in the Pinia store. Here buildUploads
// only builds the requests, and applyResolution is the confirm callback that
// Upload.vue and FileListing.vue each repeat. Keep the copies in step.
import { files as api } from "@/api";
import { removePrefix } from "@/api/utils";
import { encodePath, encodeRFC5987ValueChars } from "@/utils/url";

/**
 * The path used to detect conflicts against the server's recursive listing.
 *
 * It MUST be the raw, un-encoded path relative to the destination:
 *  - `fullPath` is set for folder uploads and drag & drop (e.g. "sub/file.txt").
 *  - `name` is the leaf for every other case (copy/move/paste/single upload),
 *    which is always a flat top-level entry.
 *
 * We never key on `item.to`: it is URL-encoded (`dest + encodeURIComponent(name)`)
 * and would miss conflicts for any name with encodable characters (spaces, "#",
 * non-ASCII, ...), surfacing a raw 409 error instead of the conflict modal.
 * @param item
 */
function conflictKey(item: UploadEntry): string {
  return (item.fullPath || item.name).replace(/^\/+/, "");
}

type ServerConflictEntry = {
  path: string;
  name: string;
  size: number;
  modified: string;
};

async function fetchConflictEntries(
  basePath: string,
  includeDirectories: boolean
): Promise<ServerConflictEntry[]> {
  if (!includeDirectories) {
    return await api.fetchAll(basePath);
  }

  const destination = await api.fetch(basePath);
  return destination.items ?? [];
}

function conflictPath(entry: ServerConflictEntry): string {
  return entry.path.replace(/\\/g, "/");
}

function buildConflictMap(
  serverEntries: ServerConflictEntry[],
  basePath: string,
  includeDirectories: boolean
): Map<string, ServerConflictEntry> {
  const serverMap = new Map<string, ServerConflictEntry>();
  const normBase = removePrefix(basePath).replace(/\/+$/, "");
  for (const entry of serverEntries) {
    // A Windows server may return OS-native backslash separators; normalize to
    // forward slashes so the prefix strip and key lookup line up.
    const path = conflictPath(entry);
    const key = includeDirectories
      ? entry.name
      : path.startsWith(normBase)
        ? path.slice(normBase.length)
        : path;
    serverMap.set(key.replace(/^\/+/, ""), entry);
  }

  return serverMap;
}

/**
 * Return the entries from `files` that already exist under `basePath` on the
 * server, so the caller can prompt the user to overwrite/rename/skip.
 *
 * Directory handling differs by action, hence `includeDirectories`:
 *  - Upload (false): the destination tree is fetched recursively so nested
 *    file uploads can be checked; existing folders are silently merged.
 *  - Copy/move (true): only the destination directory itself is fetched. These
 *    operations move flat top-level selections, so a same-named direct child is
 *    the only preflight conflict the backend will reject.
 *
 * @param files              - flat upload list to check
 * @param basePath           - server destination path (e.g. "/files/uploads/")
 * @param includeDirectories - report directories as conflicts (copy/move)
 */
export async function checkConflict(
  files: UploadList,
  basePath: string,
  includeDirectories = false
): Promise<ConflictingResource[]> {
  if (files.length === 0) return [];

  let serverEntries: ServerConflictEntry[];
  try {
    serverEntries = await fetchConflictEntries(basePath, includeDirectories);
  } catch {
    // The destination doesn't exist yet, so nothing can conflict.
    return [];
  }

  const serverMap = buildConflictMap(
    serverEntries,
    basePath,
    includeDirectories
  );

  const conflicts: ConflictingResource[] = [];
  files.forEach((file, index) => {
    if (file.isDir && !includeDirectories) return; // see directory note above

    const server = serverMap.get(conflictKey(file));
    if (!server) return;

    conflicts.push({
      index,
      name: conflictPath(server),
      origin: { lastModified: file.file?.lastModified, size: file.size },
      dest: { lastModified: server.modified, size: server.size },
      checked: ["origin"],
      isSmallerOnServer: file.size > server.size,
    });
  });

  return conflicts;
}

/**
 * Lists the files and folders of a drop, walking dropped folders. It has to
 * be called while the drop event is dispatched, before the first await.
 */
export function scanFiles(dt: DataTransfer): Promise<UploadList | FileList> {
  return new Promise((resolve) => {
    let reading = 0;
    const contents: UploadList = [];

    if (dt.items) {
      // ts didn't like the for of loop even tho
      // it is the official example on MDN
      // for (const item of dt.items) {
      for (let i = 0; i < dt.items.length; i++) {
        const item = dt.items[i];
        if (
          item.kind === "file" &&
          typeof item.webkitGetAsEntry === "function"
        ) {
          const entry = item.webkitGetAsEntry();
          if (entry) readEntry(entry);
        }
      }
    } else {
      resolve(dt.files);
    }

    function readEntry(entry: FileSystemEntry, directory = ""): void {
      if (entry.isFile) {
        reading++;
        (entry as FileSystemFileEntry).file((file) => {
          reading--;

          contents.push({
            file,
            name: file.name,
            size: file.size,
            isDir: false,
            fullPath: `${directory}${file.name}`,
          });

          if (reading === 0) {
            resolve(contents);
          }
        });
      } else if (entry.isDirectory) {
        const dir = {
          isDir: true,
          size: 0,
          fullPath: `${directory}${entry.name}`,
          name: entry.name,
        };

        contents.push(dir);

        readReaderContent(
          (entry as FileSystemDirectoryEntry).createReader(),
          `${directory}${entry.name}`
        );
      }
    }

    function readReaderContent(
      reader: FileSystemDirectoryReader,
      directory: string
    ): void {
      reading++;

      reader.readEntries((entries) => {
        reading--;
        if (entries.length > 0) {
          const dirWithSlash = directory.endsWith("/")
            ? directory
            : `${directory}/`;
          for (const entry of entries) {
            readEntry(entry, dirWithSlash);
          }

          readReaderContent(reader, dirWithSlash);
        }

        if (reading === 0) {
          resolve(contents);
        }
      });
    }
  });
}

/** The entries for the files of a file input, as Upload.vue builds them. */
export function inputFiles(files: FileList | File[]): UploadList {
  const list = Array.from(files);
  const folderUpload = list.length > 0 && !!list[0].webkitRelativePath;
  return list.map((file) => ({
    file,
    name: file.name,
    size: file.size,
    isDir: false,
    fullPath: folderUpload ? file.webkitRelativePath : undefined,
  }));
}

function detectType(mimetype: string): ResourceType {
  if (mimetype.startsWith("video")) return "video";
  if (mimetype.startsWith("audio")) return "audio";
  if (mimetype.startsWith("image")) return "image";
  if (mimetype.startsWith("pdf")) return "pdf";
  if (mimetype.startsWith("text")) return "text";
  return "blob";
}

/**
 * The requests for `files` under `base`, an encoded `/files/.../` URL that
 * ends with "/". The path is built the same way as handleFiles in the Vue UI.
 */
export function buildUploads(
  files: UploadList,
  base: string,
  overwrite = false
): UploadRequest[] {
  return files.map((file) => {
    let path = base;

    if (file.fullPath !== undefined) {
      path += encodePath(file.fullPath);
    } else {
      path += encodeRFC5987ValueChars(file.name);
    }

    if (file.isDir) {
      path += "/";
    }

    return {
      path,
      name: file.name,
      file: file.file ?? null,
      overwrite: file.overwrite || overwrite,
      type: file.isDir ? "dir" : detectType(file.file?.type ?? ""),
    };
  });
}

/**
 * Applies the choices from the conflict dialog to an upload:
 *  - only the uploaded file kept: overwrite the one on the server,
 *  - only the server's file kept (or neither): skip the upload,
 *  - both kept: upload without overwriting. An upload cannot rename, so the
 *    dialog marks it as an error and the server answers 409.
 */
export function applyResolution(
  files: UploadList,
  result: ConflictingResource[]
): UploadList {
  const decisions = new Map(result.map((item) => [item.index, item.checked]));
  const kept: UploadList = [];
  files.forEach((file, index) => {
    const checked = decisions.get(index);
    if (checked === undefined || checked.length === 2) {
      kept.push(file);
    } else if (checked.length === 1 && checked[0] === "origin") {
      kept.push({ ...file, overwrite: true });
    }
  });
  return kept;
}

/**
 * Applies the choices from the conflict dialog to a copy or move, as Copy.vue
 * and Move.vue do:
 *  - both kept: copy or move with a number added to the name,
 *  - only the origin kept: overwrite the destination,
 *  - only the destination kept (or neither): leave the item where it is.
 */
export function resolveTransfer<
  T extends { overwrite?: boolean; rename?: boolean },
>(items: T[], result: ConflictingResource[]): T[] {
  const decisions = new Map(result.map((item) => [item.index, item.checked]));
  const kept: T[] = [];
  items.forEach((item, index) => {
    const checked = decisions.get(index);
    if (checked === undefined) {
      kept.push(item);
    } else if (checked.length === 2) {
      kept.push({ ...item, rename: true });
    } else if (checked.length === 1 && checked[0] === "origin") {
      kept.push({ ...item, overwrite: true });
    }
  });
  return kept;
}
