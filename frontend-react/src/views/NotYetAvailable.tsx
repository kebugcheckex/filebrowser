import Container from "@mui/material/Container";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import { useLocation } from "react-router";
import { useAuthStore } from "@/stores/auth";
import { baseURL } from "@/utils/constants";

// Stands in for pages the React UI does not have yet and links to the same
// page in the Vue UI, which is served at the BaseURL without the /v2 prefix.
// The text is not translated because the page goes away as features land.
export default function NotYetAvailable() {
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const vueURL = `${baseURL}${location.pathname}${location.search}`;

  return (
    <Container sx={{ py: 4 }}>
      {user !== null && (
        <Typography color="text.secondary" gutterBottom>
          Signed in as {user.username}.
        </Typography>
      )}
      <Typography>
        This page is not available in the React UI yet. Open it in the{" "}
        <Link href={vueURL}>current UI</Link>.
      </Typography>
    </Container>
  );
}
