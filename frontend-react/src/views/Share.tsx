import { useEffect, useRef, useState, type FormEvent } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import ContentPasteIcon from "@mui/icons-material/ContentPaste";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { pub as api } from "@/api";
import type { ArchiveFormat } from "@/api/files";
import type { ShareAccess } from "@/api/pub";
import { StatusError } from "@/api/utils";
import DownloadDialog from "@/components/files/DownloadDialog";
import FilesLoading from "@/components/files/FilesLoading";
import FilesToolbar, {
  ActionSlotProvider,
} from "@/components/files/FilesToolbar";
import { belowToolbar } from "@/components/stickyOffsets";
import { showError } from "@/stores/notifications";
import { name } from "@/utils/constants";
import { copyLink } from "@/utils/copyLink";
import ErrorPage from "@/views/ErrorPage";
import ListingActions, { type Action } from "@/views/files/ListingActions";
import ShareInfo from "@/views/share/ShareInfo";
import ShareListing from "@/views/share/ShareListing";
import FileViewer from "@/viewers/FileViewer";
import { findViewer } from "@/viewers/select";
import { sharedFile } from "@/viewers/sources";
import { useFillHeight } from "@/viewers/useFillHeight";

interface Loaded {
  /** The location the result belongs to. */
  path: string;
  req: Resource | null;
  error: Error | null;
  /** The password the request was sent with. */
  password: string;
  /** Counts the loads, so each one starts with nothing selected. */
  id: number;
}

/**
 * The public share browser at /share/<hash>/..., like views/Share.vue. It
 * needs no session: it reads only /api/public/share, downloads from
 * /api/public/dl and /api/public/view, and asks for the share's password when
 * the server answers 401.
 */
export default function Share() {
  const { t } = useTranslation();
  const { pathname, key } = useLocation();
  const hash = pathname.split("/")[2] ?? "";
  // The password is kept while the user moves around the share, and every
  // submit sends it again, even when it is the same.
  const [password, setPassword] = useState({ value: "", attempt: 0 });
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const loads = useRef(0);
  const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const sent = password.value;
    api.fetch(pathname, sent, controller.signal).then(
      (req) =>
        setLoaded({
          path: pathname,
          req,
          error: null,
          password: sent,
          id: ++loads.current,
        }),
      (error: unknown) => {
        if (error instanceof StatusError && error.is_canceled) return;
        setLoaded({
          path: pathname,
          req: null,
          error: error instanceof Error ? error : new Error(String(error)),
          password: sent,
          id: ++loads.current,
        });
      }
    );
    return () => controller.abort();
  }, [pathname, key, password]);

  const current = loaded?.path === pathname ? loaded : null;
  const req = current?.req ?? null;

  useEffect(() => {
    if (req !== null) {
      document.title = `${req.name} - ${t("buttons.share")} - ${name}`;
    }
  }, [req, t]);

  let content;
  if (current === null) {
    content = <FilesLoading />;
  } else if (req === null) {
    const status =
      current.error instanceof StatusError ? current.error.status : undefined;
    content =
      status === 401 ? (
        <PasswordDialog
          wrong={current.password !== ""}
          onSubmit={(value) =>
            setPassword((old) => ({ value, attempt: old.attempt + 1 }))
          }
        />
      ) : (
        <ErrorPage errorCode={status} />
      );
  } else {
    content = (
      <ShareContent
        key={current.id}
        req={req}
        access={{ hash, token: req.token }}
      />
    );
  }

  return (
    <ActionSlotProvider value={actionSlot}>
      <FilesToolbar slotRef={setActionSlot} base={`/share/${hash}`} />
      {content}
    </ActionSlotProvider>
  );
}

function ShareContent({ req, access }: { req: Resource; access: ShareAccess }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<number[]>([]);
  const [prompt, setPrompt] = useState<"download" | null>(null);

  if (!req.isDir) {
    if (findViewer(req) === null) {
      return (
        <Container maxWidth="sm" sx={{ py: 4 }}>
          <ShareInfo req={req} access={access} />
        </Container>
      );
    }
    return <SharedFile req={req} access={access} />;
  }

  const selectedItems = selected.map((index) => req.items[index]);
  const single = selectedItems.length === 1 ? selectedItems[0] : undefined;
  const singleFile = single !== undefined && !single.isDir ? single : undefined;

  const download = () => {
    if (singleFile !== undefined) {
      api.download(access, singleFile.path, singleFile.name).catch(showError);
    } else {
      setPrompt("download");
    }
  };

  const downloadArchive = (format: ArchiveFormat) => {
    setPrompt(null);
    api.downloadArchive(
      format,
      access,
      ...selectedItems.map((item) => item.path)
    );
  };

  const actions: Action[] = [];
  if (selected.length > 0) {
    actions.push({
      id: "download",
      label: t("buttons.download"),
      icon: <FileDownloadIcon />,
      run: download,
    });
  }
  if (singleFile !== undefined) {
    actions.push({
      id: "copyDownloadLink",
      label: t("buttons.copyDownloadLinkToClipboard"),
      icon: <ContentPasteIcon />,
      run: () => void copyLink(api.getDownloadURL(access, singleFile.path)),
    });
  }

  return (
    <>
      <ListingActions actions={actions} />
      <Box
        sx={{
          display: "flex",
          flexDirection: { xs: "column", md: "row" },
          alignItems: { md: "flex-start" },
          gap: 2,
          p: 2,
        }}
      >
        <Box
          sx={{
            width: { md: 320 },
            flexShrink: 0,
            position: { md: "sticky" },
            top: { md: `calc(${belowToolbar} + 16px)` },
          }}
        >
          <ShareInfo req={req} access={access} selected={single} />
        </Box>
        <Paper
          variant="outlined"
          sx={{ flex: 1, minWidth: 0, overflow: "clip" }}
        >
          <ShareListing req={req} selected={selected} onSelect={setSelected} />
        </Paper>
      </Box>
      {prompt === "download" && (
        <DownloadDialog
          onPick={downloadArchive}
          onCancel={() => setPrompt(null)}
        />
      )}
    </>
  );
}

/**
 * A shared file the registry has a viewer for: the viewer beside the share
 * box, over the public download and view handlers.
 */
function SharedFile({ req, access }: { req: Resource; access: ShareAccess }) {
  const { target: stageRef, height: stageHeight } =
    useFillHeight<HTMLDivElement>();

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: { xs: "column", md: "row" },
        alignItems: { md: "flex-start" },
        gap: 2,
        p: 2,
      }}
    >
      <Box
        sx={{
          width: { md: 320 },
          flexShrink: 0,
          order: { xs: 1, md: 0 },
          position: { md: "sticky" },
          top: { md: `calc(${belowToolbar} + 16px)` },
        }}
      >
        <ShareInfo req={req} access={access} />
      </Box>
      <Box
        ref={stageRef}
        sx={{ flex: 1, minWidth: 0, display: "flex", height: stageHeight }}
      >
        <FileViewer
          key={req.path}
          file={sharedFile(access, req)}
          canView
          onDownload={() =>
            void api.download(access, req.path, req.name).catch(showError)
          }
        />
      </Box>
    </Box>
  );
}

/** Asks for the password of a protected share. It cannot be dismissed. */
function PasswordDialog({
  wrong,
  onSubmit,
}: {
  wrong: boolean;
  onSubmit: (password: string) => void;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState("");

  return (
    <Dialog
      open
      fullWidth
      maxWidth="xs"
      slotProps={{
        paper: {
          component: "form",
          onSubmit: (event: FormEvent) => {
            event.preventDefault();
            onSubmit(value);
          },
        },
      }}
    >
      <DialogTitle>{t("login.password")}</DialogTitle>
      <DialogContent>
        {wrong && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {t("login.wrongCredentials")}
          </Alert>
        )}
        <TextField
          autoFocus
          fullWidth
          size="small"
          type="password"
          label={t("login.password")}
          autoComplete="current-password"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          sx={{ mt: 1 }}
        />
      </DialogContent>
      <DialogActions>
        <Button type="submit" variant="contained">
          {t("buttons.submit")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
