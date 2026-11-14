# Skins for the React UI

| | |
| --- | --- |
| Author | _unassigned_ |
| Date | 2026-11-14 |
| Status | Draft. Future work, not scheduled |
| Blocks | Nothing. See [Relation to the existing plan](#relation-to-the-existing-plan) |
| Module | `frontend-react/` |
| Audience | Engineers working in this fork |

## Overview

The React UI in `frontend-react/` has one look: Material UI defaults with the branding color as the primary color. This design lets a user pick between several visual styles, called **skins** here: the current Material look, one modeled on Windows File Explorer, and one modeled on macOS Finder.

The word "skin" is used because "theme" is taken twice already: the MUI theme object, and the `Branding.Theme` setting that selects light or dark.

A skin changes how the app looks. It does not change how the app behaves. Shortcuts, drag-and-drop, selection rules, and routes are the same in every skin.

The design keeps Material UI as the component library. A skin is made of three parts:

1. An MUI theme: colors, type, density, and per-component style overrides.
2. An icon set.
3. A few layout components for the frame around the content (the "shell") and for the listing rows and tiles.

Everything else (dialogs, viewers, settings pages, login) stays one implementation and takes its look from the theme.

## Relation to the existing plan

This is not an item of `docs/react-frontend-replacement.md` and does not change that plan. No item there waits for this work, and the cutover and the Vue deletion do not depend on it.

- **Product decision 4 of that document still holds.** "Material UI's components, theme, and defaults are the UI" describes the default skin, which stays the default.
- **Feature work continues as it does today.** New code keeps styling through `sx` with theme keys. That convention is already what this design needs, so nothing has to be done in advance.
- **The preference UI wants the settings pages** (item 10 of that plan). Until they exist, the choice is kept in `localStorage`. See [Choosing and storing the skin](#choosing-and-storing-the-skin).
- **Later starts cost more.** Every new file that imports icons directly or adds layout to `FileListing.tsx` adds to steps 2 and 3 of the [plan](#plan). The cost grows slowly, and it is not a reason to start early.

## Background

Measured at commit `809fde52`, excluding tests.

- **Theme.** `src/theme.ts` builds one theme with `cssVariables` and light and dark `colorSchemes`. `Branding.Color` sets `palette.primary.main`, and `Branding.Theme` picks the mode. `src/main.tsx` wraps the app in one `ThemeProvider`.
- **Styling.** 168 `sx` props in 36 of the 49 component files. There is no `styled()` call and no app stylesheet. One color is hard-coded: the white background behind the share QR code, which must stay white. The only CSS files are the ones shipped by viewer libraries (Video.js, pdf.js).
- **Components.** 45 distinct `@mui/material` components, imported in 43 files.
- **Icons.** 64 distinct `@mui/icons-material` icons, imported directly in 24 files. `components/files/FileIcon.tsx` maps resource types to eight of them.
- **Shell.** `views/Layout.tsx` (19 lines) stacks `HeaderBar` (84 lines, an `AppBar`) over the route. `components/files/FilesToolbar.tsx` (49 lines) holds the breadcrumbs and a slot that the current view fills with its buttons.
- **Listing.** `views/files/FileListing.tsx` is 1,029 lines. It holds the selection state, the actions, the keyboard handling, and the JSX of both the table view and the tile view. Some logic already lives in separate files (`selection.ts`, `keys.ts`, `sorting.ts`, `useFileDrop.ts`). `views/share/ShareListing.tsx` (205 lines) has its own copy of the table.
- **View mode.** `viewMode` is stored on the server as `list`, `mosaic`, or `mosaic gallery`, and the Vue UI reads the same value.
- **Constraints from the replacement plan.** Styling is Emotion runtime styles only, so a future `style-src 'unsafe-inline'` policy on the index document keeps working. No web fonts. No external requests.

## Goals and non-goals

**Goals**

- A user can switch between skins at runtime without a rebuild or a different binary.
- A skin changes colors, type, density, shapes, icons, and the arrangement of the shell.
- Skin and color scheme are independent. Every skin has a light and a dark variant, and the branding color keeps feeding `primary`.
- Adding a skin does not mean copying feature code. Behavior has one implementation.
- The default skin looks exactly as the app looks today.
- A user who never switches skins does not download the other skins.

**Non-goals**

- Matching the behavior of Explorer or Finder: shortcuts, drag-and-drop feedback, rename-in-place, context menu contents.
- Pixel-accurate copies. The skins are modeled on those file managers and do not ship their artwork, logos, or fonts.
- Skins loaded from outside the binary (user-supplied or downloaded skins).
- Bringing back the Vue UI's `custom.css` DOM contract.
- Skinning the Vue UI.

## Decision: stay on Material UI

The request allowed switching to Tailwind CSS with shadcn/ui or another library if MUI could not be customized far enough. It can, and switching would cost more than it gives.

- **MUI's theme reaches every component.** `createTheme` sets palette, typography, shape, spacing, and shadows. `components.<Name>.defaultProps`, `styleOverrides`, and `variants` restyle each slot of each component. The Material traits that give the look away can be switched off in the theme: the ripple (`MuiButtonBase.defaultProps.disableRipple`), elevation shadows, uppercase button labels, and the large corner radius.
- **The app is already written for it.** Styles go through `sx` with theme keys, so most of the app follows a new theme with no edits.
- **shadcn/ui themes less, not more.** Its theming is a set of CSS variables for colors and radius. A deeper change means editing each component's classes, once per skin, after rewriting 45 components in 43 files.
- **Tailwind conflicts with the Emotion-only rule.** Tailwind produces a linked stylesheet, which the replacement plan rules out for CSP reasons.
- **No library supplies the part that matters most.** What makes a window read as Explorer is its structure: command bar, address bar, navigation pane, details columns, status bar. For Finder it is the sidebar, the unified toolbar, and the path bar. That is application code with any library.

If one MUI component's DOM cannot be styled into a skin, wrap that one component behind an app-level component and give the skin its own implementation. Do not change the library for it.

### Alternatives considered

| Alternative | Why not |
| --- | --- |
| Tailwind CSS + shadcn/ui | See above: a rewrite, weaker theming, and a stylesheet the CSP rule excludes |
| One component library per skin (Fluent UI React for Explorer, and so on) | Every feature would be built once per skin. Bundle size and test surface multiply |
| CSS-only skins (a stylesheet per skin over fixed class names) | Needs a stable class-name contract, which the replacement plan dropped on purpose. Cannot move or add structure. Breaks the Emotion-only rule |
| Theme only, no layout components | Cheap, and it is step 5 of the plan. On its own it gives Material layout in Explorer colors, which does not read as Explorer |

## Proposed design

### The skin contract

```ts
// src/skins/types.ts
export interface Skin {
  id: SkinId;                               // "material" | "explorer" | "finder"
  label: string;                            // i18n key for the switcher
  theme(primary: string): ThemeOptions;     // light and dark colorSchemes inside
  icons: Partial<IconSet>;                  // missing entries fall back to Material
  shell: Partial<ShellComponents>;          // missing entries fall back to Material
}
```

`src/skins/index.ts` is the registry. It imports the Material skin statically and the others with `import()`. A `SkinProvider` above the router builds the MUI theme from the active skin and passes the icons and shell components down through context.

The three layers are independent. A skin that supplies only `theme` is valid, and that is how each new skin starts.

| Layer | Mechanism | Work needed |
| --- | --- | --- |
| Look of components | One MUI theme per skin | Small. A few literal sizes in `sx` become tokens |
| Icons | Registry read through a hook | Mechanical. 24 files stop importing icons directly |
| Structure | Skin-supplied shell and listing view components | The real work. `FileListing.tsx` must be split first |

### Layer 1: theme and tokens

Each skin exports a function from the primary color to `ThemeOptions`. `buildTheme` in `src/theme.ts` keeps its fallback for unparsable branding colors and calls the active skin's function.

A skin theme sets:

- `colorSchemes.light` and `colorSchemes.dark` palettes: surfaces, dividers, selection and hover colors.
- `typography`: a system font stack and a base size. Explorer uses `"Segoe UI Variable", "Segoe UI", system-ui, sans-serif`. Finder uses `-apple-system, BlinkMacSystemFont, system-ui, sans-serif`.
- `shape`, `spacing`, `shadows`.
- `components`: default props (no ripple, dense controls) and style overrides for buttons, menus, dialogs, tables, inputs, tooltips, and the app bar.

Some values belong to a file manager and have no MUI token: the row height, the tile size, the width of the navigation pane, how a selected row is drawn (filled, outlined, rounded). These become custom tokens, declared by module augmentation:

```ts
declare module "@mui/material/styles" {
  interface Theme { fileManager: FileManagerTokens }
  interface ThemeOptions { fileManager?: Partial<FileManagerTokens> }
}
```

Sizes go on `theme.fileManager`. Colors that differ between light and dark go into each color scheme's palette as extra keys, so that they become CSS variables and switch with the scheme like the built-in ones.

Rule for app code: no literal color, font, radius, or row metric in `sx`. Use a theme key or a `fileManager` token.

### Layer 2: icons

App code stops importing from `@mui/icons-material`. It asks for an icon by what it means:

```tsx
const icons = useIcons();
<icons.Delete />
<FileIcon item={item} />   // reads icons.fileTypes internally
```

`IconSet` has one entry per meaning (`Delete`, `Rename`, `Share`, `Upload`, `ViewList`, `Folder`, `FileImage`, and so on), about 64 entries today. The Material skin maps each to the icon used now. Other skins supply what they have, and the rest falls back to Material. That fallback matters for viewers: zoom and page controls inside the PDF and image viewers can stay Material in every skin until someone cares.

Every icon is a React component that renders inline SVG, so no icon font and no extra request is involved.

An ESLint `no-restricted-imports` rule limits `@mui/icons-material` to `src/skins/`, so new code cannot bypass the registry.

### Layer 3: shell and listing views

This is the layer that makes a skin recognizable, and the only place where a skin has its own JSX.

**Shell.** `Layout.tsx` becomes a set of named regions, and the skin decides where they go and how they are drawn:

| Region | Material (today) | Explorer | Finder |
| --- | --- | --- | --- |
| Title area | `AppBar` with logo and name | Thin title strip | Merged into the toolbar |
| Actions | Buttons at the right of the breadcrumb bar | Command bar with labeled buttons | Icon toolbar |
| Location | Breadcrumbs | Address bar with back, forward, up | Path bar at the bottom |
| Navigation pane | None | Folder tree at the left | Sidebar with places at the left |
| Content | Listing or viewer | Same | Same |
| Status bar | None | Item and selection counts | Item count and free space |

The shell components receive the regions' content as props or portals (the existing `ToolbarActions` portal is this pattern already). They arrange it. They do not fetch data or decide which actions exist.

**Listing.** `FileListing.tsx` is split into:

- `useListing(req)`: a hook with no JSX. It owns the selection, sorting, paging, keyboard handling, drag-and-drop, clipboard, and the list of available actions. It returns state plus prop getters such as `rowProps(item)`, so every view wires the same handlers and ARIA attributes.
- View components that draw the items: a details view (rows and columns) and a tiles view. They take the hook's result and nothing else.

A skin may supply its own details and tiles views. `ShareListing.tsx` uses the same views with a smaller hook, which removes its copy of the table.

**View modes** stay as stored: `list`, `mosaic`, `mosaic gallery`. A skin maps the three values to its own names and drawings (Details, Tiles, Large icons in Explorer; List, Icons, Gallery in Finder). A skin does not add a fourth value, because the Vue UI reads the same field. Finder's column view would be a new view mode and is out of scope here.

**What does not fork.** Dialogs, viewers, settings pages, the login page, error pages, the upload panel, and notifications have one implementation each. They change with the theme and the icon set only. The rule that keeps this design affordable is: a skin never gets its own copy of a feature.

**Phones.** Explorer and Finder are desktop layouts. Below the `sm` breakpoint every skin uses the Material shell with its own theme and icons. Each skin's shell then has only wide layouts to handle.

### New features the layouts need

A navigation pane and a status bar do not exist in the React UI today. They are features, not styling, and they should exist in the Material skin too (the pane as an optional drawer). They need no new API:

- The folder tree loads children with the existing `GET /api/resources/<dir>` listing, one request per expanded folder.
- The status bar shows counts and sizes from the listing already in memory. Free space comes from `/api/usage`, as in the Vue sidebar, and is hidden when `DisableUsedPercentage` is set.

### Choosing and storing the skin

The skin id must be known before the first render, or the page flashes the default skin and then changes.

- **First version.** The id is read from `localStorage` (`filebrowser:skin`, next to the existing `filebrowser:textWrap`). `main.tsx` loads that skin's chunk before it calls `render`. A switcher sits in the header menu. An unknown or failed skin falls back to Material.
- **Later, with the settings pages.** Add `skin` to the user (`users.User`, `settings.UserDefaults`) and a default to `settings.Branding`, and inject the default as `window.FileBrowser.Skin` in `http/static.go`. Order of precedence: the user's value, then the admin default, then `material`. The `localStorage` value stays as a cache, so the right chunk loads before the user record arrives. The Vue UI ignores the field.
- **Public shares** have no user. They use the admin default.

### Loading and size

- The Material skin stays in the entry chunk. Every other skin is one lazy chunk holding its theme, icons, and layout components.
- Icon sets are imported per icon, as today, so a skin ships only the icons it maps.
- Each skin commit records its chunk size in this document, as the viewer commits do in the replacement plan.

### Viewer libraries

Video.js, pdf.js, and Ace bring their own styles. They already take the app's accent color and font through CSS custom properties or follow the color scheme. Skins set those same inputs and go no further. Restyling the inside of a third-party player per skin is not planned.

### Testing

- Behavior tests move from `FileListing` to `useListing` and keep running against the Material views. They do not run once per skin.
- Tests query by role and accessible name, never by MUI class or icon test id, so they hold in any skin.
- Each skin gets one smoke test: render the listing and a dialog under it in light and dark, and check that nothing throws and the main landmarks exist.
- Visual checks are manual, in Chromium against the Go binary, at desktop and 390 px widths.

### Security and licensing

- **CSP.** Skins add only Emotion styles and inline SVG. No linked stylesheet, no web font, no external request.
- **Icons.** Microsoft's and Apple's own icon artwork cannot be shipped. Fluent UI System Icons (`@fluentui/react-icons`, MIT) are free to use and suit Explorer. SF Symbols are licensed only for apps on Apple platforms, so Finder needs an open set with a similar line style (Ionicons, Lucide, and Tabler are candidates) or custom SVGs. Check each license again when the package is added.
- **Fonts.** System stacks only. Segoe UI and San Francisco are used where the operating system has them and are never bundled.
- **Names and marks.** No Windows or Apple logos. The skin ids `explorer` and `finder` are internal. Decide the user-visible labels before release (see open questions).

## Limits to accept

- **A skin looks most right on its own platform.** The Finder skin on Windows renders in Segoe UI, and the Explorer skin on macOS in San Francisco.
- **Finder's icons will be an approximation**, for the licensing reason above.
- **Theme and icons alone go only part of the way.** Without the layout layer, a skin is recognizable by color and density but keeps the Material arrangement.
- **Some MUI behavior shows through.** Menus, dialogs, and focus handling keep MUI's motion and structure unless a skin overrides each one.

## Risks

| Risk | Mitigation |
| --- | --- |
| Skins drift into separate apps, each with its own copy of features | Skins may supply only the components named in `ShellComponents`. Review rejects feature logic under `src/skins/` |
| The `FileListing` split breaks behavior | It is its own commit with no visual change, covered by the existing 1,395-line `files.test.tsx` |
| Every new feature has to be checked in three skins | Features use theme keys and the icon registry, so they follow the skin without edits. Only shell changes need a per-skin check |
| The entry chunk grows | Non-default skins are lazy chunks, and sizes are recorded per commit |
| An MUI major upgrade changes theme internals | Skins use only public theme options (`components`, `colorSchemes`, augmentation). No private class selectors |

## Open questions

1. **How far to go.** Stop after the theme-and-icons skin (step 5) or continue to full layouts (steps 6 to 8)? Recommendation: build through step 5 and look at the result. It is cheap, and the later steps need it anyway.
2. **Finder icon set.** Which open set, or custom SVGs for the dozen icons that matter most (folder, sidebar places, toolbar)?
3. **User-visible names.** "Explorer" and "Finder", or neutral labels such as "Windows style" and "macOS style"?
4. **Where the preference lives long term.** Per user on the server (follows the user across devices) or per device only (a user may want Finder on a Mac and Explorer on a PC). The design supports both. The server field can be skipped.
5. **Default after cutover.** Whether Material stays the default skin once React is served at `/`.

## Plan

Each step is one Conventional Commit on the default branch. Steps 1 to 4 change no pixels. None of them is an item of the replacement plan, and they can be interleaved with it freely.

1. **`refactor(frontend-react): add a skin registry with the Material skin`**
   `src/skins/` with the types, the registry, and `SkinProvider`. The current theme moves to `skins/material`. No switcher yet, because there is one skin.
2. **`refactor(frontend-react): split the listing into state and views`**
   `useListing` plus the details and tiles views. `ShareListing` reuses the views. The largest step, and worth doing even if skins are never built.
3. **`refactor(frontend-react): read icons from the skin`**
   `IconSet`, `useIcons`, `FileIcon` on the registry, and the ESLint import restriction.
4. **`refactor(frontend-react): move listing metrics into theme tokens`**
   The `fileManager` tokens and the palette additions. Literal sizes in `sx` are replaced.
5. **`feat(frontend-react): add the Explorer skin`**
   Theme and icons only, with the switcher and the `localStorage` preference. **Decision point:** look at it and answer open question 1.
6. **`feat(frontend-react): add a navigation pane and a status bar`**
   The shell regions, and both features in the Material skin.
7. **`feat(frontend-react): give the Explorer skin its own layout`**
   Command bar, address bar, navigation pane, details view, status bar.
8. **`feat(frontend-react): add the Finder skin`**
   Theme, icons, and layout in one or two commits.
9. **`feat: store the skin in user settings and branding`**
   The Go fields, `window.FileBrowser.Skin`, and the control on the profile and global settings pages. Needs item 10 of the replacement plan.

## References

- `docs/react-frontend-replacement.md`: product decision 4, the "Application stack" section (Emotion-only styling, theme), and the "Security" section (CSP and styling, no external requests).
- `frontend-react/src/theme.ts`, `src/main.tsx`.
- `frontend-react/src/views/Layout.tsx`, `src/components/HeaderBar.tsx`, `src/components/files/FilesToolbar.tsx`, `src/components/files/FileIcon.tsx`.
- `frontend-react/src/views/files/FileListing.tsx`, `selection.ts`, `keys.ts`, `sorting.ts`, `useFileDrop.ts`, `src/views/share/ShareListing.tsx`.
- `settings/branding.go`, `users/users.go`, `http/static.go` (where a stored skin preference would be added).
