# Changelog

All notable changes to `@fuzen/ui` follow Semantic Versioning (`Major.Minor.Patch`).

## 0.13.0 · 2026-12-30

### Features

- **Drawers** - Added three drawers for an item's details: over the page for working on one item, beside the list for quick switching, and under it with a strip that stays when collapsed. Long content gets shortcuts to its parts. <!-- icon: panel-right -->
- **Command Palette** - Added a search over everything an app can open or do, with a bottom bar that says what Enter does and lists the row's other actions. Ctrl+K and F1 open it. <!-- icon: search -->
- **Hover Cards and Popover Panels** - Added a frosted card with an item's details, and a panel for a few controls under a button, which can also unfold in place. <!-- icon: app-window -->
- **Badges and Collapsible Sections** - Added one badge look for statuses, types and labels, and headings that fold, as an airy line or a filled bar. <!-- icon: tag -->
- **Learned Buttons** - Added buttons that keep only their icon once they have been clicked three times. <!-- icon: sparkles -->
- **Rendered Markdown** - Added styles for notes and comments, with callouts for every Obsidian kind. <!-- icon: file-text -->
- **Sliders** - Added a slider that fills its own field, and a lighter one with a round handle, both moving with a spring. <!-- icon: sliders-horizontal -->
- **Reorderable Rows and a Finish Button** - List rows can show a grip and be dragged whole, and a soft green button marks a finishing action repeated on many rows. <!-- icon: list -->

### Improved

- **Typing Fields** - Fields are sunken wells with a soft tint while focused, an error badge beside their label, an optional clear button, and text areas that grow with their text. <!-- icon: text-cursor-input -->
- **Notification History** - It opens under the bell with tabs, unread notifications as cards, and read ones as rows that expand. <!-- icon: bell -->

### Fixed

- **Whole Letters** - Menus, sidebar items, lists and chips no longer cut off the bottom of letters such as g, j, p and y. <!-- icon: type -->
- **Tag Fields** - Chips in a field with several values draw correctly when it first shows. <!-- icon: tag -->

## 0.12.0 · 2026-12-29

### Features

- **Dialogs and Phone Bottom Sheets** - Added shared modal and confirm dialogs with separated footers, focus trapping, primary-field auto-focus, and bottom-sheet drawer presentation on narrow screens. <!-- icon: app-window -->
- **Navigation, Lists, Tabs and Chips** - Added shared `NavItem`, `ListRow` (with Comfortable and Compact densities and focus-aware selection), underline `Tabs`, `FilterChip`, `CheckChip`, `StatusMessage`, and `InlineConfirmButton` controls. <!-- icon: layout-grid -->
- **Shortcut Capture and File Dropzones** - Added a split-well `ShortcutField` with Windows virtual-key capture and a Rust shortcut helper, plus a drag-and-drop `FileDropzone` with stroke-drawn check feedback. <!-- icon: keyboard -->
- **Wizards, Live Status and Media** - Added `WizardStepper` (with onboarding and repeat paces), `ActiveRunStatus`, `StreamingText`, `SkeletonReveal`, `Lightbox`, `CopyButton`, `AnimatedNumber`, and `StatusTextSwap`. <!-- icon: sparkles -->
- **Shared Scrollbars and Type Scale** - Added Whisper 2 px hairline scrollbars with a subtle hover track, Dark card elevation layers, and shared `--fui-text-*` type-scale tokens and classes. <!-- icon: palette -->
- **Folder Icons and App Icon Tiles** - Added the `fuzen-folder-icon` Rust crate to read Windows folder icons and extract program icons as PNGs, plus shared SVG builders for standard, Dev, and Android adaptive app icons. <!-- icon: folder -->

### Improved

- **Window Transparency** - Switching between Mica, Mica Alt, Acrylic, and Solid on Windows 11 no longer flashes transparently, and Light Mica / Mica Alt use a 34% veil floor with deeper text so chrome stays legible over dark wallpapers. <!-- icon: app-window -->
- **Micro-Interactions and Motion** - Added shared pop-in and exit animations across menus, pickers, modals, and chips, spring-gliding tooltips with shortcut key caps and semantic icons, width-locked loading and confirmed buttons, sliding segmented-control pills, badge pops, FLIP list reordering, and collapsible sidebar helpers — all collapsing cleanly under Reduced Motion. <!-- icon: wand-sparkles -->
- **Notification Cards and Motion** - Reworked notification cards with a framed header strip and soft tinted body, paired with unfold-in and recede-out motion. <!-- icon: bell -->
- **Scoped Select Menus** - `Select` dropdowns can now mount inside a scoped container via `portalTarget` while staying clamped to the viewport. <!-- icon: sliders-horizontal -->
- **Uninstaller Polish** - Highlighted the Delete My Data size in the signature color and shortened the finish button to **Close and Continue**. <!-- icon: trash-2 -->

### Fixed

- **Portable Update Rollback** - Preserved companion file backups until the full portable swap succeeds and guarded rollback against missing backups. <!-- icon: refresh-cw -->
- **Stable Notification Callbacks** - Kept `ToastProvider` action callbacks stable when notification history updates so consuming apps avoid unnecessary re-renders. <!-- icon: bell -->

## 0.11.0 · 2026-12-29

### Upgrading

- **New Look by Default** - Colors, corner radii, shadows and motion now follow the revised shared design, so an app's own overrides of the `--fui-*` colors are worth a look after updating. <!-- icon: palette -->
- **Window Transparency** - To replace an app's own Mica, add the `tauri-plugin-fuzen-backdrop` plugin and its `fuzen-backdrop:default` permission, then call `adoptBackdropChoice` once so the choice already saved goes to both themes. <!-- icon: app-window -->

### Features

- **Mica, Mica Alt and Acrylic** - A shared plugin and `BackdropPicker` let a Tauri window show the desktop through, with a Transparency Strength slider. Menus, dialogs and notifications stay solid, and the window goes solid when Transparency Effects are off in Windows. <!-- icon: app-window -->
- **Transparency per Theme** - Dark and Light each keep their own effect and strength, saved by Fuzen-Kit, so Mica in dark and Mica Alt in light switch by themselves. <!-- icon: palette -->
- **Windows Setup Program** - One shared installer for every app installs, upgrades, repairs, extracts a portable copy and uninstalls, for you or for all users, and takes over an existing install in place. <!-- icon: package -->
- **Dev Versions Beside the Daily App** - A Dev build runs as an app of its own, with its own name, data, DEV ribbon icon and Dev pill in the title bar. <!-- icon: code -->
- **Stock Controls** - Buttons, segmented controls, toggle switches, radio cards, text fields, selects and a sticky save bar, for React and plain JavaScript. <!-- icon: sliders-horizontal -->
- **Combo Boxes** - Type to complete a preset inline, enter a value of your own, or pick several as removable chips. <!-- icon: tag -->

### Improved

- **Theme Animation** - Changing between light and dark now opens or closes in a circle from the theme button, and a second click partway turns it around. <!-- icon: palette -->
- **File Associations** - Defaults you chose in Windows survive unticking, each format can be let go on its own, associations are repaired at startup, and the picker says which changes are instant and guides you through the rest. <!-- icon: file-text -->
- **Tooltips and Menus** - Tooltips are frosted glass, and menus are more compact by default. <!-- icon: message-square -->

### Fixed

- **Notifications Jumping Up** - Dismissing one of several desktop notifications no longer makes the others jump or flash. <!-- icon: bell -->
- **Colors in Themed Areas** - Selection and status tints now follow the colors of the part of the page they are in. <!-- icon: palette -->

## 0.10.0 · 2026-12-27

### Features

- **Shared Windows File and Protocol Associations** - Added a per-user Windows file extension and URL protocol registration engine in `fuzen-launch` (supporting multiple ProgIDs, live handler inspection, ownership-safe `--remove-handlers` cleanup, and Windows Default Apps launch) alongside adaptive React and plain JavaScript `FileAssociationsPicker` controls. <!-- icon: file-text -->
- **Stock Number Stepper** - Added the shared `4B` split `NumberStepper` component (`@fuzen/ui/react` and `@fuzen/ui/vanilla`) with keyboard stepping, opt-in `Shift` and `Ctrl` multipliers, accelerated press-and-hold repeat, scroll-guarded hover wheel stepping, and live modifier tooltips. <!-- icon: sliders-horizontal -->
- **Right-Click to Dismiss Notifications** - Right-clicking any in-app toast, desktop notification, or Notification History row now dismisses or removes it silently with a smooth exit animation. <!-- icon: bell -->

### Improved

- **Hover Pause on Notification Countdowns** - Hovering or focusing any notification now reliably freezes the whole stack's countdown across in-app and desktop surfaces and resumes with a 1.5-second grace window when you move away. <!-- icon: bell -->

## 0.9.3 · 2026-12-27

### Features

- **Startup Window Function** - Added `show_window_on_startup` to the updater plugin. Apps that create their window hidden call it once at startup: a normal launch shows and focuses the window, and a silent update restores it without taking focus. It replaces calling `restore_window_after_update` directly, which left the window hidden on a normal launch unless the app also showed it.

## 0.9.2 · 2026-12-26

### Improved

- **Compact Data Location Switcher** - `DataLocationRow` and `createDataLocationRow` now swap the toggle directly to Cancel / Restart & Move inline with zero extra height, display the active and target paths cleanly, and support an optional **Open Folder** button.
- **Inline About Header Status** - `WhatsNewAboutCard` and `createWhatsNewAboutCard` now show the version pill beside the app name and display quiet update statuses directly underneath instead of in a separate banner row.

## 0.9.0 · 2026-12-26

### Features

- **Shared Launch Helpers** - Added the pure-Rust `fuzen-launch` crate for automatic Windows de-elevation on launch, extensible `.meta.json` install metadata with legacy `.portable.txt` and `Portable.txt` migration, standardized adjacent `data\` folders, and safe restart-to-move data migration.
- **Data Location Switcher Row** - Added standalone `DataLocationRow` and `createDataLocationRow` Settings controls (`@fuzen/ui/react` and `@fuzen/ui/vanilla`) with active folder readout, inline Restart & Move confirmation, read-only folder guards, and move-error display.
- **Orphaned Installation Recovery** - The shared updater now verifies `uninstall.exe` against the Windows Uninstall registry so copies left behind after a Windows reinstall or folder move pause automatic NSIS updates and offer in-app **Switch to Portable** and verified interactive **Repair Install** actions in Settings → About.

### Improved

- **Unified Metadata Preservation** - Portable updates now preserve `.meta.json` alongside user data folders and store staged updates inside `data\updates` whenever local data storage is active.

## 0.8.3 · 2026-12-26

### Improved

- **Faster Background Update Timing** - Shortened the default updater startup check delay to 3 seconds with immediate download chaining once an update is found, lowered the default Auto-mode unfocused idle threshold to 30 seconds (checked every 5 seconds), and surfaced the configured idle duration dynamically in Settings → About.

## 0.8.2 · 2026-12-26

### Fixed

- **Updater Plugin Startup Deadlock** - Removed synchronous plugin registration inside `tauri-plugin-fuzen-updater` startup so desktop apps with `plugins.updater` configured no longer hang before creating their main window, and added `Builder::register(...)` alongside a safe lazy fallback.

## 0.8.1 · 2026-12-26

### Fixed

- **Full Changelog Scrolling** - What's New now scrolls smoothly all the way to the last entry in both React and plain JavaScript apps when many releases are listed.

## 0.8.0 · 2026-12-26

### Features

- **Shared Tauri Updater Plugin** - Added the `tauri-plugin-fuzen-updater` crate for signed per-user installed and portable updates from a single manifest, with copy-kind and writability detection, disk staging, atomic portable swapping with rollback, unfocused-idle and fullscreen guards, failed-version suppression, and silent background window restoration.
- **Shared Updater UI and Controllers** - Added a unified About and Updates card (`WhatsNewAboutCard` / `createWhatsNewAboutCard`) with a four-level segmented mode selector (`Manual`, `Notify`, `Download`, `Auto`), an opt-in minimal Title Bar update indicator, React and plain JavaScript Tauri controllers, and ready/result update toast builders.

### Improved

- **Repository Renamed to Fuzen-Kit** - Moved the repository to `Fuzen777/Fuzen-Kit` to reflect shared UI and Tauri platform crates while keeping `@fuzen/ui`, release tarball names, and `tauri-plugin-fuzen-*` crate names unchanged.

## 0.7.0 · 2026-12-26

### Features

- **Shared Icon Picker Popover** - Added a zero-dependency searchable Lucide icon picker popover for React and plain JavaScript with keyboard navigation, clear/default action, and custom tooltip support.
- **Milestone Notification Cards** - Added a tinted milestone toast variant with a status pill badge, inline summary count chips, clickable in-app routing, and an ascending three-note completion chime preset across React, plain JavaScript, and the Tauri desktop overlay plugin.

## 0.6.0 · 2026-12-25

### Features

- **Shared Context Menu** - Added a shared right-click context menu for React and plain JavaScript with keyboard navigation, submenus, viewport-aware positioning, and native right-click menu suppression.

### Improved

- **Frameless Title Bar Border Sync** - Automatically syncs Windows' native top caption border and dark-mode frame hint with the app's active title bar theme.

### Fixed

- **Desktop Notification Overlay Freezing** - Desktop notifications no longer freeze the overlay or host application when showing, resizing, clicking, or dismissing.
- **Overlay Shutdown Stability** - Clearing notifications when an app exits no longer triggers a shutdown error.

## 0.5.0 · 2026-12-25

### Features

- **Shared Color Picker Popover** - Added a zero-dependency color picker popover (`@fuzen/ui/react` and `@fuzen/ui/vanilla`) with a full-bleed saturation/brightness canvas, stacked hue slider, segmented HEX/RGB/HSL inputs, smart Copy and Paste detection, adaptive contrast-normalized split swatch, and optional presets/reset footer, backed by pure color math helpers under `@fuzen/ui/core`.
- **Shared Notifications System** - Added unified Style A2 toast notifications (`12 px` radius, no side stripe, subtle Warning/Error wash, `2 px` countdown rail, silent default, burst coalescing, global hover pause, and async Undo/Retry states) along with a Notification Bell and right slide-over Notification History drawer for both React and plain JavaScript.
- **Tauri Desktop Toast Overlay** - Added the zero-daemon `tauri-plugin-fuzen-notifications` plugin (`@fuzen/ui/tauri/react` and `@fuzen/ui/tauri/vanilla`) for floating desktop notifications that coordinate stacking across simultaneous Fuzen apps, suppress during fullscreen or Do Not Disturb, and manage Windows `AppUserModelId` registration and Start Menu shortcut repair.

### Improved

- **Scoped Tooltip Hosting** - Scoped tooltip containers now prevent duplicate tooltips when a document-level tooltip host is also active, and stay quiet while dragging color sliders.

## 0.4.0 · 2026-12-25

### Features

- **Left-Rail Change Cards** - Labeled entries outside Features now render in a two-column left-rail layout with a semantic accent bar, collapsing to one column on narrow views and spanning full width when a section has a single item.
- **Optional Per-Item Icons** - Changelog entries can include a hidden `<!-- icon: name -->` comment to display an inline title icon that lights up in the category color on hover, backed by a built-in curated Lucide set and a new `@fuzen/ui/vite` plugin for bundling any referenced Lucide icon at build time.

### Improved

- **Icon and Divider Headers** - Category headers now pair a semantic icon, tinted count badge, and hairline divider rule, with matching icons on summary pills and History filter chips.
- **Priority Section Order** - Upgrading and Breaking sections now appear ahead of Features (right below Recap on major releases) so action-required changes stand out first.
- **Single-Item Feature Cards** - A Features section with one labeled entry now spans full width instead of sitting half-width.

## 0.3.1 · 2026-12-24

### Improved

- **Tooltip Arrow** - Tooltips point at what they name with an arrow. When a tooltip has several lines, the first one stands out and the others are softer.

### Fixed

- **Tooltips Near the Window's Edge** - A tooltip shown right after another one near the right edge no longer comes out misplaced.

## 0.3.0 · 2026-12-24

### Features

- **Shared Title Bar** - Tauri apps can draw one shared title bar with left, center and right slots, window buttons and a theme button. It comes for React under `@fuzen/ui/tauri/react` and for plain JavaScript under `@fuzen/ui/tauri/vanilla`.
- **Snap Layouts** - Hovering Maximize on Windows 11 opens Snap Layouts, once the app adds the new `tauri-plugin-fuzen-title-bar` plugin. It also works in windows with several web views.

### Improved

- **Multi-Line Tooltips** - Tooltips keep the line breaks in their text.

### Fixed

- **Tooltips Under Reduced Motion** - Tooltips disappear again when Reduced Motion is on, instead of staying on screen.

## 0.2.0 · 2026-12-21

### Features

- **Major Release Recap Drawer** - Added first-class `Recap` support ordered above `Features` and rendered inside a collapsible Milestone Drawer (expanded by default) with a signature top hairline and two-column Surface Mini-Cards that gracefully fall back for unlabeled legacy bullets.
- **Dynamic Category Filters** - History Browser filter chips now show only categories present in the loaded changelog (while keeping `Upgrading` supported whenever a release uses it).

## 0.1.1 · 2026-12-21

### Fixed

- **Valid CSS `light-dark()` Tokens** - Replaced non-color `light-dark()` arguments on `--fui-badge-text-mix`, `--fui-shadow-float`, and `--fui-tooltip-shadow` with valid CSS so category pill label tints and shadows render consistently in both dev and LightningCSS production builds.

## 0.1.0 · 2026-12-20

### Features

- **Core Changelog Parser** - Added zero-dependency Markdown parser, inline span sanitizer, semver range slicer, category summary, and filter helpers under `@fuzen/ui/core`.
- **Entry Format Compatibility** - Prefers canonical `**Label** - Definition` (and en-dash `–`), while parsing legacy `**Label**: Body` (including `U+202F` and `：`) and optional plain `Label: Body` entries.
- **Shared CSS Tokens** - Added `@fuzen/ui/styles.css` with solid Surface defaults, `light-dark(...)` theming, Argus Semantic category hues, 2-column feature cards, dot-bulleted rows, smooth accordions, Reduced Motion support, and custom `data-tooltip` styling.
- **React 19 Components** - Added `WhatsNewModal` (Post-Update, History Browser, and 5-phase Update Offer), `WhatsNewAboutRow`, and `WhatsNewFallbackToast` under `@fuzen/ui/react`.
- **Vanilla DOM Renderers** - Added `createWhatsNewModal`, `mountWhatsNewModal`, `createWhatsNewAboutRow`, and `createWhatsNewFallbackToast` under `@fuzen/ui/vanilla` for non-React apps like Markdown BBCode.
