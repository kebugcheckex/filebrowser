import Container from "@mui/material/Container";
import Typography from "@mui/material/Typography";
import { useAuthStore } from "@/stores/auth";

// Stands in for pages the React UI does not have yet. The text is not
// translated because the page goes away as features land.
export default function NotYetAvailable() {
  const user = useAuthStore((state) => state.user);

  return (
    <Container sx={{ py: 4 }}>
      {user !== null && (
        <Typography color="text.secondary" gutterBottom>
          Signed in as {user.username}.
        </Typography>
      )}
      <Typography>This page is not available yet.</Typography>
    </Container>
  );
}
