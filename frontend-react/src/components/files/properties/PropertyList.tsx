import type { ReactNode } from "react";
import Box from "@mui/material/Box";

export interface Property {
  label: string;
  value: ReactNode;
  /** A copy button shown after the value. */
  copy?: ReactNode;
}

/**
 * Labels and values in two columns, as a description list, so assistive
 * technology reads each value with its label.
 */
export default function PropertyList({
  properties,
}: {
  properties: Property[];
}) {
  return (
    <Box
      component="dl"
      sx={{
        display: "grid",
        gridTemplateColumns: "max-content minmax(0, 1fr)",
        columnGap: 2,
        rowGap: 1,
        alignItems: "baseline",
        m: 0,
      }}
    >
      {properties.map((property) => (
        <Box key={property.label} sx={{ display: "contents" }}>
          <Box component="dt" sx={{ color: "text.secondary" }}>
            {property.label}
          </Box>
          <Box
            component="dd"
            sx={{
              m: 0,
              display: "flex",
              alignItems: "center",
              gap: 0.5,
              minWidth: 0,
            }}
          >
            <Box sx={{ overflowWrap: "anywhere", minWidth: 0 }}>
              {property.value}
            </Box>
            {property.copy}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
