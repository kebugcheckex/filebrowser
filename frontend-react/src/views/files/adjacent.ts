/**
 * The files before and after the one named `name` in its folder, in listing
 * order, skipping folders. Folders come first in the listing and the files
 * keep the server's order, so this is the server's order of the files.
 */
export function adjacentFiles(
  folder: Resource | null,
  name: string
): { previous: ResourceItem | null; next: ResourceItem | null } {
  if (folder === null) return { previous: null, next: null };
  const files = folder.items.filter((item) => !item.isDir);
  const index = files.findIndex((item) => item.name === name);
  if (index === -1) return { previous: null, next: null };
  return {
    previous: files[index - 1] ?? null,
    next: files[index + 1] ?? null,
  };
}
