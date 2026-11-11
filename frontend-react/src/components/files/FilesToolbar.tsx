import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Box from "@mui/material/Box";
import Toolbar from "@mui/material/Toolbar";
import Breadcrumbs from "@/components/Breadcrumbs";

const ActionSlot = createContext<HTMLElement | null>(null);

export const ActionSlotProvider = ActionSlot.Provider;

/**
 * The bar under the header with the breadcrumbs. It stays mounted while the
 * user moves between folders, so a focused breadcrumb keeps its focus, and the
 * current view puts its buttons in it with ToolbarActions.
 */
export default function FilesToolbar({
  slotRef,
  base = "/files",
}: {
  slotRef: (element: HTMLElement | null) => void;
  /** Where the breadcrumbs start: /files, or /share/<hash> for a share. */
  base?: string;
}) {
  return (
    <Toolbar
      variant="dense"
      sx={{
        gap: 1,
        borderBottom: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
        <Breadcrumbs base={base} />
      </Box>
      <Box ref={slotRef} sx={{ display: "flex", gap: 0.5 }} />
    </Toolbar>
  );
}

/** Renders the buttons of the current view in the files toolbar. */
export function ToolbarActions({ children }: { children: ReactNode }) {
  const slot = useContext(ActionSlot);
  return slot === null ? null : createPortal(children, slot);
}
