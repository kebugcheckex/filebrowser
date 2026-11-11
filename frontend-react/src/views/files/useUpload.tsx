import { useState } from "react";
import ConflictDialog from "@/components/files/ConflictDialog";
import { showError } from "@/stores/notifications";
import { enqueue } from "@/stores/upload";
import { applyResolution, buildUploads, checkConflict } from "@/utils/upload";

interface Pending {
  files: UploadList;
  base: string;
  conflicts: ConflictingResource[];
}

/**
 * Checks an upload for files that exist already, asks what to do with them,
 * and queues the rest. `base` is the encoded `/files/.../` URL of the folder
 * to upload into.
 */
export function useUpload() {
  const [pending, setPending] = useState<Pending | null>(null);

  const start = async (files: UploadList, base: string) => {
    if (files.length === 0) return;
    const conflicts = await checkConflict(files, base);
    if (conflicts.length > 0) {
      setPending({ files, base, conflicts });
    } else {
      enqueue(buildUploads(files, base));
    }
  };

  const dialog =
    pending === null ? null : (
      <ConflictDialog
        conflicts={pending.conflicts}
        isUploadAction
        onCancel={() => setPending(null)}
        onConfirm={(result) => {
          setPending(null);
          enqueue(
            buildUploads(applyResolution(pending.files, result), pending.base)
          );
        }}
      />
    );

  return {
    start: (files: UploadList, base: string) => {
      start(files, base).catch(showError);
    },
    dialog,
  };
}
