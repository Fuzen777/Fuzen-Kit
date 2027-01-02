---
type: Agent Instructions
---
# Fuzen-Kit

Shared UI and Tauri platform repository hosting `@fuzen/ui` (pinned GitHub Release `.tgz`) and `tauri-plugin-fuzen-*` crates (pinned Git tag), consumed by Fuzen's web-tech apps.

## Architecture

- **Zero runtime dependencies** (`dependencies: {}`). React 19 is an optional peer dependency, for the components. `@fuzen/ui/core` and `@fuzen/ui/styles.css` work without it. Every app uses React: there is no version of the components without it.
- **Tauri stays apart**: only `src/tauri/` may import `@tauri-apps/api` (an optional peer dependency, all of it in `windowHost.ts`), so the other entry points work in browsers and Electron. `src/core/titleBar.ts` holds the title bar's logic that needs neither React nor Tauri.
- **Markdown stays apart too**: only `src/markdown/` may import `marked`, `dompurify` and `highlight.js`, and only `src/markdown-editor/` may import CodeMirror, all optional peer dependencies. Only the editor and the files previewer import them, so apps without Markdown don't need them. What it writes is safe twice: `html.ts` lists the allowed tags and escapes the rest, then `sanitize.ts` checks the result.
- **Title bar plugin** (`crates/tauri-plugin-fuzen-title-bar`): Snap Layouts, from a window of its own over the Maximize button. It must build without Tauri's `unstable` feature, which only `playground/desktop` turns on, and its command takes a `Webview`, since Tauri refuses `WebviewWindow` to a window with several web views. Without the plugin, Maximize must still work.
- **Backdrop plugin** (`crates/tauri-plugin-fuzen-backdrop`): Mica, Mica Alt and Acrylic, with the page's layers in `styles.css` under `data-fui-backdrop`. WebView2's own windows leave white under the page, which washes the effect out: `surface.rs` clears it after each switch, resize and focus. Anything new that floats over content goes into the solid list in `styles.css`. Test it in a real window with `npm run desktop`, since a browser shows none of this. Must build without Tauri's `unstable` feature.
- **Notifications plugin** (`crates/tauri-plugin-fuzen-notifications`): zero-daemon coordinated desktop toast overlay (`WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST`, `SHQueryUserNotificationState()` fullscreen/DND suppression, `FUZEN_TOAST_OVERLAY:<app-id>:<corner>` + `Local\FuzenToastOverlayLayout` stacking with `8 px` gap) and Windows `AppUserModelId` + broken Start Menu shortcut repair. Must build without Tauri's `unstable` feature.
- **Updater plugin** (`crates/tauri-plugin-fuzen-updater`): shared signed dual-target updater (`windows-x86_64` installer + `windows-x86_64-portable` ZIP in one `latest.json`), copy-kind detection, writability probe, disk staging with SHA-256 verification, atomic multi-file portable swap with rollback and locked-rename fallback, unfocused-idle + busy + fullscreen guards, failed-version suppression, and focus-free window restoration. Must build without Tauri's `unstable` feature.
- **Dev plugin** (`crates/tauri-plugin-fuzen-dev`): makes a Dev build a separate app. A debug build is Dev, and so is an optimized one compiled with `FUZEN_CHANNEL=dev`; nothing may decide it from `debug_assertions` alone. `apply_channel` gives it its own identifier and name before anything reads the context, and `init` styles `.fui-dev-pill`, the Dev pill the app puts after its name. It holds the pill's only copy (`src/dev.css`), so no app needs an `@fuzen/ui` release for it. Must build without Tauri's `unstable` feature, and for Android.
- **Installer** (`crates/fuzen-installer`): the Windows setup program and uninstaller every app shares (`fuzen-pack` builds one from an app's `installer.json`). It accepts the NSIS installer's arguments, so older updaters can run it, and it takes over an NSIS install by `name` and `publisher`. App hooks and shortcuts always run unelevated; only file changes go to the elevated child. Its page is `ui/`, built with `npm run installer:ui` into `ui-dist/`, which is committed. Test it with a throwaway app name, never a real app's.
- **Folder icons** (`crates/fuzen-folder-icon`): the icon Windows shows for a folder, lifted from Shirei. No Tauri, and it only reads.
- **No Tailwind requirement**: all styles live in `src/styles/styles.css` using `--fui-*` CSS variables and `light-dark(...)`.
- **Animation lengths** are the `--fui-motion-*` variables in `styles.css`, never numbers in a rule. Code that waits for an animation to end reads the same lengths from `src/core/motionMs.ts`, and a test keeps both equal.
- **Never start a selector with a bare `:has()`**: every element can match, so the browser checks the whole page after each change, and typing in a long document becomes very slow. Begin with the component's class.
- **Explicit `.js` extensions** on relative imports inside `src/` so emitted ESM works cleanly everywhere.
- **Design reference**: follows the workspace `DESIGN.md` (solid Surface by default, Argus Semantic category hues, custom `data-tooltip` tooltips — never native `title=`).
- **Fuzen-Lab's Reference is the authority on what this package offers.** A new or changed component isn't finished until its entry in `Fuzen-Lab/src/reference/catalog.ts` is updated: list it with a live demo, clear the gap it fills, then run `npm run reference:index` there. A component with no `DESIGN.md` section goes in `kitExtras.ts`. `npm run check:reference` fails otherwise. It is skipped where Fuzen-Lab isn't beside this repository, as in CI, so run it here before committing. A change that adds no new component (motion, styling) is only caught once its Koma task is in Review or Done, so update the entry yourself.

- **App colors** (`src/core/appSignatures.ts`): the only list of every app's signature colors. Fuzen-Lab reads it and checks it against the table in `DESIGN.md`, so change both together.

## Versioning And Releases

- **Dev commits**: Always bump the patch version (`X.Y.Z` → `X.Y.(Z+1)`) in `package.json`, `package-lock.json`, `Cargo.toml` (`[workspace.package]`), and `Cargo.lock` after any code, CSS, or Rust change without editing `CHANGELOG.md` or tagging. Skip the patch bump on docs-, agent-, or workflow/config-only commits.
- **Test patch releases (`vX.Y.Z`, `Z > 0`)**: Optional pre-release tags (`/release --patch --publish`) for CI or multi-PC testing. They keep `CHANGELOG.md` silent and publish to GitHub Releases as **Pre-release** (`--prerelease`) with auto-generated notes.
- **Minor and Major releases (`vX.Y.0`, `vX.0.0`)**: Every stable release promotes to Minor or Major (no stable hotfix-patch exception). Never publish a Minor or Major release without proving all shipped changes since the previous Minor/Major tag in at least one real consumer app — **defaulting to `Fuzen-Demo Dev`** (at `Apps/Fuzen-Demo`, which uses the local `Fuzen-Kit` checkout), or another `<App> Dev` build / published test patch tag — plus explicit user sign-off. Automated checks alone do not count as proven.
- **Zero-change promotion & auto-publish**: When an optional test patch tag is already published and proven working, promote directly to Minor or Major even with zero new code changes since that patch tag (curating `CHANGELOG.md` across all changes since the previous Minor/Major tag). Minor and Major releases always publish to GitHub (`release.yml`) automatically.
- **Changelog entries & Koma**: `Fuzen-Kit` tasks live in the umbrella `APPS` Koma project (`subproject: "fuzen-ui"`), while `Fuzen-Kit/CHANGELOG.md` lives in this repository — update `Fuzen-Kit/CHANGELOG.md` directly during Minor/Major releases rather than running `koma_publish_release` on `APPS`. Write entries as `**Label** - Definition` (never `**Label**: definition`); Major releases (`X.0.0`) may start with `### Recap`.

## Verification

Run before committing or tagging a release:

```bash
npm run check
```

(`typecheck` + `lint` + `test` + `build` + `check:reference`).

`npm run check:demo` runs Fuzen-Demo's checks on this checkout. They fail while Fuzen-Demo doesn't show and stress test every component. The release build runs it, so a commit doesn't need it.

After a change to the plugin, also run `npm run check:rust` on Windows (format + lint + test).

`scripts\Prune-Build.ps1` deletes old builds of Fuzen-Kit's own crates from its build folder (copied from Tsundoku's; `-WhatIf` only lists). No check script runs it, so the daily Cap Build Folders task does.

After a change to the title bar, open it in a real window with `npm run desktop` (`npm run desktop:several` for one web view per part). Without a real mouse: send `WM_NCHITTEST` (it answers 9, `HTMAXBUTTON`) and `WM_NCLBUTTONDOWN` / `WM_NCLBUTTONUP` to the `FUZEN_MAXIMIZE_BUTTON` child window, and drive the page through DevTools. The Snap Layouts flyout itself only shows under a real pointer.
