/** The names of a folder's cover image, by preference, without extension. */
const NAMES = ["cover", "folder", "front", "album"];

/** The formats a browser shows without help, by preference. */
const EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".bmp"];

/**
 * The cover image of a folder, as music players find it: a file named
 * `cover`, `folder`, `front`, or `album` (in any case) with an image
 * extension a browser shows. Null without one.
 */
export function findCover(folder: Resource | null): ResourceItem | null {
  if (folder === null) return null;
  let best: ResourceItem | null = null;
  let bestRank = Infinity;
  for (const item of folder.items) {
    if (item.isDir) continue;
    const name = item.name.toLowerCase();
    const dot = name.lastIndexOf(".");
    if (dot <= 0) continue;
    const nameRank = NAMES.indexOf(name.slice(0, dot));
    const extensionRank = EXTENSIONS.indexOf(name.slice(dot));
    if (nameRank === -1 || extensionRank === -1) continue;
    const rank = nameRank * EXTENSIONS.length + extensionRank;
    if (rank < bestRank) {
      best = item;
      bestRank = rank;
    }
  }
  return best;
}
