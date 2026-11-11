import { beforeEach, describe, expect, it, vi } from "vitest";
import { files as api } from "@/api";
import {
  applyResolution,
  buildUploads,
  checkConflict,
  inputFiles,
  resolveTransfer,
  scanFiles,
} from "@/utils/upload";

vi.mock("@/api", () => ({
  files: {
    fetch: vi.fn(),
    fetchAll: vi.fn(),
  },
}));

// The checkConflict cases are ported from
// frontend/src/utils/__tests__/check-conflict.test.ts.

// A move/copy/drag item carries name (raw) and to (URL-encoded) but no
// fullPath - mirroring what Move.vue / Copy.vue / ListingItem.vue build.
function moveItem(name: string, dest: string, size = 12) {
  return {
    from: `/files/source/${encodeURIComponent(name)}`,
    to: dest + encodeURIComponent(name),
    name,
    size,
    isDir: false,
    overwrite: false,
  };
}

const entry = (path: string, isDir = false) => ({
  path,
  name: path.split(/[\\/]/).pop()!,
  size: isDir ? 0 : 10,
  modified: "2026-06-04T00:00:00Z",
  isDir,
});

describe("checkConflict", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("detects a conflict for a plain filename", async () => {
    vi.mocked(api.fetchAll).mockResolvedValue([entry("/target/file.txt")]);

    const conflicts = await checkConflict(
      [moveItem("file.txt", "/files/target/")],
      "/files/target/"
    );

    expect(api.fetchAll).toHaveBeenCalledWith("/files/target/");
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      index: 0,
      name: "/target/file.txt",
      checked: ["origin"],
      origin: { size: 12 },
      dest: { size: 10, lastModified: "2026-06-04T00:00:00Z" },
      isSmallerOnServer: true,
    });
  });

  // Names with encodable characters must be keyed by the raw name, never the
  // URL-encoded `to`, or the dialog is skipped and the server answers 409.
  it.each(["my file.txt", "résumé.pdf", "a#b.txt"])(
    "detects a conflict for %s (encodable characters)",
    async (name) => {
      vi.mocked(api.fetchAll).mockResolvedValue([entry(`/target/${name}`)]);

      const conflicts = await checkConflict(
        [moveItem(name, "/files/target/")],
        "/files/target/"
      );

      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].name).toBe(`/target/${name}`);
    }
  );

  it("reports no conflict when the destination has no matching name", async () => {
    vi.mocked(api.fetchAll).mockResolvedValue([entry("/target/other.txt")]);

    const conflicts = await checkConflict(
      [moveItem("my file.txt", "/files/target/")],
      "/files/target/"
    );

    expect(conflicts).toHaveLength(0);
  });

  it("detects nested conflicts for folder uploads via fullPath", async () => {
    vi.mocked(api.fetchAll).mockResolvedValue([
      entry("/target/folder", true),
      entry("/target/folder/nested file.txt"),
    ]);

    const conflicts = await checkConflict(
      [
        { name: "folder", size: 0, isDir: true, fullPath: "folder" },
        {
          name: "nested file.txt",
          size: 12,
          isDir: false,
          fullPath: "folder/nested file.txt",
        },
      ],
      "/files/target/"
    );

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      index: 1,
      name: "/target/folder/nested file.txt",
    });
  });

  // The folder input lists only files, with no entries for their folders.
  it("detects nested conflicts when no directory entries are present", async () => {
    vi.mocked(api.fetchAll).mockResolvedValue([
      entry("/target/folder/deep/file.txt"),
    ]);

    const conflicts = await checkConflict(
      [
        {
          name: "file.txt",
          size: 12,
          isDir: false,
          fullPath: "folder/deep/file.txt",
        },
      ],
      "/files/target/"
    );

    expect(conflicts).toHaveLength(1);
  });

  it("checks only the direct destination listing for copy/move", async () => {
    vi.mocked(api.fetch).mockResolvedValue({
      items: [entry("/target/file.txt"), entry("/target/folder", true)],
    } as unknown as Resource);

    const conflicts = await checkConflict(
      [
        moveItem("file.txt", "/files/target/"),
        { ...moveItem("folder", "/files/target/", 0), isDir: true },
      ],
      "/files/target/",
      true
    );

    expect(api.fetch).toHaveBeenCalledWith("/files/target/");
    expect(api.fetchAll).not.toHaveBeenCalled();
    expect(conflicts.map((conflict) => conflict.name)).toEqual([
      "/target/file.txt",
      "/target/folder",
    ]);
  });

  // Uploads merge into an existing folder.
  it("ignores a directory conflict for uploads", async () => {
    vi.mocked(api.fetchAll).mockResolvedValue([entry("/target/folder", true)]);

    const conflicts = await checkConflict(
      [{ name: "folder", size: 0, isDir: true, fullPath: "folder" }],
      "/files/target/"
    );

    expect(conflicts).toHaveLength(0);
  });

  it("returns no conflicts when the recursive listing fails", async () => {
    vi.mocked(api.fetchAll).mockRejectedValue(new Error("404"));

    const conflicts = await checkConflict(
      [moveItem("file.txt", "/files/target/")],
      "/files/target/"
    );

    expect(conflicts).toHaveLength(0);
  });

  it("does not ask the server about an empty upload", async () => {
    expect(await checkConflict([], "/files/target/")).toEqual([]);
    expect(api.fetchAll).not.toHaveBeenCalled();
  });

  it.each([
    ["a file", "\\target\\file.txt", moveItem("file.txt", "/files/target/")],
    [
      "a nested file",
      "\\target\\folder\\nested file.txt",
      {
        name: "nested file.txt",
        size: 12,
        isDir: false,
        fullPath: "folder/nested file.txt",
      },
    ],
  ])(
    "detects %s in backslash-separated server paths (Windows)",
    async (_what, path, item) => {
      vi.mocked(api.fetchAll).mockResolvedValue([entry(path)]);

      const conflicts = await checkConflict([item], "/files/target/");

      expect(conflicts).toHaveLength(1);
    }
  );
});

// Fakes of the entries webkitGetAsEntry returns.
function fileEntry(name: string, content = "x"): FileSystemFileEntry {
  return {
    isFile: true,
    isDirectory: false,
    name,
    file: (callback: (file: File) => void) =>
      queueMicrotask(() => callback(new File([content], name))),
  } as unknown as FileSystemFileEntry;
}

/** A folder whose reader hands out its entries in the given batches. */
function dirEntry(
  name: string,
  batches: FileSystemEntry[][]
): FileSystemDirectoryEntry {
  return {
    isFile: false,
    isDirectory: true,
    name,
    createReader: () => {
      let next = 0;
      return {
        readEntries: (callback: (entries: FileSystemEntry[]) => void) =>
          queueMicrotask(() => callback(batches[next++] ?? [])),
      };
    },
  } as unknown as FileSystemDirectoryEntry;
}

const dropOf = (...entries: FileSystemEntry[]) =>
  ({
    items: entries.map((entry) => ({
      kind: "file",
      webkitGetAsEntry: () => entry,
    })),
    files: [],
  }) as unknown as DataTransfer;

describe("scanFiles", () => {
  it("walks dropped folders and keeps their relative paths", async () => {
    const list = (await scanFiles(
      dropOf(
        fileEntry("top.txt"),
        dirEntry("docs", [
          [fileEntry("a.txt"), dirEntry("inner", [[fileEntry("b.txt")]])],
        ])
      )
    )) as UploadList;

    expect(list.map(({ fullPath, isDir }) => ({ fullPath, isDir }))).toEqual(
      expect.arrayContaining([
        { fullPath: "top.txt", isDir: false },
        { fullPath: "docs", isDir: true },
        { fullPath: "docs/a.txt", isDir: false },
        { fullPath: "docs/inner", isDir: true },
        { fullPath: "docs/inner/b.txt", isDir: false },
      ])
    );
    expect(list).toHaveLength(5);
  });

  // readEntries returns large folders in batches. Each batch used to add
  // another "/" to the folder path.
  it("does not double the slashes when a folder reads in batches", async () => {
    const list = (await scanFiles(
      dropOf(
        dirEntry("TestFolder", [
          [fileEntry("file1.xlsx"), fileEntry("file2.xlsx")],
          [fileEntry("file3.xlsx")],
        ])
      )
    )) as UploadList;

    expect(list.map((item) => item.fullPath).sort()).toEqual([
      "TestFolder",
      "TestFolder/file1.xlsx",
      "TestFolder/file2.xlsx",
      "TestFolder/file3.xlsx",
    ]);
  });

  it("includes an empty folder", async () => {
    const list = (await scanFiles(dropOf(dirEntry("empty", [])))) as UploadList;

    expect(list).toEqual([
      { name: "empty", size: 0, isDir: true, fullPath: "empty" },
    ]);
  });
});

describe("inputFiles", () => {
  it("lists single files by name", () => {
    expect(inputFiles([new File(["abc"], "a b.txt")])).toEqual([
      expect.objectContaining({
        name: "a b.txt",
        size: 3,
        isDir: false,
        fullPath: undefined,
      }),
    ]);
  });

  it("keeps the relative paths of a folder upload", () => {
    const file = new File(["abc"], "b.txt");
    Object.defineProperty(file, "webkitRelativePath", { value: "dir/b.txt" });

    expect(inputFiles([file])[0].fullPath).toBe("dir/b.txt");
  });
});

describe("buildUploads", () => {
  it("encodes names and relative paths below the base", () => {
    const pdf = new File(["x"], "a#b (1).pdf", { type: "application/pdf" });
    const image = new File(["x"], "pic.png", { type: "image/png" });

    expect(
      buildUploads(
        [
          { name: pdf.name, size: 1, isDir: false, file: pdf },
          { name: "my dir", size: 0, isDir: true, fullPath: "my dir" },
          {
            name: "pic.png",
            size: 1,
            isDir: false,
            file: image,
            fullPath: "my dir/pic.png",
            overwrite: true,
          },
        ],
        "/files/a%23b/"
      )
    ).toEqual([
      {
        path: "/files/a%23b/a%23b%20%281%29.pdf",
        name: pdf.name,
        file: pdf,
        overwrite: false,
        type: "blob",
      },
      {
        path: "/files/a%23b/my%20dir/",
        name: "my dir",
        file: null,
        overwrite: false,
        type: "dir",
      },
      {
        path: "/files/a%23b/my%20dir/pic.png",
        name: "pic.png",
        file: image,
        overwrite: true,
        type: "image",
      },
    ]);
  });
});

describe("applyResolution", () => {
  const files: UploadList = ["keep", "replace", "skip", "both", "none"].map(
    (name) => ({ name, size: 1, isDir: false })
  );
  const conflict = (
    index: number,
    checked: ConflictingResource["checked"]
  ): ConflictingResource => ({
    index,
    name: files[index].name,
    origin: { lastModified: undefined, size: 1 },
    dest: { lastModified: undefined, size: 1 },
    checked,
  });

  it("overwrites, skips or keeps each file as the user chose", () => {
    const kept = applyResolution(files, [
      conflict(1, ["origin"]),
      conflict(2, ["dest"]),
      conflict(3, ["origin", "dest"]),
      conflict(4, []),
    ]);

    expect(kept.map(({ name, overwrite }) => [name, overwrite])).toEqual([
      ["keep", undefined],
      ["replace", true],
      // An upload cannot keep both: it goes without overwrite, and the
      // server refuses it.
      ["both", undefined],
    ]);
    // The input is left alone.
    expect(files[1].overwrite).toBeUndefined();
  });
});

describe("resolveTransfer", () => {
  const items = ["keep", "replace", "skip", "both", "none"].map((name) => ({
    from: `/files/${name}`,
    to: `/files/dir/${name}`,
    overwrite: false,
  }));
  const conflict = (
    index: number,
    checked: ConflictingResource["checked"]
  ): ConflictingResource => ({
    index,
    name: `/dir/${index}`,
    origin: { lastModified: undefined, size: 1 },
    dest: { lastModified: undefined, size: 1 },
    checked,
  });

  it("overwrites, renames, skips or keeps each item as the user chose", () => {
    const kept = resolveTransfer(items, [
      conflict(1, ["origin"]),
      conflict(2, ["dest"]),
      conflict(3, ["origin", "dest"]),
      conflict(4, []),
    ]);

    expect(kept).toEqual([
      items[0],
      { ...items[1], overwrite: true },
      { ...items[3], rename: true },
    ]);
    expect(items[1].overwrite).toBe(false);
  });
});
