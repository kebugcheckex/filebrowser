import MuiBreadcrumbs from "@mui/material/Breadcrumbs";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import HomeIcon from "@mui/icons-material/Home";
import { useTranslation } from "react-i18next";
import { Link as RouterLink, useLocation } from "react-router";
import { breadcrumbItems } from "@/utils/breadcrumbs";

export default function Breadcrumbs({ base }: { base: string }) {
  const { t } = useTranslation();
  const location = useLocation();
  const items = breadcrumbItems(location.pathname, base);

  return (
    <MuiBreadcrumbs
      maxItems={Infinity}
      aria-label={t("settings.path")}
      sx={{ minWidth: 0, "& .MuiBreadcrumbs-ol": { flexWrap: "nowrap" } }}
    >
      <Link
        component={RouterLink}
        to={base + "/"}
        color="inherit"
        aria-label={t("files.home")}
        title={t("files.home")}
        sx={{ display: "flex" }}
      >
        <HomeIcon fontSize="small" />
      </Link>
      {items.map((item, index) =>
        index === items.length - 1 ? (
          <Typography
            key={item.url}
            color="text.primary"
            aria-current="page"
            noWrap
          >
            {item.name}
          </Typography>
        ) : (
          <Link
            key={item.url}
            component={RouterLink}
            to={item.url}
            color="inherit"
            underline="hover"
            noWrap
          >
            {item.name}
          </Link>
        )
      )}
    </MuiBreadcrumbs>
  );
}
