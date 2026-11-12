import { useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import type { SxProps, Theme } from "@mui/material/styles";
import { files as api } from "@/api";

/**
 * The square thumbnail of an image from /api/preview/thumb, loaded when it
 * scrolls near the view, like the v-lazy thumbnails of ListingItem.vue.
 * Until it loads, or when it does not, `fallback` (the file's icon) shows.
 */
export default function Thumbnail({
  item,
  fallback,
  sx,
}: {
  item: Pick<ResourceBase, "path" | "modified">;
  fallback: ReactNode;
  sx?: SxProps<Theme>;
}) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">(
    "loading"
  );
  if (state === "failed") return fallback;
  return (
    <Box
      sx={[
        {
          position: "relative",
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
          borderRadius: 1,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {state === "loading" && fallback}
      <Box
        component="img"
        src={api.getPreviewURL(item, "thumb")}
        alt=""
        loading="lazy"
        draggable={false}
        onLoad={() => setState("loaded")}
        onError={() => setState("failed")}
        sx={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "cover",
          opacity: state === "loaded" ? 1 : 0,
        }}
      />
    </Box>
  );
}
