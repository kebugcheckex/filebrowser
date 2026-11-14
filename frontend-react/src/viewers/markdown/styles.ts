import type { SxProps, Theme } from "@mui/material/styles";

const MONOSPACE =
  'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

/**
 * A rendered document, laid out roughly as GitHub shows a README, in the
 * theme's colors so that it follows the color scheme. The document itself
 * carries no styles: the sanitizer removes them.
 */
export const markdownStyles: SxProps<Theme> = (theme) => {
  const palette = (theme.vars ?? theme).palette;
  const subtle = palette.action.hover;
  return {
    maxWidth: 980,
    mx: "auto",
    px: { xs: 2, sm: 4 },
    py: 3,
    color: palette.text.primary,
    fontSize: "1rem",
    lineHeight: 1.6,
    overflowWrap: "break-word",
    "& > :first-child": { mt: 0 },
    "& > :last-child": { mb: 0 },
    "& p, & blockquote, & ul, & ol, & dl, & table, & pre, & details": {
      mt: 0,
      mb: 2,
    },
    "& h1, & h2, & h3, & h4, & h5, & h6": {
      mt: 3,
      mb: 2,
      fontWeight: 600,
      lineHeight: 1.25,
    },
    "& h1, & h2": {
      pb: "0.3em",
      borderBottom: `1px solid ${palette.divider}`,
    },
    "& h1": { fontSize: "2em" },
    "& h2": { fontSize: "1.5em" },
    "& h3": { fontSize: "1.25em" },
    "& h4": { fontSize: "1em" },
    "& h5": { fontSize: "0.875em" },
    "& h6": { fontSize: "0.85em", color: palette.text.secondary },
    "& a": { color: palette.primary.main },
    "& a:not([href])": { color: "inherit" },
    "& ul, & ol": { pl: "2em" },
    "& li + li": { mt: "0.25em" },
    "& li > p": { mt: 2 },
    "& li:has(> input[type=checkbox])": { listStyle: "none" },
    "& li > input[type=checkbox]": { m: "0 0.4em 0.2em -1.4em" },
    "& blockquote": {
      mx: 0,
      px: "1em",
      color: palette.text.secondary,
      borderLeft: `0.25em solid ${palette.divider}`,
    },
    "& hr": {
      height: "0.25em",
      my: 3,
      p: 0,
      border: 0,
      bgcolor: palette.divider,
    },
    "& code, & kbd, & samp, & pre": {
      fontFamily: MONOSPACE,
      fontSize: "0.85em",
    },
    "& :not(pre) > code": {
      px: "0.4em",
      py: "0.2em",
      borderRadius: 1,
      bgcolor: subtle,
    },
    "& kbd": {
      px: "0.4em",
      border: `1px solid ${palette.divider}`,
      borderRadius: 1,
      bgcolor: subtle,
    },
    "& pre": {
      p: 2,
      overflow: "auto",
      lineHeight: 1.45,
      borderRadius: 1,
      bgcolor: subtle,
    },
    "& pre > code": { fontSize: "inherit" },
    // Wide tables scroll on their own, as on GitHub.
    "& table": {
      display: "block",
      width: "max-content",
      maxWidth: "100%",
      overflow: "auto",
      borderSpacing: 0,
      borderCollapse: "collapse",
    },
    "& th, & td": {
      px: 1.5,
      py: 0.75,
      border: `1px solid ${palette.divider}`,
    },
    "& th": { fontWeight: 600 },
    "& tr:nth-of-type(2n) td": { bgcolor: subtle },
    "& img, & video": {
      maxWidth: "100%",
      boxSizing: "content-box",
    },
    // A source from another site that was left out.
    "& img[data-blocked]": {
      display: "inline-block",
      minWidth: "1em",
      minHeight: "1em",
      outline: `1px dashed ${palette.divider}`,
    },
    "& details > summary": { cursor: "pointer" },
    "& dt": { fontWeight: 600 },
    "& dd": { ml: 2 },
    // KaTeX's MathML. The TeX source rides along in an <annotation>.
    "& math": { fontFamily: "math", fontSize: "1.1em" },
    "& math[display=block]": {
      display: "block math",
      overflowX: "auto",
      overflowY: "hidden",
      my: 2,
    },
    "& annotation": { display: "none" },
  };
};
