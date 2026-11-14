import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type TouchEvent,
} from "react";
import { useHref, useLocation, useNavigate } from "react-router";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useColorScheme } from "@mui/material/styles";
import CodeIcon from "@mui/icons-material/Code";
import WrapTextIcon from "@mui/icons-material/WrapText";
import { useTranslation } from "react-i18next";
import FilesLoading from "@/components/files/FilesLoading";
import { useAuthStore } from "@/stores/auth";
import { loadText } from "@/viewers/text/load";
import { loadWrap, saveWrap } from "@/viewers/text/wrap";
import type { ViewerProps } from "@/viewers/types";
import {
  findFragment,
  parseMarkdown,
  ROUTE_ATTRIBUTE,
  sanitize,
} from "./render";
import { markdownStyles } from "./styles";

// The source in Ace, the text viewer's editor, loaded when it is asked for.
const TextEditor = lazy(() => import("@/viewers/text/TextEditor"));
// A file too large to render shows in the text viewer instead.
const TextViewer = lazy(() => import("@/viewers/text/TextViewer"));

/**
 * The largest file that is rendered; a larger one shows as text. Parsing and
 * sanitizing hold the main thread: a dense 1 MiB document takes about 3 s in
 * Chromium, nearly all of it in DOMPurify.
 */
export const RENDER_LIMIT = 1024 * 1024;

/**
 * Markdown rendered as GitHub does, with math, and the source on demand.
 * Relative images load next to the file and relative links open in the app;
 * see `sanitize` for what the document may do.
 */
export default function MarkdownViewer(props: ViewerProps) {
  if (props.file.resource.size > RENDER_LIMIT) {
    return <TextViewer {...props} />;
  }
  return <RenderedMarkdown {...props} />;
}

function RenderedMarkdown({ file, onFail }: ViewerProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const rootHref = useHref("/");
  const [source, setSource] = useState<string | null>(null);
  const [parsed, setParsed] = useState<string | null>(null);
  const [external, setExternal] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [wrap, setWrap] = useState(loadWrap);
  const { mode, systemMode } = useColorScheme();
  const dark = (mode === "system" ? systemMode : mode) === "dark";
  const userTheme = useAuthStore((state) => state.user?.aceEditorTheme);
  const contentRef = useRef<HTMLDivElement>(null);

  // The page builds a new ViewerFile on every render; the content is the
  // same for as long as the inline URL is.
  const fileRef = useRef(file);
  useEffect(() => {
    fileRef.current = file;
  });

  useEffect(() => {
    const controller = new AbortController();
    loadText(fileRef.current, controller.signal)
      .then(async (loaded) => {
        // Over the server's text limit, which RENDER_LIMIT is well below.
        if (loaded.kind !== "whole") throw new Error("file too large");
        const html = await parseMarkdown(loaded.text);
        if (controller.signal.aborted) return;
        setSource(loaded.text);
        setParsed(html);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) onFail(error);
      });
    return () => controller.abort();
  }, [file.inlineURL, onFail]);

  const { inlineURL, page } = file;
  const pageURL = page?.url;
  const pageRoot = page?.root;
  const sanitized = useMemo(() => {
    if (parsed === null) return null;
    const base = rootHref.replace(/\/$/, "");
    return sanitize(parsed, {
      inlineURL,
      page:
        pageURL === undefined || pageRoot === undefined
          ? undefined
          : { url: pageURL, root: pageRoot },
      href: (route) => base + route,
      external,
    });
  }, [parsed, inlineURL, pageURL, pageRoot, rootHref, external]);

  const scrollTo = useCallback((fragment: string) => {
    const container = contentRef.current;
    if (container === null) return false;
    const target = findFragment(container, fragment);
    target?.scrollIntoView();
    return target !== null;
  }, []);

  // A link from another document can point into this one.
  const hash = location.hash;
  useEffect(() => {
    if (sanitized !== null && !showSource && hash.length > 1) {
      scrollTo(hash.slice(1));
    }
  }, [sanitized, showSource, hash, scrollTo]);

  if (source === null || sanitized === null) return <FilesLoading />;

  const onClick = (event: MouseEvent<HTMLElement>) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest("a");
    if (link === null || !event.currentTarget.contains(link)) return;
    const href = link.getAttribute("href") ?? "";
    if (href.startsWith("#")) {
      event.preventDefault();
      scrollTo(href.slice(1));
      return;
    }
    const route = link.getAttribute(ROUTE_ATTRIBUTE);
    if (
      route === null ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    void navigate(route);
  };

  // A wide table, code block, or formula scrolls sideways under the finger,
  // so a swipe there does not move to the next file.
  const keepTouches = (event: TouchEvent<HTMLElement>) => {
    let element = event.target instanceof Element ? event.target : null;
    while (element !== null) {
      if (element.scrollWidth > element.clientWidth + 1) {
        event.stopPropagation();
        return;
      }
      if (element === event.currentTarget) return;
      element = element.parentElement;
    }
  };

  const toggleWrap = () => {
    setWrap(!wrap);
    saveWrap(!wrap);
  };

  return (
    <Box
      sx={{
        alignSelf: "stretch",
        width: "100%",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          px: 1,
          minHeight: 40,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            alignItems: "center",
            gap: 1,
          }}
        >
          {!showSource && sanitized.blocked > 0 && (
            <>
              <Typography variant="body2" color="text.secondary" noWrap>
                {t("markdown.externalBlocked")}
              </Typography>
              <Button
                size="small"
                onClick={() => setExternal(true)}
                sx={{ flexShrink: 0 }}
              >
                {t("markdown.loadExternal")}
              </Button>
            </>
          )}
        </Box>
        {showSource && (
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
        )}
        <Tooltip title={t("markdown.source")}>
          <IconButton
            size="small"
            aria-label={t("markdown.source")}
            aria-pressed={showSource}
            color={showSource ? "primary" : "default"}
            onClick={() => setShowSource(!showSource)}
          >
            <CodeIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      {showSource ? (
        <Suspense fallback={<FilesLoading />}>
          <TextEditor
            name={file.resource.name}
            loaded={{ kind: "whole", text: source }}
            omittedText=""
            wrap={wrap}
            dark={dark}
            userTheme={userTheme}
          />
        </Suspense>
      ) : (
        <Box
          onTouchStart={keepTouches}
          onTouchEnd={keepTouches}
          sx={{ flex: 1, minHeight: 0, overflow: "auto" }}
        >
          <Box
            ref={contentRef}
            data-testid="markdown"
            onClick={onClick}
            sx={markdownStyles}
            dangerouslySetInnerHTML={{ __html: sanitized.html }}
          />
        </Box>
      )}
    </Box>
  );
}
