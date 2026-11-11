import { viewers } from "./registry";
import type { ViewerEntry } from "./types";

/**
 * The viewer for a file: the first that claims its extension, otherwise the
 * first that takes its server type, otherwise null.
 *
 * The extension comes first because the server type is coarse and comes from
 * the host's MIME table: a TypeScript `.ts` file can arrive as `video`
 * (MPEG-TS), and a text file over 10 MB arrives as `blob`.
 */
export function findViewer(
  file: Pick<ResourceBase, "extension" | "type">,
  list: readonly ViewerEntry[] = viewers
): ViewerEntry | null {
  const extension = file.extension.toLowerCase();
  if (extension !== "") {
    const byExtension = list.find((entry) =>
      entry.extensions?.includes(extension)
    );
    if (byExtension !== undefined) return byExtension;
  }
  return list.find((entry) => entry.types?.includes(file.type)) ?? null;
}
