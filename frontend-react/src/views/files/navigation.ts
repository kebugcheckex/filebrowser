import type { NavigateFunction } from "react-router";
import type { FilesLocationState } from "@/views/Files";

/**
 * Reloads the files view at the current location, selecting the item named
 * `select` once it shows. It replaces the history entry, so Back still goes
 * to the previous folder.
 */
export function reloadListing(
  navigate: NavigateFunction,
  location: { pathname: string; search: string },
  select?: string
) {
  const state: FilesLocationState = { select };
  void navigate(
    { pathname: location.pathname, search: location.search },
    { replace: true, state }
  );
}

/** Opens the folder `url`, selecting the item named `select` in it. */
export function openFolder(
  navigate: NavigateFunction,
  url: string,
  select?: string
) {
  const state: FilesLocationState = { select };
  void navigate(url, { state });
}
