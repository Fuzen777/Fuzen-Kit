# Fuzen-Kit (@fuzen/ui)

Shared UI core, token-mapped CSS, React 19 components, vanilla DOM renderers, and Tauri platform plugins for Fuzen apps.

## Features

- Zero runtime dependencies; React 19 and `@tauri-apps/api` 2 are optional peer dependencies.
- Title bar for Tauri windows, with Windows' Snap Layouts.
- Mica, Mica Alt and Acrylic for Tauri windows, with a Transparency Strength slider, a choice of its own for each theme, and solid dialogs and panels.
- Zero Tailwind dependency; styled via `--fui-*` CSS custom properties and `light-dark(...)`.
- Solid by default. Window transparency is up to each app.
- Argus Semantic category hues (Features Green, Improved Amber, Fixed Blue, Breaking Red, Upgrading Purple, Known/Other Muted).
- Canonical `**Label** - Definition` bullet-row rendering with backward-compatible legacy colon parsing.
- Custom `data-tooltip` tooltip host (no native `title=` attributes).
- Reduced Motion support via `prefers-reduced-motion` and `reducedMotion` / `data-fui-reduced-motion`.

## Install (Pinned Release Tarball)

On npm 12+, add `allow-remote=root` to your consuming project's `.npmrc` so npm permits direct URL dependencies from `package.json` while keeping transitive remote URLs blocked:

```ini
allow-remote=root
```

```json
{
  "dependencies": {
    "@fuzen/ui": "https://github.com/Fuzen777/Fuzen-Kit/releases/download/v0.2.0/fuzen-ui-0.2.0.tgz"
  }
}
```

## Entry Points

- `@fuzen/ui/core` — pure changelog parser, types, inline span sanitizer, curated Lucide icons + registry, color math/parsing/positioning helpers, `NotificationStore`, theme button + `runThemeTransition` iris reveal helpers, data-location helpers, `NumberStepper` helpers, `Slider` helpers, file-association helpers, stock primitive helpers (`getButtonClassName`, `computeSelectMenuPosition`, etc.), and tooltip host (including `data-tooltip-imagery`).
- `@fuzen/ui/styles.css` — self-contained CSS-variable stylesheet (What's New, Color Picker Popover, Style A2 Notifications, History drawer, Tooltip, Title Bar, Data Location Switcher, NumberStepper, Slider, File Associations Picker, Stock Primitives).
- `@fuzen/ui/react` — `Button`, `SegmentedControl`, `ToggleSwitch`, `RadioCardGroup`, `Input`, `Textarea`, `Select`, `ComboBox`, `MultiComboBox`, `StickySaveBar`, `WhatsNewModal`, `WhatsNewAboutRow`, `WhatsNewFallbackToast`, `DataLocationRow`, `NumberStepper`, `Slider`, `FileAssociationsPicker`, `ReleaseBody`, `KindHeader`, `KindPill`, `VersionAccordion`, `ColorPickerPopover`, `ToastProvider`, `useToast`, `ToastCard`, `NotificationBell`, `NotificationHistoryDrawer`.
- `FilePreviewer`, `FileHoverPreview` and `useFileHover` (in `@fuzen/ui/react`) — files shown over the app, or beside a list while the pointer rests on one. The app gives the files and a `loadContent` that returns each one's `url` or `text`, and draws Markdown with `renderMarkdown`. Its CSP must allow the addresses it returns: `img-src`, `media-src` for video and audio, `frame-src` for PDF.
- `@fuzen/ui/markdown` — `MarkdownView` for finished Markdown (callouts, checklists, tables, text colors, a short list of HTML tags, and diagrams with `loadMermaid`), with `renderMarkdown` and `TEXT_COLORS`. Needs `marked` and `dompurify` in the app, and nothing for apps that don't use it.
- `@fuzen/ui/markdown-editor` — `MarkdownEditor`, which shows Markdown as it will look while it is written, with tables edited in place, a fixed and a hover toolbar, text colors, mentions, and room for an app's own buttons. Needs `@codemirror/commands`, `@codemirror/lang-markdown`, `@codemirror/language`, `@codemirror/state` and `@codemirror/view` in the app, beside what `@fuzen/ui/markdown` needs.
- `@fuzen/ui/vanilla` — `createButton`, `createSegmentedControl`, `createToggleSwitch`, `createRadioCardGroup`, `createInput`, `createSelect`, `createComboBox`, `createMultiComboBox`, `createStickySaveBar`, `createWhatsNewModal`, `mountWhatsNewModal`, `createWhatsNewAboutRow`, `createWhatsNewFallbackToast`, `createDataLocationRow`, `createNumberStepper`, `createSlider`, `createFileAssociationsPicker`, `createColorPickerPopover`, `mountColorPickerPopover`, `createToastHost`, `createNotificationHistoryDrawer`.
- `LicensesRow` and `LicensesDialog` (in `@fuzen/ui/react`) — the licenses of everything inside the app, opened from About. The `fuzenLicenses` plugin below fills them in.
- `@fuzen/ui/vite` — `fuzenChangelogIcons` Vite plugin to extract only the Lucide icons referenced in `CHANGELOG.md` (supports `lucide-react`, `lucide`, and `lucide-static`). `fuzenLicenses` collects the licenses of the npm packages and crates inside the app.
- `@fuzen/ui/tauri/react` — `TitleBar`, `WindowControls`, `ThemeButton`, `BackdropPicker`, `setBackdrop`, `ToastOverlay`, and desktop notification helpers. Needs `@tauri-apps/api`.
- `@fuzen/ui/tauri/vanilla` — `mountTitleBar`, `mountWindowControls`, `mountThemeButton`, `setBackdrop`, `mountToastOverlay`, and desktop notification helpers. Needs `@tauri-apps/api`.

## Optional Per-Item Changelog Icons

Any changelog bullet may include a hidden HTML comment naming a Lucide icon (invisible on GitHub Releases and Markdown viewers):

```markdown
- **Translate Page** - Shows Japanese text in English. <!-- icon: languages -->
```

Built-in curated icons (`ITEM_ICON_NAMES`) work with zero configuration. To unlock the full Lucide catalog at build time with zero runtime bloat, add the Vite plugin:

```ts
// vite.config.ts
import { fuzenChangelogIcons } from "@fuzen/ui/vite";

export default defineConfig({
  plugins: [react(), fuzenChangelogIcons({ changelog: "../CHANGELOG.md" })],
});
```

```ts
// main.ts / main.tsx
import { registerChangelogIcons } from "@fuzen/ui/core";
import changelogIcons from "virtual:fuzen-changelog-icons";

registerChangelogIcons(changelogIcons);
```

You can also pass `icons={changelogIcons}` or a custom `resolveIcon` callback directly to `WhatsNewModal`, `ReleaseBody`, or `createWhatsNewModal`. Add `@fuzen/ui/vite/client` to `tsconfig.json` `types` (or reference it in a `.d.ts` file) for module typing.

### Licenses

`fuzenLicenses` looks at what the finished bundle really holds, and at the crates that end up in the program. It needs no other tool than `cargo`, and nothing is read until the screen opens.

```ts
fuzenLicenses({ appName: "Hodoku", cargoManifest: "../Cargo.toml" })
```

```tsx
import licenses from "virtual:fuzen-licenses";

<LicensesRow appName="Hodoku" licenses={licenses} onOpenSource={openUrl} />
```

What no package says goes in `licenses.json` beside `vite.config.ts` (or the file named by `list`):

```json
{
  "programs": [
    {
      "name": "7-Zip",
      "version": "26.04",
      "license": "LGPL-2.1-or-later",
      "files": ["licenses/7-Zip.txt", "licenses/LGPL-2.1.txt"],
      "source": "https://www.7-zip.org/",
      "note": "Hodoku runs 7-Zip as a separate program, unchanged."
    }
  ],
  "parts": { "some-crate": { "copyright": "Copyright (c) 2021 Jane Doe" } },
  "exclude": ["unrar_sys"]
}
```

- **`programs`**: bundled programs, and libraries built in from their own source. C and C++ code inside a crate is easy to miss, because nothing names it: check crates ending in `-sys`.
- **`parts`**: corrections by package name, with `license`, `files`, `copyright` (MIT only), `note` and `source`.
- **`include`**: npm packages the bundle can't show, such as one only used by a worker. **`exclude`**: packages to leave out.
- **A build stops** when a part has no license text, or when a GPL, LGPL or AGPL part has no `note`. The dev server only warns.
- **A screen isn't always enough**: LGPL and GPL programs also need their source offered beside the download.

## Title Bar

For a Tauri 2 window with `"decorations": false`. The empty space of the bar moves the window, and a double-click there maximizes or restores it.

1. Add the plugin to `src-tauri/Cargo.toml`, with the same version as the npm package. Snap Layouts need it; without it, everything else works.

   ```toml
   tauri-plugin-fuzen-title-bar = { git = "https://github.com/Fuzen777/Fuzen-Kit", tag = "vX.Y.Z" }
   ```

2. Register it:

   ```rust
   tauri::Builder::default().plugin(tauri_plugin_fuzen_title_bar::init())
   ```

3. Allow what the bar does in `src-tauri/capabilities`:

   ```json
   "core:default",
   "core:window:allow-minimize",
   "core:window:allow-toggle-maximize",
   "core:window:allow-close",
   "core:window:allow-start-dragging",
   "fuzen-title-bar:default"
   ```

4. Draw the bar, and call `attachTooltipHost()` once unless the app already shows `data-tooltip` itself:

   ```tsx
   <TitleBar
     height={56}
     left={<AppName />}
     center={<SearchBox />}
     right={<ThemeButton theme={theme} onChange={saveTheme} />}
   />
   ```

   ```js
   const bar = mountTitleBar(document.querySelector("header"), {
     height: "auto",
     themeButton: { theme, onChange: saveTheme },
   });
   bar.setTheme("dark"); // when it's picked elsewhere
   ```

- **Slots**: `left` takes the remaining room, `center` stays in the middle while it fits, and `right` sits before the window buttons. `mountTitleBar` without slots keeps what the element already holds.
- **Two pieces**: for a bar split between a sidebar and the content, give the sidebar's piece `windowControls={false}`.
- **Close** only asks the window to close, so the app's own handling still decides.
- **Theme button & iris reveal**: Built-in compositor-safe Sun ⇄ Moon ⇄ Half-Eclipse Auto SVG morph (`340 ms` spring) plus auto-enabled `720 ms` Dramatic Iris View Transition reveal (`2 px` Signature rim, Light expands outward / Dark shrinks back in, mid-flight `Animation.reverse()`, opt-out via `animateReveal={false}`). Custom triggers can call `runThemeTransition(originEl, applyFn, options?)`. Custom `icons` still override the built-in glyph.
- **Several web views** in one window are supported.
- **Drawers and full-window panels** should start below the bar. The plugin's window stays over Maximize, so a click on anything drawn there maximizes the window.
- **Transparent focus drawer**: `<FocusDrawer transparent>` lets Mica or Acrylic show in it. Put `fui-drawer-page` on the element that holds the app's page, beside the title bar, with toasts and dialogs outside of it: while the drawer is open, that element is cut where the drawer is and blurred around it. Without the class or a window effect, the drawer stays solid.

## Window Transparency

Mica, Mica Alt or Acrylic behind a Tauri 2 window, on the Windows versions that have them. Off until the app calls `setBackdrop`.

1. Add the plugin, with the same version as the npm package, and register it:

   ```toml
   tauri-plugin-fuzen-backdrop = { git = "https://github.com/Fuzen777/Fuzen-Kit", tag = "vX.Y.Z" }
   ```

   ```rust
   tauri::Builder::default().plugin(tauri_plugin_fuzen_backdrop::init())
   ```

2. Allow `"fuzen-backdrop:default"` in `src-tauri/capabilities`, and make the window transparent in `tauri.conf.json`:

   ```json
   { "decorations": false, "transparent": true }
   ```

   Leave out `backgroundColor`: it would be drawn over the effect.

3. Show the current theme's choice at startup, and again whenever the theme or the choice changes. Each theme keeps its own effect and strength, saved in `localStorage`:

   ```tsx
   const [choice, saveChoice] = useBackdropChoice(dark ? "dark" : "light");
   useEffect(() => {
     void setBackdrop(choice.backdrop, choice.strength); // "solid", "mica", "micaAlt" or "acrylic", then 0 to 100
   }, [choice]);

   <p>{BACKDROP_PER_THEME_NOTE}</p>
   <BackdropPicker {...choice} onChange={saveChoice} />
   ```

   An app that already saved a choice calls `adoptBackdropChoice({ backdrop, strength })` before its first render: it goes to both themes, once. An app without React uses `getBackdropChoices()`, `saveBackdropChoice(theme, choice)` and `watchBackdropChoices(listener)`.

   `BackdropPicker` is React only. It lists what Windows supports and hides the slider while the effect is off. Without React, `getBackdropSupport()` and `backdropOptions()` give the same list.

4. Give the area holding the views `background: var(--fui-content)`, and remove any opaque background around it: `body` already gets the tint that covers the whole window.

5. Add `.fui-floating` to the app's own dialogs and panels that lie over content. It keeps `--fui-surface` solid in them; Fuzen-Kit's own already are.

`setBackdrop` puts `data-fui-backdrop` on `<html>`, which switches the `--fui-*` colors to translucent ones. Where Windows has no Mica Alt, Mica shows instead. It goes solid while Transparency Effects are off in Windows' Settings. The window has to follow the app's theme (`setTheme`), since Windows tints the effect with it.

## Notifications

Unified Style A2 toast stack (12 px radius, single 1 px border, no side stripe, 5% amber wash on Warning, 6% red wash on Error, Compact density, bare lead icon, 2 px bottom countdown rail, silent by default), Bell-anchored Notification History flyout popover (soft frosted scrim, underline filter tabs, framed unread cards, and click-to-expand compact read rows), and optional zero-daemon coordinated desktop overlay.

- **In-app (React)**: Wrap the app root in `<ToastProvider bottomOffset={16}>`, push toasts via `useToast().show(...)`, and mount `<NotificationBell />` + `<NotificationHistoryDrawer />` strictly below the title bar.
- **Buttons**: `action` is the main one, `secondaryActions` come before it. On a desktop alert, pass `actions: [{ id, label }]` (the main one last) and listen with `watchNotificationActions`.
- **Compact**: `cardStyle: "compact"` is one line for quick feedback. It becomes a full card when its text doesn't fit, or for a warning, an error, a detail, chips, a badge or several buttons.
- **In-app (Vanilla)**: Call `createToastHost()` and `createNotificationHistoryDrawer()`.
- **Desktop overlay (Tauri 2)**: Add `tauri-plugin-fuzen-notifications = { git = "https://github.com/Fuzen777/Fuzen-Kit", tag = "vX.Y.Z" }`, grant `"fuzen-notifications:default"` in capabilities for both the main window and `"fuzen-toast-overlay"`, and render `<ToastOverlay />` (or `mountToastOverlay`) inside the overlay route (`index.html?window=fuzen-toasts`). Simultaneous overlays from different Fuzen apps stack with an 8 px gap using `Local\FuzenToastOverlayLayout` and `FUZEN_TOAST_OVERLAY:<app-id>:<corner>` discovery — zero background daemon required.

## Updater

Shared signed dual-target updater (`windows-x86_64` installer, `fuzen-setup` or per-user NSIS, + `windows-x86_64-portable` ZIP in one `latest.json`) with a 4-level segmented control (`Manual | Notify | Download | Auto`).

- **Tauri 2 plugin**: Add `tauri-plugin-fuzen-updater = { git = "https://github.com/Fuzen777/Fuzen-Kit", tag = "vX.Y.Z" }`, call `handle_startup_args()` before the single-instance lock, register with `tauri_plugin_fuzen_updater::Builder::new().register(builder)` when `plugins.updater` is configured (or `.plugin(builder.build())` with lazy registration / `.with_host_updater()` if registering `tauri-plugin-updater` yourself), and grant `"fuzen-updater:default"` in capabilities.
- **Startup window**: An app whose main window starts hidden (`"visible": false`) calls `show_window_on_startup(&window)` once its UI has painted, and from any fallback timer. It shows and focuses the window on a normal launch, and restores it without taking focus after a silent update. Don't call it when the app starts in the tray. `restore_window_after_update(&window)` is the lower-level half: `Ok(false)` means a normal launch, where the app must still show the window itself.
- **Orphaned installation recovery**: On Windows, `uninstall.exe` is cross-checked against `HKCU`/`HKLM` Uninstall registry keys. If Windows no longer lists the folder as installed (for example after reinstalling Windows or moving the folder), the updater reports `copyKind: "orphanedInstall"` and exposes `switch_to_portable` (writes `.meta.json` and removes the orphaned `uninstall.exe`) and `repair_installation` (downloads the latest signed NSIS installer and launches it interactively).
- **Beta channel (opt-in, React only)**: `.beta_channel()` lets the user get GitHub pre-releases numbered like `1.2.0-beta.1`. `.beta_data(|| paths)` lists what a beta may change for good: it is copied before the first beta and put back if the user goes back to Stable. The app must open those files in Tauri's `setup` or later, since they are put back while the plugin starts. Pass `onChangeChannel`, `onGoBackToStable` and `onReportProblem` to `WhatsNewAboutCard` for the switch, and show `BetaMark` after the app's name. Betas are found in the repository's list of releases, taken from the address in `plugins.updater.endpoints`. The choice is saved per copy, beside its updates.
- **React / Vanilla UI**: Pass `updater` to `WhatsNewAboutCard` / `createWhatsNewAboutCard` (Option A Unified About & Updates Card) and mount the opt-in `TitleBarUpdateButton` / `createTitleBarUpdateButton` (Option B icon + dot) wired via `useFuzenUpdater` or `createUpdaterController`.

## Launch Helpers (`fuzen-launch`)

Pure-Rust crate (zero Tauri dependency) shared across desktop apps, CLI tools, and `tauri-plugin-fuzen-updater`:

- **Auto-de-elevation (`deelevate`)**: Drops accidental administrator elevation on Windows launch using the non-elevated Explorer shell token (`CreateProcessWithTokenW`), with configurable CLI flag and env-var opt-outs.
- **Unified `.meta.json` (`meta`)**: Stores `schemaVersion`, `installKind`, `dataLocation`, and `_note` beside the app root (preserving unknown keys), verifies `uninstall.exe` against the Windows Uninstall registry, auto-migrates and cleans up legacy `.portable.txt` / `Portable.txt`, resolves nested `cli\` / `lib\` roots, and standardizes portable storage on adjacent `data\`.
- **Data location switcher (`data_mover` + `DataLocationRow` / `createDataLocationRow`)**: Safe restart-to-move handoff (`--move-data local|appdata <pid>`) with 30 s PID + exe-name wait, WebView2 cache cleanup, `.partial` copy + atomic rename, `.removing` cleanup, `error.log` append on merge, and legacy folder migration (`portable-data\`, `Data\`).
- **File & protocol associations (`file_associations` + `FileAssociationsPicker` / `createFileAssociationsPicker`)**: Strictly per-user (`HKCU`) registration supporting file extensions, URL protocol schemes (e.g. `magnet:`), and multiple ProgIDs per app, with a testable `Registry` trait + `FakeRegistry`. Never touches Windows-protected `UserChoice` / `UserChoiceLatest`.
  - `apply_file_associations` follows the user's ticks. It takes over every ticked file extension without another app chosen in Windows, even when it opens with another app today, and gives it back on untick. Windows follows that at once, unless another installed app is listed for the extension too: then it asks the user, so `canDirectClaim` is false. A URL scheme another app holds is left alone. Call it when the user changes the ticks, not at startup.
  - **Letting go of formats chosen in Windows**: entries that share a ProgID each get their own, named after it (`Hodoku.Archive.zip`). No app can erase a choice made in Windows, but Windows drops it once its ProgID is gone, so unticking works for those formats too: the previous app gets the format back, or Windows asks. Ticking it again brings the choice back. Two kinds of choices stay until the user changes them in Windows: those made through Open With, and those made for a shared ProgID before 0.10.12, as long as a ticked format was also chosen with it. Until then, formats that Explorer remembers opening through the shared ProgID keep it too, because Windows would count it as a second app and ask.
  - `refresh_file_associations` repairs the registration at startup, after the app's folder moved or a reinstall removed it. It takes nothing from other apps or from another copy that still exists, and writes nothing when all is in place. Call it once per start.
  - `unregister_file_associations` is for uninstalling (`--remove-handlers`) and removes everything this copy registered. Don't call it from an uninstaller that runs as part of an update.
  - The pickers mark each format as set at once or confirmed in Windows, add an `All Instant` preset beside the app's own, and ask before replacing formats Windows mounts as a drive (`.iso`, `.vhd`). `Open Windows Default Apps` opens `ms-settings:defaultapps?registeredAppUser=<App>` (with top-level fallback); from then on `onRefreshStatus` is called every 1.5 s, for five minutes at most, so formats are ticked off as the user sets them. `Use This Copy` and `Take Back` call `onReapply`, or `onChangeSelected` with the same formats.

## Folder Icons (`fuzen-folder-icon`)

Pure-Rust crate (zero Tauri dependency) for apps that list folders and want the icon Windows shows for each:

- **`folder_icon(folder)`**: Reads the folder's `desktop.ini` (`IconResource`, or the older `IconFile` with `IconIndex`; UTF-16, UTF-8 or the PC's code page, `%VARIABLES%` included) and returns the icon's file and its position in it. `None` when there is no icon or its file is gone.
- **`extract_icon_png(path, index)`**: Turns an icon inside an `.exe`, `.dll`, `.mun`, `.ico` or `.lnk` into PNG bytes (Windows only).
- Nothing is written or cached: an app reads it again when it wants to follow a change.

## Dev Builds (`tauri-plugin-fuzen-dev`)

A Dev build runs beside the daily app as an app of its own: `App Dev`, `com.fuzen.app.dev`, with its own data and icon, and a Dev pill after its name. Every debug build is Dev, and so is an optimized one compiled with `FUZEN_CHANNEL=dev`.

```rust
pub const IS_DEV_BUILD: bool = tauri_plugin_fuzen_dev::is_dev_build!();

let mut context = tauri::generate_context!();
tauri_plugin_fuzen_dev::apply_channel(&mut context, IS_DEV_BUILD);
if IS_DEV_BUILD {
    builder = builder.plugin(tauri_plugin_fuzen_dev::init());
}
```

- **What the app does itself**: anything it reads before Tauri starts, or registers in Windows, has to follow `IS_DEV_BUILD` too: its data folder, online files, startup entry, file types and links. Give the updater `.dev_build(IS_DEV_BUILD)`, which turns it off.
- **Pill**: in a Dev build, put `<span class="fui-dev-pill">Dev</span>` after the app's name in its title bar and phone header. Keep one in sight when a collapsed sidebar hides the name.
- **Icon**: `node scripts/dev-icon.mjs icon.svg --fill "#8f6b14" --out <folder>` draws the DEV ribbon over the shared tile, then `npx tauri icon <folder>/dev-icon.json --output <folder>` makes every size, Android's included.
- **Program name and icon**: a `tauri.dev.conf.json` passed with `--config` sets `productName`, `mainBinaryName`, `identifier` and `bundle.icon`.
- **Setup program**: `fuzen-pack --dev` packs the Dev version from the same `installer.json`, which then needs `devIcon` and `devImage`. It leaves the app's `integrations` out.

## Installer (`fuzen-installer`)

One Windows setup program per app, in place of Tauri's NSIS one. `<App>-<version>-setup.exe` installs, upgrades, repairs or extracts a portable copy, and leaves the same program without the files as `uninstall.exe`.

- **Build**: `cargo install --git https://github.com/Fuzen777/Fuzen-Kit --rev <commit> fuzen-installer` gives `fuzen-pack` and `fuzen-setup`. Then `fuzen-pack --manifest installer.json --version 1.2.3 --files-from <folder> --out App-1.2.3-setup.exe`, and sign the result with `tauri signer sign` for the updater.
- **`installer.json`**, kept in the app's repo: `id` (the app's identifier), `name`, `publisher`, `mainExe`, `homepage`, `signature` (`fill`, `fillHover`, `text`), `dataFolders` (below `%APPDATA%\` or `%LOCALAPPDATA%\`), `dataDescription`, `icon`, `image`, `files` (`from`, `to`), and optionally `integrations` (checkboxes: `id`, `label`, `default`, `args`), `hooks` and `registryKey`. Keep `name` and `publisher` as in `tauri.conf.json`: that is how an existing NSIS install is taken over in place.
- **Hooks** are runs of the app itself, each a list of arguments: `preUpgrade` (the old version), `postInstall`, `preUninstall` (never on an upgrade) and `close` (for an app that hides to the tray when its window closes). They always run as the user, never as administrator, and each must end by itself.
- **Command line**: `/S` silent, `/P` progress only, `/UPDATE`, `/R` reopens the app, `/ARGS <…>` passes the rest to it, `/ALLUSERS`, `/PORTABLE`, `/D=<folder>` (last, unquoted). Exit codes: 0 done, 1 cancelled, 2 failed. A silent uninstall keeps the user's data.
- **Safety**: files are swapped by renaming and put back if anything fails. Uninstalling only removes files the installer placed, and deletes data only from the listed folders, after the user picked it. An open app is asked to close, never killed.
- **All Users** installs ask for administrator permission in a second, hidden process; the window and everything belonging to the user stay unelevated. The updater reports `needsElevation` for them.
- **The window** is `crates/fuzen-installer/ui`. Run `npm run installer:ui` after changing it, and commit `ui-dist`.

## Browser Shortcuts

`blockBrowserShortcuts()` from `@fuzen/ui/core` keeps the browser under a desktop app from opening its own search, print, history, downloads or page source, and from reloading or saving the page. It goes by the key, on any layout. The app's own shortcuts on the same keys still work, and developer tools stay available. Call it once at startup, before anything else listens for keys, and never in a web page.

## NumberStepper

Stock `4B` Always-Visible Split (`− | value | +`) in a `1B` Recessed Well (`--fui-page` fill, `1 px` `--fui-border` outline + inner hairlines, `--fui-sig-fill` focus ring), available via `NumberStepper` (`@fuzen/ui/react`) and `createNumberStepper` (`@fuzen/ui/vanilla`).

- **Sizes & touch**: `size="md"` (`30 px`, `6 px` radius) and `size="sm"` (`26 px`, `4 px` radius); expands to `36 px` touch targets under `@media (hover: none)`.
- **Editing & `zeroLabel`**: Maintains a draft while focused (commits and clamps on blur/`Enter`, reverts on `Escape`), rounds to the decimal precision of `step`, renders `unit` outside the box, and displays `zeroLabel` (e.g. `"Unlimited"`) while unfocused when `value === 0`.
- **Keyboard, hold & multipliers**: `ArrowUp` / `ArrowDown` always step when focused; holding `−` / `+` uses `1B` Accelerated Auto-Repeat (`400 ms` delay → `90 ms` → `35 ms` after `1.2 s`). Opt in with `enableMultipliers` (`Shift` ×10, `Ctrl` ×100, `Ctrl+Shift` ×1000) and `2B` live modifier tooltips (open tooltips refresh automatically via `attachTooltipHost`).
- **Hover wheel guard**: Opt in with `enableWheel`; ignores wheel events when the page or an ancestor scrolled within the last `250 ms`. The multipliers work with it too.

## Slider

Shared stock range slider available via `Slider` (`@fuzen/ui/react`) and `createSlider` (`@fuzen/ui/vanilla`), with pure physics spring and fill math in `@fuzen/ui/core`.

- **Two variants**: Default **Scrub Bar Field** (`variant="field"`) merges the inline label and bold tabular value into a Recessed Well with a Tapered Gradient Wash (`10% → 30%`) and an inset rounded `3 px` leading bar (no floating bubble). Lighter alternative **Fluent Ring Track** (`variant="ring"`) uses a `4 px` pill track, `16 px` ring thumb with scaling `7 px` dot, Frosted Glass floating thumb bubble (`bubbleOnHover` default `true`), and optional always-visible trailing tabular readout (`showReadout`).
- **Fill tone & sizes**: Defaults to **Calm Neutral to Signature** (`tone="neutral"`, quiet Accent at rest lighting to Signature Fill on hover, focus, or drag) with opt-in **Always Signature** (`tone="signature"`) for standalone sliders like `BackdropPicker`. Supports `size="md"` (`30 px` field / `28 px` ring) and `size="sm"` (`26 px` field / `24 px` ring), expanding to `36 px` touch hit targets under `@media (hover: none)`.
- **Interactions & defaults**: Jump on Click with keyboard-only `:focus-visible` focus ring; `ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown`, `PageUp`/`PageDown`, `Home`/`End` stepping; hover wheel stepping (`250 ms` page-scroll guard shared with `NumberStepper`) and `Shift`/`Ctrl`/`Ctrl+Shift` multipliers enabled by default; default-value pip with double-click reset (`defaultValue`); optional bipolar center-origin fill (`origin`); and optional `onCommit` alongside live `onChange`.
- **Continuous physics spring**: Fill bars and thumbs animate purely via compositor GPU `transform` positions driven by `requestAnimationFrame` spring physics across discrete steps, click-jumps, resets, direction reversals, and bipolar zero-crossings, collapsing immediately under Reduced Motion.

## Stock Primitives

Token-driven React (`@fuzen/ui/react`) and Vanilla (`@fuzen/ui/vanilla`) primitives matching the revised `DESIGN.md` (`30 px` `md` / `26 px` `sm` unified chrome, `1C` Selective Spring motion, custom `data-tooltip` only):

- **`Button` / `createButton`**: `primary`, `secondary` (Soft Fill Only), `boxless` (paired beside `primary` and modal `Cancel`/`Later`), `ghost`, and `danger`; sizes `xs`, `sm`, `md`, `icon-sm`, `icon-md`, and `icon-bare`; `active` (`18%` Signature wash) and zero-shift `loading` spinner. Icon-only sizes auto-fill `aria-label` from the first line of `tooltip`.
- **`SegmentedControl` / `createSegmentedControl`**: `1C × 2B` `Surface` frame with `1 px` `Border`, `2 px` inner padding, inactive vertical dividers hidden beside the active segment, `18%` Signature wash active thumb, and roving keyboard arrow navigation.
- **`ToggleSwitch` / `createToggleSwitch`**: `2B` `34 × 20 px` Signature pill switch (`role="switch"`), bare or with clickable label/description. Prefer native Signature checkboxes for crowded lists.
- **`RadioCardGroup` / `createRadioCardGroup`**: `3B` `6 px` bordered selectable cards with native `<input type="radio">`, optional `12 px` explanation, and `8%` Signature wash + `46%` Signature border when checked (`vertical` or `grid`).
- **`Input` & `Textarea` / `createInput`**: `1B` Recessed Well (`Page` fill + `1 px` `Border`), `Signature Fill` focus border + `1 px` outline ring, `invalid` state, and `.fui-field` / `.fui-field-label` / `.fui-field-hint` / `.fui-field-error` layout helpers.
- **`Select` / `createSelect`**: `1B` Recessed Well trigger with rotating chevron opening a viewport-clamped `1B` Snug Chrome Match listbox portal (`18%` Signature wash + checkmark on selected option, optional option `description` subtitles, opt-in `searchable` sticky filter input, arrow/Home/End/Escape navigation, typeahead, and outside-click close).
- **`StickySaveBar` / `createStickySaveBar`**: `2A` full-width sticky bottom `Surface` bar for editors and scrollable modals (status message left, boxless `Discard` + `primary` `Save Changes` with `saving` state right).

## Customization

Override any `--fui-*` token in your app stylesheet to plug in your app's signature color and theme tokens:

```css
:root {
  --fui-sig-fill: #236e98;
  --fui-sig-fill-hover: #2a7aa8;
  --fui-sig-text: #79b4da;
}
```

Overriding the signature or a status color on a container instead of `:root` (a preview pane, a themed panel)? Add the `fui-scope` class to that container so the derived washes, borders and pills follow the new color:

```html
<section class="fui-scope" style="--fui-sig-fill: #8f6b14">…</section>
```

## Development

```bash
npm install
npm run dev       # local playground
npm run check     # typecheck + lint + test + build + Fuzen-Lab Reference (when present)
npm run check:rust # Tauri plugins: format + lint + test (Windows)
npm run desktop   # the title bar in a real window
npm run desktop:several # the same, with a web view for each part of the window
npm run pack:release
```

## License

MIT
