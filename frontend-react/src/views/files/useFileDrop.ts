import { useEffect, useRef, useState } from "react";

export interface DropState {
  /** Files from outside the page are being dragged over it. */
  dragging: boolean;
  /** The data-index of the row under the pointer, if any. */
  row: number | null;
}

const idle: DropState = { dragging: false, row: null };

const hasFiles = (event: DragEvent) =>
  Array.from(event.dataTransfer?.types ?? []).includes("Files");

function rowOf(target: EventTarget | null): number | null {
  const row =
    target instanceof Element
      ? target.closest<HTMLElement>("[data-index]")
      : null;
  return row === null ? null : Number(row.dataset.index);
}

/**
 * Accepts files dropped anywhere on the page, as FileListing.vue does, and
 * tells which row they were dropped on from its data-index. Drags that carry
 * no files, such as a row dragged inside the page, are left alone.
 *
 * `onDrop` runs during the drop event, which is the only time the dropped
 * folders can be read.
 */
export function useFileDrop(
  enabled: boolean,
  onDrop: (dataTransfer: DataTransfer, row: number | null) => void
): DropState {
  const [state, setState] = useState<DropState>(idle);
  const onDropRef = useRef(onDrop);

  useEffect(() => {
    onDropRef.current = onDrop;
  });

  useEffect(() => {
    if (!enabled) return;
    // dragenter and dragleave fire for every element the pointer crosses.
    let depth = 0;

    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth++;
      setState((value) =>
        value.dragging ? value : { ...value, dragging: true }
      );
    };
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      const row = rowOf(event.target);
      setState((value) =>
        value.dragging && value.row === row ? value : { dragging: true, row }
      );
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setState(idle);
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setState(idle);
      if (event.dataTransfer) {
        onDropRef.current(event.dataTransfer, rowOf(event.target));
      }
    };

    document.addEventListener("dragenter", enter);
    document.addEventListener("dragover", over);
    document.addEventListener("dragleave", leave);
    document.addEventListener("drop", drop);
    return () => {
      document.removeEventListener("dragenter", enter);
      document.removeEventListener("dragover", over);
      document.removeEventListener("dragleave", leave);
      document.removeEventListener("drop", drop);
      setState(idle);
    };
  }, [enabled]);

  return state;
}
