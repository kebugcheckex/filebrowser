import { describe, expect, it } from "vitest";
import {
  commonParent,
  displayPath,
  kindOf,
  modeString,
  parentPath,
} from "@/components/files/properties/describe";

describe("the paths in the properties dialog", () => {
  it("shows folders without their trailing slash, and the root as /", () => {
    expect(displayPath("/docs/")).toBe("/docs");
    expect(displayPath("/docs/a.txt")).toBe("/docs/a.txt");
    expect(displayPath("/")).toBe("/");
    expect(displayPath("")).toBe("/");
  });

  it("finds the folder an item is in", () => {
    expect(parentPath("/docs/a.txt")).toBe("/docs");
    expect(parentPath("/docs/sub/")).toBe("/docs");
    expect(parentPath("/a.txt")).toBe("/");
    expect(parentPath("/")).toBeNull();
  });

  it("finds the folder several items share, if they share one", () => {
    expect(commonParent(["/docs/a", "/docs/b/"])).toBe("/docs");
    expect(commonParent(["/docs/a", "/other/b"])).toBeNull();
    expect(commonParent(["/", "/a"])).toBeNull();
  });
});

describe("kindOf", () => {
  it("names folders, the listed types and broken links", () => {
    expect(kindOf({ isDir: true, type: "" as ResourceType })).toBe("folder");
    expect(kindOf({ isDir: false, type: "image" })).toBe("image");
    expect(kindOf({ isDir: false, type: "textImmutable" })).toBe("text");
    expect(kindOf({ isDir: false, type: "blob" })).toBe("file");
    expect(kindOf({ isDir: false, type: "invalid_link" as ResourceType })).toBe(
      "brokenLink"
    );
  });
});

describe("modeString", () => {
  it("shows the permission bits of a Go os.FileMode like ls -l", () => {
    expect(modeString(0o644, false)).toBe("-rw-r--r--");
    // os.ModeDir | 0o755, as the server sends it for a folder.
    expect(modeString(2147484141, true)).toBe("drwxr-xr-x");
    expect(modeString(0, false)).toBe("----------");
  });

  it("shows setuid, setgid and sticky, in capitals without execute", () => {
    const setuid = 1 << 23;
    const setgid = 1 << 22;
    const sticky = 1 << 20;
    expect(modeString(setuid | 0o755, false)).toBe("-rwsr-xr-x");
    expect(modeString(setgid | 0o640, false)).toBe("-rw-r-S---");
    expect(modeString(sticky | 0o777, true)).toBe("drwxrwxrwt");
    expect(modeString(sticky | 0o776, true)).toBe("drwxrwxrwT");
  });
});
