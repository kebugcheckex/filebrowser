import { useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import { useColorScheme } from "@mui/material/styles";
import CloseIcon from "@mui/icons-material/Close";
import SaveIcon from "@mui/icons-material/Save";
import WrapTextIcon from "@mui/icons-material/WrapText";
import { useTranslation } from "react-i18next";
import { files as api } from "@/api";
import FilesLoading from "@/components/files/FilesLoading";
import { useAuthStore } from "@/stores/auth";
import { showError } from "@/stores/notifications";
import {
  createWritableEditor,
  modeFor,
  themeFor,
  type WritableEditor,
} from "@/viewers/text/ace";
import {
  BinaryContentError,
  loadEditableText,
  NotUtf8Error,
} from "@/viewers/text/load";
import { loadWrap, saveWrap } from "@/viewers/text/wrap";
import type { ViewerFile } from "@/viewers/types";
import ListingActions from "@/views/files/ListingActions";

/**
 * A text file in a writable Ace editor, in place of its viewer on the file
 * page, like Editor.vue: Save and Ctrl+S write it back with PUT, and leaving
 * with changes that are not saved, by the close button, another page of the
 * app or the browser, asks first. A chunk of its own, with Ace in it.
 */
export default function FileEditor({
  file,
  url,
  onClose,
  onSaved,
}: {
  file: ViewerFile;
  /** The file's `/files/...` URL, which the save goes to. */
  url: string;
  /** Goes back to the viewer. */
  onClose: () => void;
  /** Tells the page that the file changed on the server. */
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const element = useRef<HTMLDivElement>(null);
  const editor = useRef<WritableEditor | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [wrap, setWrap] = useState(loadWrap);
  const { mode, systemMode } = useColorScheme();
  const dark = (mode === "system" ? systemMode : mode) === "dark";
  const userTheme = useAuthStore((state) => state.user?.aceEditorTheme);
  const theme = themeFor(userTheme, dark);
  const name = file.resource.name;

  // The page builds a new ViewerFile and new callbacks on every render.
  const latest = useRef({ file, onClose, wrap, theme });
  useEffect(() => {
    latest.current = { file, onClose, wrap, theme };
  });

  useEffect(() => {
    const controller = new AbortController();
    loadEditableText(latest.current.file, controller.signal).then(
      (loaded) => {
        if (!controller.signal.aborted) setText(loaded);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        showError(
          error instanceof NotUtf8Error || error instanceof BinaryContentError
            ? t("text.notEditable")
            : error
        );
        latest.current.onClose();
      }
    );
    return () => controller.abort();
  }, [file.inlineURL, t]);

  /** Writes the text back. Resolves whether it was saved. */
  const save = async (): Promise<boolean> => {
    const instance = editor.current;
    if (instance === null || savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    // What is typed while the request is out stays a change to save.
    const revision = instance.getRevision();
    try {
      await api.put(url, instance.getValue());
      instance.markClean(revision);
      onSaved();
      return true;
    } catch (error) {
      showError(error);
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });

  useEffect(() => {
    if (element.current === null || text === null) return;
    const { wrap, theme } = latest.current;
    const instance = createWritableEditor(element.current, {
      text,
      mode: modeFor(name),
      theme,
      wrap,
      onDirty: setDirty,
      onSave: () => void saveRef.current(),
    });
    editor.current = instance;
    instance.focus();
    return () => {
      editor.current = null;
      instance.destroy();
    };
  }, [text, name]);

  useEffect(() => editor.current?.setWrap(wrap), [wrap]);
  useEffect(() => editor.current?.setTheme(theme), [theme]);

  // Ctrl+S with the focus outside Ace, which takes it itself inside.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== "s"
      ) {
        return;
      }
      event.preventDefault();
      void saveRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // Another page of the app. A navigation to this same location is the page
  // reloading the file after a save, which has nothing to lose.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search)
  );
  const blocked = blocker.state === "blocked";

  const close = () => {
    if (dirty) setConfirmClose(true);
    else onClose();
  };

  const leave = () => {
    setConfirmClose(false);
    if (blocked) blocker.proceed();
    else onClose();
  };

  const stay = () => {
    setConfirmClose(false);
    if (blocked) blocker.reset();
  };

  const saveAndLeave = async () => {
    if (await saveRef.current()) leave();
  };

  const toggleWrap = () => {
    setWrap(!wrap);
    saveWrap(!wrap);
  };

  return (
    <Box
      sx={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <ListingActions
        actions={[]}
        pinned={
          <>
            <Tooltip title={t("buttons.save")}>
              {/* A disabled button fires no events for the tooltip. */}
              <span>
                <IconButton
                  aria-label={t("buttons.save")}
                  disabled={!dirty || saving}
                  onClick={() => void save()}
                >
                  <SaveIcon />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title={t("buttons.close")}>
              <IconButton aria-label={t("buttons.close")} onClick={close}>
                <CloseIcon />
              </IconButton>
            </Tooltip>
          </>
        }
      />
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-end",
          gap: 1,
          px: 1,
          minHeight: 40,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Tooltip title={t("text.wrap")}>
          <IconButton
            size="small"
            aria-label={t("text.wrap")}
            aria-pressed={wrap}
            color={wrap ? "primary" : "default"}
            onClick={toggleWrap}
          >
            <WrapTextIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      {text === null ? (
        <FilesLoading />
      ) : (
        <Box
          ref={element}
          data-testid="text-editor"
          sx={{ flex: 1, minHeight: 0, width: "100%" }}
        />
      )}
      <Dialog
        open={confirmClose || blocked}
        onClose={stay}
        fullWidth
        maxWidth="xs"
      >
        <DialogContent>
          <DialogContentText>
            {t("prompts.discardEditorChanges")}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={stay}>{t("buttons.cancel")}</Button>
          <Button color="error" onClick={leave}>
            {t("buttons.discardChanges")}
          </Button>
          <Button
            variant="contained"
            disabled={saving}
            onClick={() => void saveAndLeave()}
            autoFocus
          >
            {t("buttons.saveChanges")}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
