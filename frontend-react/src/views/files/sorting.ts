export type SortColumn = "name" | "size" | "modified";

/**
 * The direction a column shows, in the order the rows appear. The server's
 * `asc` means Z to A for names (see files/listing.go), but smallest and
 * oldest first for sizes and dates, which is why FileListing.vue picks its
 * arrows per column.
 */
export function sortDirection(
  by: SortColumn,
  sorting: Sorting | undefined
): "asc" | "desc" {
  if (sorting?.by !== by) return "asc";
  const ascending = by === "name" ? !sorting.asc : sorting.asc;
  return ascending ? "asc" : "desc";
}

/**
 * The sorting a click on a column asks for, as sort() in FileListing.vue: the
 * sorted column flips, and another one starts A to Z, smallest or oldest
 * first.
 */
export function nextSorting(
  by: SortColumn,
  sorting: Sorting | undefined
): Sorting {
  if (sorting?.by === by) return { by, asc: !sorting.asc };
  return { by, asc: by !== "name" };
}

/** The view a click on the switch moves to, as in FileListing.vue. */
export function nextViewMode(mode: ViewModeType): ViewModeType {
  switch (mode) {
    case "list":
      return "mosaic";
    case "mosaic":
      return "mosaic gallery";
    default:
      return "list";
  }
}
