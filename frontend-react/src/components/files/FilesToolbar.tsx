import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Box from "@mui/material/Box";
import GlobalStyles from "@mui/material/GlobalStyles";
import Toolbar from "@mui/material/Toolbar";
import Breadcrumbs from "@/components/Breadcrumbs";
import {
  belowHeader,
  belowToolbar,
  useToolbarHeight,
} from "@/components/stickyOffsets";

const ActionSlot = createContext<HTMLElement | null>(null);

export const ActionSlotProvider = ActionSlot.Provider;

/**
 * The bar under the header with the breadcrumbs. It stays mounted while the
 * user moves between folders, so a focused breadcrumb keeps its focus, and the
 * current view puts its buttons in it with ToolbarActions. It sticks under
 * the header while the page scrolls.
 */
export default function FilesToolbar({
  slotRef,
  base = "/files",
}: {
  slotRef: (element: HTMLElement | null) => void;
  /** Where the breadcrumbs start: /files, or /share/<hash> for a share. */
  base?: string;
}) {
  const toolbarRef = useToolbarHeight<HTMLDivElement>();
  return (
    <Toolbar
      ref={toolbarRef}
      variant="dense"
      sx={{
        position: "sticky",
        top: belowHeader,
        zIndex: (theme) => theme.zIndex.appBar - 1,
        gap: 1,
        borderBottom: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
      }}
    >
      {/* A row that gets keyboard focus is scrolled clear of the header, the
          toolbar and the sticky head of the listing. */}
      <GlobalStyles
        styles={{ html: { scrollPaddingTop: `calc(${belowToolbar} + 3rem)` } }}
      />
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
