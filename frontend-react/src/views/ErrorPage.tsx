import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import CloudOffIcon from "@mui/icons-material/CloudOff";
import ErrorIcon from "@mui/icons-material/Error";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutlineOutlined";
import GpsOffIcon from "@mui/icons-material/GpsOff";
import type { SvgIconComponent } from "@mui/icons-material";
import { useTranslation } from "react-i18next";
import HeaderBar from "@/components/HeaderBar";

// Same table as frontend/src/views/Errors.vue.
const errors: Record<number, { icon: SvgIconComponent; message: string }> = {
  0: { icon: CloudOffIcon, message: "errors.connection" },
  403: { icon: ErrorIcon, message: "errors.forbidden" },
  404: { icon: GpsOffIcon, message: "errors.notFound" },
  500: { icon: ErrorOutlineIcon, message: "errors.internal" },
};

export default function ErrorPage({
  errorCode = 500,
  showHeader = false,
}: {
  errorCode?: number;
  showHeader?: boolean;
}) {
  const { t } = useTranslation();
  const info = errors[errorCode] ?? errors[500];
  const Icon = info.icon;

  return (
    <Box>
      {showHeader && <HeaderBar />}
      <Box
        component="h2"
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 2,
          mt: 8,
          px: 2,
          textAlign: "center",
          color: "text.secondary",
        }}
      >
        <Icon sx={{ fontSize: 64 }} />
        <Typography variant="h5" component="span">
          {t(info.message)}
        </Typography>
      </Box>
    </Box>
  );
}
