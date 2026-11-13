import { useEffect, useRef } from "react";
import Box from "@mui/material/Box";
import { createEditor, modeFor, themeFor, type ReadOnlyEditor } from "./ace";
import type { LoadedText } from "./load";

/**
 * The Ace part of the text viewer, a chunk of its own with Ace in it. The
 * editor is made once for the content; the wrap and the theme change on it.
 */
export default function TextEditor({
  name,
  loaded,
  omittedText,
  wrap,
  dark,
  userTheme,
}: {
  /** The file name, which picks the mode. */
  name: string;
  loaded: LoadedText;
  /** The line that stands for the bytes left out between the two ends. */
  omittedText: string;
  wrap: boolean;
  dark: boolean;
  userTheme: string | undefined;
}) {
  const element = useRef<HTMLDivElement>(null);
  const editor = useRef<ReadOnlyEditor | null>(null);
  const theme = themeFor(userTheme, dark);

  // The latest options, for the editor that the content makes.
  const options = useRef({ wrap, theme, omittedText });
  useEffect(() => {
    options.current = { wrap, theme, omittedText };
  });

  useEffect(() => {
    if (element.current === null) return;
    const { wrap, theme, omittedText } = options.current;
    let text: string;
    let blankFrom: number | undefined;
    if (loaded.kind === "whole") {
      text = loaded.text;
    } else {
      const head = loaded.head.endsWith("\n")
        ? loaded.head
        : loaded.head + "\n";
      // The omitted line and the tail have no line numbers, which are not
      // known without reading the middle.
      blankFrom = head.split("\n").length - 1;
      text = `${head}${omittedText}\n${loaded.tail}`;
    }
    const instance = createEditor(element.current, {
      text,
      mode: modeFor(name),
      theme,
      wrap,
      blankFrom,
    });
    editor.current = instance;
    return () => {
      editor.current = null;
      instance.destroy();
    };
  }, [loaded, name]);

  useEffect(() => editor.current?.setWrap(wrap), [wrap]);
  useEffect(() => editor.current?.setTheme(theme), [theme]);

  return (
    <Box
      ref={element}
      data-testid="text-editor"
      sx={{ flex: 1, minHeight: 0, width: "100%" }}
    />
  );
}
