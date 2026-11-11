import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import Fade from "@mui/material/Fade";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";

export default function FilesLoading() {
  const { t } = useTranslation();
  // Shown only when loading takes a moment, so fast loads do not flash.
  return (
    <Fade in style={{ transitionDelay: "300ms" }}>
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 2,
          mt: 8,
          color: "text.secondary",
        }}
      >
        <CircularProgress />
        <Typography>{t("files.loading")}</Typography>
      </Box>
    </Fade>
  );
}
