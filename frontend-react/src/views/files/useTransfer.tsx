import { useRef, useState } from "react";
import { files as api } from "@/api";
import type { MoveCopyItem } from "@/api/files";
import ConflictDialog from "@/components/files/ConflictDialog";
import { checkConflict, resolveTransfer } from "@/utils/upload";

/** An item to copy or move, with what the conflict check compares. */
export interface TransferItem extends MoveCopyItem {
  /** The raw name, which conflicts are found by. */
  name: string;
  size: number;
  isDir: boolean;
  modified?: string;
}

interface Pending {
  conflicts: ConflictingResource[];
  resolve: (result: ConflictingResource[] | null) => void;
}

/**
 * Copies or moves items into `dest`, an encoded `/files/.../` folder URL,
 * after asking about the names that exist there, as Copy.vue, Move.vue, the
 * paste in FileListing.vue and the drop in ListingItem.vue each do.
 *
 * run resolves to the items it sent, with the choices applied, or to null if
 * the user canceled. It rejects with the first request that failed.
 */
export function useTransfer() {
  const [pending, setPending] = useState<Pending | null>(null);
  const busy = useRef(false);

  const run = async (
    action: "copy" | "move",
    items: TransferItem[],
    dest: string
  ): Promise<TransferItem[] | null> => {
    // A second shortcut press while the first is still checking.
    if (busy.current || items.length === 0) return null;
    busy.current = true;
    try {
      // Copies into their own folder get a number added to their names
      // anyway, and would all conflict with themselves.
      const conflicts = items.every((item) => item.rename)
        ? []
        : await checkConflict(items, dest, true);
      if (conflicts.length > 0) {
        const result = await new Promise<ConflictingResource[] | null>(
          (resolve) => setPending({ conflicts, resolve })
        );
        setPending(null);
        if (result === null) return null;
        items = resolveTransfer(items, result);
      }
      if (items.length > 0) {
        await (action === "copy" ? api.copy(items) : api.move(items));
      }
      return items;
    } finally {
      busy.current = false;
    }
  };

  const dialog =
    pending === null ? null : (
      <ConflictDialog
        conflicts={pending.conflicts}
        onCancel={() => pending.resolve(null)}
        onConfirm={(result) => pending.resolve(result)}
      />
    );

  return { run, dialog };
}
