import { useState, type FormEvent } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import { StatusError } from "@/api/utils";
import { safeRedirect } from "@/router";
import * as auth from "@/utils/auth";
import { logoURL, name } from "@/utils/constants";

export default function Login() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const reason = searchParams.get("logout-reason");
  const reasonKey = `login.logout_reasons.${reason}`;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await auth.login(username, password, "");
      void navigate(safeRedirect(searchParams.get("redirect")));
    } catch (e) {
      if (e instanceof StatusError && e.status === 403) {
        setError(t("login.wrongCredentials"));
      } else {
        setError(e instanceof Error ? e.message : String(e));
      }
      setSubmitting(false);
    }
  };

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        p: 2,
      }}
    >
      <Paper
        component="form"
        onSubmit={submit}
        elevation={3}
        sx={{
          width: "100%",
          maxWidth: 360,
          p: 4,
          display: "flex",
          flexDirection: "column",
          gap: 2,
        }}
      >
        <Box
          component="img"
          src={logoURL}
          alt="File Browser"
          sx={{ height: 64, alignSelf: "center" }}
        />
        <Typography variant="h5" component="h1" align="center">
          {name}
        </Typography>
        {reason !== null && i18n.exists(reasonKey) && (
          <Alert severity="info">{t(reasonKey)}</Alert>
        )}
        {error !== "" && <Alert severity="error">{error}</Alert>}
        <TextField
          autoFocus
          label={t("login.username")}
          autoCapitalize="off"
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <TextField
          type="password"
          label={t("login.password")}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button
          type="submit"
          variant="contained"
          size="large"
          disabled={submitting}
        >
          {t("login.submit")}
        </Button>
      </Paper>
    </Box>
  );
}
