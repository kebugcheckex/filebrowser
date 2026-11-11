import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import FolderIcon from "@mui/icons-material/Folder";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import InsertPhotoIcon from "@mui/icons-material/InsertPhoto";
import MovieIcon from "@mui/icons-material/Movie";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
import StopCircleIcon from "@mui/icons-material/StopCircle";
import VolumeUpIcon from "@mui/icons-material/VolumeUp";
import { useTranslation } from "react-i18next";
import { Link as RouterLink } from "react-router";
import { search } from "@/api";
import type { SearchResult } from "@/api/search";
import { showError } from "@/stores/notifications";

/** Results render in pages of this many, like resultsCount in Search.vue. */
export const RESULTS_PAGE = 50;

/** How long results gather before they render, so a fast stream batches. */
const FLUSH_DELAY = 100;

// The type shortcuts of Search.vue. The keys are what http/search.go reads
// after "type:".
const types = [
  { type: "image", label: "search.images", Icon: InsertPhotoIcon },
  { type: "audio", label: "search.music", Icon: VolumeUpIcon },
  { type: "video", label: "search.video", Icon: MovieIcon },
  { type: "pdf", label: "search.pdf", Icon: PictureAsPdfIcon },
];

interface Run {
  controller: AbortController;
  /** Whether results that arrived before an abort still show. */
  keep: boolean;
}

/**
 * Searches below the folder `base` (a `/files/...` URL), like Search.vue.
 * Enter starts a search, results stream in, and any edit of the query drops
 * them. While a search runs, Escape and the back button stop it and keep the
 * results so far; otherwise they close the dialog. A result opens its file or
 * folder.
 */
export default function SearchDialog({
  base,
  onClose,
}: {
  base: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down("sm"));
  const [prompt, setPrompt] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [ongoing, setOngoing] = useState(false);
  const [done, setDone] = useState(false);
  const [limit, setLimit] = useState(() =>
    typeof IntersectionObserver === "undefined" ? Infinity : RESULTS_PAGE
  );
  const run = useRef<Run | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [content, setContent] = useState<HTMLElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const cancel = (keep: boolean) => {
    const current = run.current;
    if (current === null) return;
    current.keep = keep;
    run.current = null;
    current.controller.abort();
    setOngoing(false);
  };

  // Closing the dialog, or leaving the folder, stops the search.
  useEffect(() => () => cancel(false), []);

  const reset = () => {
    cancel(false);
    setResults([]);
    setDone(false);
    setLimit((value) => (value === Infinity ? value : RESULTS_PAGE));
  };

  const changePrompt = (value: string) => {
    setPrompt(value);
    reset();
  };

  const submit = async () => {
    const query = prompt.trim();
    if (query === "") return;
    reset();

    const current: Run = { controller: new AbortController(), keep: true };
    run.current = current;
    setOngoing(true);

    let pending: SearchResult[] = [];
    let timer: number | undefined;
    const flush = () => {
      window.clearTimeout(timer);
      timer = undefined;
      const batch = pending;
      pending = [];
      if (batch.length > 0 && (run.current === current || current.keep)) {
        setResults((value) => value.concat(batch));
      }
    };

    try {
      await search(base, query, current.controller.signal, (item) => {
        pending.push(item);
        timer ??= window.setTimeout(flush, FLUSH_DELAY);
      });
      if (run.current === current) setDone(true);
    } catch (error) {
      if (run.current === current) showError(error);
    } finally {
      flush();
      if (run.current === current) {
        run.current = null;
        setOngoing(false);
      }
    }
  };

  const close = () => {
    if (ongoing) {
      cancel(true);
    } else {
      onClose();
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void submit();
    }
  };

  const pickType = (type: string) => {
    changePrompt(`type:${type} `);
    input.current?.focus();
  };

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (sentinel === null || content === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLimit((value) => value + RESULTS_PAGE);
        }
      },
      { root: content, rootMargin: "100% 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [content, limit, results.length]);

  let text = "";
  if (!ongoing && results.length === 0) {
    if (prompt.trim() === "") text = t("search.typeToSearch");
    else if (done) text = t("search.noResults");
    else text = t("search.pressToSearch");
  }
  const closeLabel = ongoing ? t("buttons.stopSearch") : t("buttons.close");

  return (
    <Dialog
      open
      onClose={close}
      fullWidth
      maxWidth="md"
      fullScreen={phone}
      slotProps={{
        paper: {
          sx: phone ? {} : { alignSelf: "flex-start", height: "70vh" },
        },
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, p: 1 }}>
        <Tooltip title={closeLabel}>
          <IconButton aria-label={closeLabel} onClick={close}>
            {ongoing ? <StopCircleIcon /> : <ArrowBackIcon />}
          </IconButton>
        </Tooltip>
        <InputBase
          inputRef={input}
          autoFocus
          fullWidth
          value={prompt}
          placeholder={t("search.search")}
          onChange={(event) => changePrompt(event.target.value)}
          onKeyDown={onKeyDown}
          inputProps={{ "aria-label": t("search.search") }}
        />
        {ongoing && <CircularProgress size={20} aria-hidden />}
        {results.length > 0 && (
          <Typography
            role="status"
            color="text.secondary"
            sx={{ px: 1, whiteSpace: "nowrap" }}
          >
            {results.length}
          </Typography>
        )}
      </Box>
      <Divider />
      <DialogContent ref={setContent} sx={{ p: 0 }}>
        {text !== "" && (
          <Typography color="text.secondary" sx={{ p: 2 }}>
            {text}
          </Typography>
        )}
        {prompt === "" && results.length === 0 && (
          <Box sx={{ px: 2, pb: 2 }}>
            <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
              {t("search.types")}
            </Typography>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))",
                gap: 1,
              }}
            >
              {types.map(({ type, label, Icon }) => (
                <Button
                  key={type}
                  variant="outlined"
                  onClick={() => pickType(type)}
                  sx={{ flexDirection: "column", gap: 1, py: 2 }}
                >
                  <Icon fontSize="large" />
                  {t(label)}
                </Button>
              ))}
            </Box>
          </Box>
        )}
        {results.length > 0 && (
          <List dense aria-label={t("buttons.search")}>
            {results.slice(0, limit).map((item) => (
              <ListItemButton
                key={item.url}
                component={RouterLink}
                to={item.url}
                onClick={onClose}
              >
                <ListItemIcon>
                  {item.dir ? (
                    <FolderIcon color="primary" />
                  ) : (
                    <InsertDriveFileIcon />
                  )}
                </ListItemIcon>
                <ListItemText
                  primary={`./${item.path}`}
                  slotProps={{ primary: { sx: { wordBreak: "break-all" } } }}
                />
              </ListItemButton>
            ))}
          </List>
        )}
        {limit < results.length && <div ref={sentinelRef} />}
      </DialogContent>
    </Dialog>
  );
}
