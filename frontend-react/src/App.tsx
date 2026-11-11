import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Container from "@mui/material/Container";
import Link from "@mui/material/Link";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";

export default function App() {
  const { Name, BaseURL, StaticURL, Version } = window.FileBrowser;
  const name = Name || "File Browser";

  return (
    <Box sx={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <AppBar position="static">
        <Toolbar sx={{ gap: 1.5 }}>
          <Box
            component="img"
            src={`${StaticURL}/img/logo.svg`}
            alt=""
            sx={{ height: 32, width: 32 }}
          />
          <Typography variant="h6" component="h1" noWrap>
            {name}
          </Typography>
        </Toolbar>
      </AppBar>
      <Container component="main" sx={{ py: 4, flex: 1 }}>
        <Typography variant="h5" component="h2" gutterBottom>
          React UI preview
        </Typography>
        <Typography color="text.secondary">
          This interface is under construction. The full interface is at{" "}
          <Link href={`${BaseURL}/`}>{`${BaseURL}/`}</Link>.
        </Typography>
      </Container>
      <Typography
        component="footer"
        variant="caption"
        color="text.secondary"
        sx={{ p: 2, textAlign: "center" }}
      >
        File Browser {Version}
      </Typography>
    </Box>
  );
}
