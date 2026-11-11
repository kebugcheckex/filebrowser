import { create } from "zustand";

interface ClipboardState {
  /** "c" after a copy, "x" after a cut, "" when empty. */
  key: "c" | "x" | "";
  items: ClipItem[];
  /** The encoded `/files/.../` URL of the folder the items come from. */
  path: string;
  set: (clip: Pick<ClipboardState, "key" | "items" | "path">) => void;
  reset: () => void;
}

const empty = { key: "" as const, items: [], path: "" };

// The React counterpart of the clipboard in frontend/src/stores/clipboard.ts,
// filled by Ctrl+C and Ctrl+X in a listing and used by Ctrl+V.
export const useClipboardStore = create<ClipboardState>()((set) => ({
  ...empty,
  set: (clip) => set(clip),
  reset: () => set(empty),
}));
