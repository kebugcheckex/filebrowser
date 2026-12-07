import ace, { type Ace } from "ace-builds";
import { getModeForPath } from "ace-builds/src-noconflict/ext-modelist";
import { themesByName } from "ace-builds/src-noconflict/ext-themelist";

/**
 * Ace with its modes, themes, and search box bundled as lazy chunks of their
 * own, registered with setModuleLoader, so it never loads a script from a
 * base path or a CDN (Editor.vue loads them from jsDelivr).
 *
 * The modes are a selection: all 199 of them would add about 7 MB to the
 * binary, PHP alone 500 KB. A file whose mode is not here shows as plain
 * text; adding one is a line below.
 */
const modes: Record<string, () => Promise<unknown>> = {
  apache_conf: () => import("ace-builds/src-noconflict/mode-apache_conf"),
  batchfile: () => import("ace-builds/src-noconflict/mode-batchfile"),
  c_cpp: () => import("ace-builds/src-noconflict/mode-c_cpp"),
  clojure: () => import("ace-builds/src-noconflict/mode-clojure"),
  csharp: () => import("ace-builds/src-noconflict/mode-csharp"),
  css: () => import("ace-builds/src-noconflict/mode-css"),
  csv: () => import("ace-builds/src-noconflict/mode-csv"),
  dart: () => import("ace-builds/src-noconflict/mode-dart"),
  diff: () => import("ace-builds/src-noconflict/mode-diff"),
  dockerfile: () => import("ace-builds/src-noconflict/mode-dockerfile"),
  elixir: () => import("ace-builds/src-noconflict/mode-elixir"),
  erlang: () => import("ace-builds/src-noconflict/mode-erlang"),
  fsharp: () => import("ace-builds/src-noconflict/mode-fsharp"),
  gitignore: () => import("ace-builds/src-noconflict/mode-gitignore"),
  golang: () => import("ace-builds/src-noconflict/mode-golang"),
  graphqlschema: () => import("ace-builds/src-noconflict/mode-graphqlschema"),
  groovy: () => import("ace-builds/src-noconflict/mode-groovy"),
  haskell: () => import("ace-builds/src-noconflict/mode-haskell"),
  html: () => import("ace-builds/src-noconflict/mode-html"),
  ini: () => import("ace-builds/src-noconflict/mode-ini"),
  java: () => import("ace-builds/src-noconflict/mode-java"),
  javascript: () => import("ace-builds/src-noconflict/mode-javascript"),
  json: () => import("ace-builds/src-noconflict/mode-json"),
  json5: () => import("ace-builds/src-noconflict/mode-json5"),
  jsx: () => import("ace-builds/src-noconflict/mode-jsx"),
  julia: () => import("ace-builds/src-noconflict/mode-julia"),
  kotlin: () => import("ace-builds/src-noconflict/mode-kotlin"),
  latex: () => import("ace-builds/src-noconflict/mode-latex"),
  less: () => import("ace-builds/src-noconflict/mode-less"),
  lisp: () => import("ace-builds/src-noconflict/mode-lisp"),
  lua: () => import("ace-builds/src-noconflict/mode-lua"),
  makefile: () => import("ace-builds/src-noconflict/mode-makefile"),
  markdown: () => import("ace-builds/src-noconflict/mode-markdown"),
  nginx: () => import("ace-builds/src-noconflict/mode-nginx"),
  nix: () => import("ace-builds/src-noconflict/mode-nix"),
  perl: () => import("ace-builds/src-noconflict/mode-perl"),
  powershell: () => import("ace-builds/src-noconflict/mode-powershell"),
  properties: () => import("ace-builds/src-noconflict/mode-properties"),
  protobuf: () => import("ace-builds/src-noconflict/mode-protobuf"),
  python: () => import("ace-builds/src-noconflict/mode-python"),
  r: () => import("ace-builds/src-noconflict/mode-r"),
  ruby: () => import("ace-builds/src-noconflict/mode-ruby"),
  rust: () => import("ace-builds/src-noconflict/mode-rust"),
  sass: () => import("ace-builds/src-noconflict/mode-sass"),
  scala: () => import("ace-builds/src-noconflict/mode-scala"),
  scss: () => import("ace-builds/src-noconflict/mode-scss"),
  sh: () => import("ace-builds/src-noconflict/mode-sh"),
  sql: () => import("ace-builds/src-noconflict/mode-sql"),
  swift: () => import("ace-builds/src-noconflict/mode-swift"),
  terraform: () => import("ace-builds/src-noconflict/mode-terraform"),
  toml: () => import("ace-builds/src-noconflict/mode-toml"),
  tsv: () => import("ace-builds/src-noconflict/mode-tsv"),
  tsx: () => import("ace-builds/src-noconflict/mode-tsx"),
  typescript: () => import("ace-builds/src-noconflict/mode-typescript"),
  xml: () => import("ace-builds/src-noconflict/mode-xml"),
  yaml: () => import("ace-builds/src-noconflict/mode-yaml"),
  zig: () => import("ace-builds/src-noconflict/mode-zig"),
};

// Every theme, for the user's aceEditorTheme setting. They are small.
const themes = import.meta.glob<unknown>(
  "/node_modules/ace-builds/src-noconflict/theme-*.js"
);

const themeLoader = (name: string) =>
  themes[`/node_modules/ace-builds/src-noconflict/theme-${name}.js`];

for (const [name, load] of Object.entries(modes)) {
  ace.config.setModuleLoader(`ace/mode/${name}`, load);
}
for (const name of Object.keys(themesByName)) {
  const load = themeLoader(name);
  if (load !== undefined) ace.config.setModuleLoader(`ace/theme/${name}`, load);
}
ace.config.setModuleLoader(
  "ace/ext/searchbox",
  () => import("ace-builds/src-noconflict/ext-searchbox")
);

/** The Ace mode for a file name, or plain text where it is not bundled. */
export function modeFor(name: string): string {
  const mode = getModeForPath(name);
  return mode.name in modes ? mode.mode : "ace/mode/text";
}

/**
 * The Ace theme: the user's aceEditorTheme where it names one, else one
 * that matches the color scheme, as getEditorTheme of the Vue UI does.
 */
export function themeFor(userTheme: string | undefined, dark: boolean): string {
  const name = (userTheme ?? "").replace(/^ace\/theme\//, "");
  if (name !== "" && themeLoader(name) !== undefined)
    return `ace/theme/${name}`;
  return dark ? "ace/theme/twilight" : "ace/theme/chrome";
}

// Commands that load an extension that is not bundled (the settings menu,
// the command palette, go to line, the error marker), or that change the
// mode. Find stays: its search box is bundled.
const unbundledCommands = [
  "showSettingsMenu",
  "goToNextError",
  "goToPreviousError",
  "gotoline",
  "openCommandPalette",
  "modeSelect",
];

export interface ReadOnlyEditor {
  setWrap(wrap: boolean): void;
  setTheme(theme: string): void;
  destroy(): void;
}

interface EditorOptions {
  text: string;
  mode: string;
  theme: string;
  wrap: boolean;
}

/** Ace in `element` with the options the viewer and the editor share. */
function makeEditor(
  element: HTMLElement,
  options: EditorOptions & { readOnly: boolean }
): Ace.Editor {
  const editor = ace.edit(element, {
    value: options.text,
    mode: options.mode,
    theme: options.theme,
    wrap: options.wrap,
    readOnly: options.readOnly,
    useWorker: false,
    showPrintMargin: false,
    highlightActiveLine: !options.readOnly,
    fontSize: 14,
    // The stage changes size with the window and the toolbar above.
    useResizeObserver: true,
  });
  for (const command of unbundledCommands) {
    editor.commands.removeCommand(command);
  }
  return editor;
}

/**
 * A read-only Ace editor in `element`. Rows from `blankFrom` on get no line
 * number, for the part of a file after the bytes that were left out.
 */
export function createEditor(
  element: HTMLElement,
  options: EditorOptions & { blankFrom?: number }
): ReadOnlyEditor {
  const editor = makeEditor(element, { ...options, readOnly: true });
  const { blankFrom } = options;
  if (blankFrom !== undefined) {
    editor.session.gutterRenderer = {
      getText: (_session: unknown, row: number) =>
        row < blankFrom ? String(row + 1) : "",
      getWidth: (
        _session: unknown,
        _last: number,
        config: { characterWidth: number }
      ) => String(blankFrom).length * config.characterWidth,
    };
  }
  return {
    setWrap: (wrap) => editor.setOption("wrap", wrap),
    setTheme: (theme) => editor.setTheme(theme),
    destroy: () => editor.destroy(),
  };
}

export interface WritableEditor extends ReadOnlyEditor {
  getValue(): string;
  /** A mark for the text as it is now, which markClean takes. */
  getRevision(): number;
  /** Takes the text at `revision` as the saved one. */
  markClean(revision: number): void;
  focus(): void;
}

/**
 * An Ace editor in `element` for changing a file. `onDirty` hears whether the
 * text differs from the saved one, after every change; undoing back to the
 * saved text makes it clean again. Ctrl+S or Cmd+S in it calls `onSave`.
 */
export function createWritableEditor(
  element: HTMLElement,
  options: EditorOptions & {
    onDirty: (dirty: boolean) => void;
    onSave: () => void;
  }
): WritableEditor {
  const editor = makeEditor(element, { ...options, readOnly: false });
  const undo = editor.session.getUndoManager();
  undo.markClean();
  // "input" comes after the undo manager has the change, unlike "change".
  editor.on("input", () => options.onDirty(!undo.isClean()));
  editor.commands.addCommand({
    name: "save",
    bindKey: { win: "Ctrl-S", mac: "Command-S" },
    exec: () => options.onSave(),
  });
  return {
    setWrap: (wrap) => editor.setOption("wrap", wrap),
    setTheme: (theme) => editor.setTheme(theme),
    destroy: () => editor.destroy(),
    getValue: () => editor.getValue(),
    getRevision: () => undo.getRevision(),
    markClean: (revision) => {
      undo.markClean(revision);
      options.onDirty(!undo.isClean());
    },
    focus: () => editor.focus(),
  };
}
