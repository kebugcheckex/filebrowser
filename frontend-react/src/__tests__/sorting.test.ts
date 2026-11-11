import { describe, expect, it } from "vitest";
import {
  nextSorting,
  nextViewMode,
  sortDirection,
} from "@/views/files/sorting";

describe("sortDirection", () => {
  // The server's asc means Z to A for names (files/listing.go).
  it("shows names A to Z when asc is false", () => {
    expect(sortDirection("name", { by: "name", asc: false })).toBe("asc");
    expect(sortDirection("name", { by: "name", asc: true })).toBe("desc");
  });

  it("shows sizes and dates smallest or oldest first when asc is true", () => {
    expect(sortDirection("size", { by: "size", asc: true })).toBe("asc");
    expect(sortDirection("modified", { by: "modified", asc: false })).toBe(
      "desc"
    );
  });

  it("points a column that is not sorted up", () => {
    expect(sortDirection("size", { by: "name", asc: true })).toBe("asc");
    expect(sortDirection("name", undefined)).toBe("asc");
  });
});

describe("nextSorting", () => {
  it("flips the sorted column", () => {
    expect(nextSorting("name", { by: "name", asc: false })).toEqual({
      by: "name",
      asc: true,
    });
    expect(nextSorting("size", { by: "size", asc: true })).toEqual({
      by: "size",
      asc: false,
    });
  });

  it("starts another column A to Z, smallest or oldest first", () => {
    expect(nextSorting("name", { by: "size", asc: true })).toEqual({
      by: "name",
      asc: false,
    });
    expect(nextSorting("modified", { by: "name", asc: false })).toEqual({
      by: "modified",
      asc: true,
    });
    expect(nextSorting("size", undefined)).toEqual({ by: "size", asc: true });
  });
});

describe("nextViewMode", () => {
  it("goes from list to mosaic to gallery and back", () => {
    expect(nextViewMode("list")).toBe("mosaic");
    expect(nextViewMode("mosaic")).toBe("mosaic gallery");
    expect(nextViewMode("mosaic gallery")).toBe("list");
  });
});
