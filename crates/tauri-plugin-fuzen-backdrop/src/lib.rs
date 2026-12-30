//! Windows' Mica, Mica Alt and Acrylic behind a Tauri window. The window has to be made with `transparent: true`; the
//! layers drawn over the effect are in `@fuzen/ui/styles.css`, which `setBackdrop` of `@fuzen/ui/tauri/react` and
//! `@fuzen/ui/tauri/vanilla` turns on.

#[cfg(windows)]
mod surface;

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

use serde::{Deserialize, Serialize};
use tauri::{
    Manager, Runtime, Theme, Window, WindowEvent,
    plugin::{Builder as PluginBuilder, TauriPlugin},
    window::Color,
};

/// Default dark solid window backing matching `@fuzen/ui` Page (`#0c0c0c`).
pub const DEFAULT_DARK_SOLID: Color = Color(12, 12, 12, 255);
/// Default light solid window backing matching `@fuzen/ui` Page (`#ffffff`).
pub const DEFAULT_LIGHT_SOLID: Color = Color(255, 255, 255, 255);
/// Fully transparent backing used while a system backdrop effect is active.
pub const TRANSPARENT_COLOR: Color = Color(0, 0, 0, 0);
/// Window labels skipped by automatic `.paint_solid(true)` backing (such as transparent toast overlays).
pub const DEFAULT_SKIPPED_WINDOWS: &[&str] = &["fuzen-toast-overlay"];

/// First Windows 11 build where `Mica`, `Mica Alt`, and `Acrylic` all share `DWMWA_SYSTEMBACKDROP_TYPE`
/// and can be switched atomically without first clearing to `DWMSBT_NONE`.
#[cfg_attr(not(windows), allow(dead_code))]
const ATOMIC_DWM_BACKDROP_BUILD: u32 = 22621;

/// What shows behind the window. An app can store it in its settings as it is; the aliases read what apps saved before
/// they shared this plugin.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Backdrop {
    #[default]
    #[serde(alias = "off")]
    Solid,
    Mica,
    MicaAlt,
    #[serde(alias = "translucent")]
    Acrylic,
}

/// The effects this version of Windows has.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackdropSupport {
    pub mica: bool,
    pub mica_alt: bool,
    pub acrylic: bool,
}

impl BackdropSupport {
    #[cfg_attr(not(windows), allow(dead_code))]
    fn for_build(build: u32) -> Self {
        Self {
            mica: build >= 22000,
            mica_alt: build >= ATOMIC_DWM_BACKDROP_BUILD,
            acrylic: build >= 17763,
        }
    }

    pub fn detect() -> Self {
        Self::for_build(current_build())
    }

    /// `requested`, or `Solid` where Windows doesn't have it. Mica stands in for a missing Mica Alt.
    pub fn resolve(self, requested: Backdrop) -> Backdrop {
        if requested == Backdrop::MicaAlt && !self.mica_alt {
            return self.resolve(Backdrop::Mica);
        }
        let supported = match requested {
            Backdrop::Solid => true,
            Backdrop::Mica => self.mica,
            Backdrop::MicaAlt => self.mica_alt,
            Backdrop::Acrylic => self.acrylic,
        };
        if supported {
            requested
        } else {
            Backdrop::Solid
        }
    }
}

fn current_build() -> u32 {
    #[cfg(windows)]
    {
        windows_version::OsVersion::current().build
    }
    #[cfg(not(windows))]
    {
        0
    }
}

/// Whether switching from `current` to `target` on Windows `build` must clear `current` first.
/// On Windows 11 `22621+`, `Mica`, `Mica Alt`, and `Acrylic` all use `DWMWA_SYSTEMBACKDROP_TYPE`
/// and transition directly without flashing through `DWMSBT_NONE`.
#[cfg_attr(not(windows), allow(dead_code))]
fn should_clear_before_switch(build: u32, current: Backdrop, target: Backdrop) -> bool {
    if current == Backdrop::Solid || current == target {
        return false;
    }
    if build >= ATOMIC_DWM_BACKDROP_BUILD && target != Backdrop::Solid {
        return false;
    }
    true
}

/// Whether `surface::clear()` needs to run after switching from `current` to `applied`.
fn should_clear_surface(current: Backdrop, applied: Backdrop, already_cleared: bool) -> bool {
    if applied == Backdrop::Solid {
        return false;
    }
    !(current == applied && already_cleared)
}

fn solid_color_for_theme(theme: Theme, dark: Color, light: Color) -> Color {
    match theme {
        Theme::Light => light,
        _ => dark,
    }
}

/// Settings → Personalization → Colors → Transparency Effects. With it off, Windows draws every effect as a flat color.
pub fn transparency_enabled() -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_DWORD, RegGetValueW};
        use windows::core::w;

        let mut value = 0u32;
        let mut size = size_of::<u32>() as u32;
        // SAFETY: `value` and `size` are valid for the call, and `size` is the size of `value`.
        let result = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                w!(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"),
                w!("EnableTransparency"),
                RRF_RT_REG_DWORD,
                None,
                Some((&raw mut value).cast()),
                Some(&raw mut size),
            )
        };
        result.is_err() || value != 0
    }
    #[cfg(not(windows))]
    {
        false
    }
}

#[derive(Debug, Clone)]
struct BackdropConfig {
    paint_solid: bool,
    dark_solid: Color,
    light_solid: Color,
    skip_windows: Vec<String>,
}

impl BackdropConfig {
    fn should_paint_solid(&self, label: &str) -> bool {
        self.paint_solid && !self.skip_windows.iter().any(|skipped| skipped == label)
    }
}

impl Default for BackdropConfig {
    fn default() -> Self {
        Self {
            paint_solid: false,
            dark_solid: DEFAULT_DARK_SOLID,
            light_solid: DEFAULT_LIGHT_SOLID,
            skip_windows: DEFAULT_SKIPPED_WINDOWS
                .iter()
                .map(|label| (*label).to_owned())
                .collect(),
        }
    }
}

#[derive(Debug, Clone, Copy, Default)]
struct WindowState {
    backdrop: Backdrop,
    surface_cleared: bool,
}

/// The effect and cleared-surface state each window shows, by label.
#[derive(Default)]
struct Shown(Mutex<HashMap<String, WindowState>>);

/// Builder for `tauri-plugin-fuzen-backdrop`.
///
/// Opt into automatic native window/webview background painting via `.paint_solid(true)` for
/// simple single-window apps; leave it off (default) for multi-panel apps that manage their own backing.
#[derive(Debug, Clone, Default)]
pub struct Builder {
    config: BackdropConfig,
}

impl Builder {
    pub fn new() -> Self {
        Self::default()
    }

    /// Automatically paints native window and webview backgrounds opaque in `Solid` mode and
    /// transparent when a system backdrop effect is active. Defaults to `false`.
    /// Windows in [`DEFAULT_SKIPPED_WINDOWS`] (such as `fuzen-toast-overlay`) are always skipped unless removed.
    pub fn paint_solid(mut self, enabled: bool) -> Self {
        self.config.paint_solid = enabled;
        self
    }

    /// Customizes the Dark and Light solid colors used when `.paint_solid(true)` is enabled.
    pub fn solid_colors(mut self, dark: Color, light: Color) -> Self {
        self.config.dark_solid = dark;
        self.config.light_solid = light;
        self
    }

    /// Excludes a window label from automatic `.paint_solid(true)` backing.
    pub fn skip_window(mut self, label: impl Into<String>) -> Self {
        let label = label.into();
        if !self
            .config
            .skip_windows
            .iter()
            .any(|existing| existing == &label)
        {
            self.config.skip_windows.push(label);
        }
        self
    }

    /// Excludes multiple window labels from automatic `.paint_solid(true)` backing.
    pub fn skip_windows<I, S>(mut self, labels: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        for label in labels {
            self = self.skip_window(label);
        }
        self
    }

    pub fn build<R: Runtime>(self) -> TauriPlugin<R> {
        let config = self.config;
        PluginBuilder::new("fuzen-backdrop")
            .invoke_handler(tauri::generate_handler![
                commands::backdrop_support,
                commands::set_backdrop
            ])
            .setup(move |app, _| {
                app.manage(config);
                app.manage(Shown::default());
                Ok(())
            })
            .on_window_ready(|window| {
                keep_clear(&window);
                let config = window
                    .try_state::<BackdropConfig>()
                    .map(|c| c.inner().clone())
                    .unwrap_or_default();
                if config.should_paint_solid(window.label()) {
                    let target = window.clone();
                    tauri::async_runtime::spawn(async move {
                        let paint_target = target.clone();
                        let _ = target.run_on_main_thread(move || {
                            let is_solid = paint_target
                                .try_state::<Shown>()
                                .map(|state| {
                                    state
                                        .0
                                        .lock()
                                        .unwrap_or_else(PoisonError::into_inner)
                                        .get(paint_target.label())
                                        .copied()
                                        .unwrap_or_default()
                                        .backdrop
                                        == Backdrop::Solid
                                })
                                .unwrap_or(true);
                            if is_solid {
                                paint_solid_with_colors(
                                    &paint_target,
                                    true,
                                    config.dark_solid,
                                    config.light_solid,
                                );
                            }
                        });
                    });
                }
            })
            .build()
    }
}

/// Paints the window and all of its webviews with the default Dark/Light solid page colors when
/// `solid` is `true`, or transparent when `solid` is `false`.
pub fn paint_solid<R: Runtime>(window: &Window<R>, solid: bool) {
    paint_solid_with_colors(window, solid, DEFAULT_DARK_SOLID, DEFAULT_LIGHT_SOLID);
}

/// Paints the window and all of its webviews with custom Dark/Light solid colors when `solid` is
/// `true`, or transparent when `solid` is `false`.
pub fn paint_solid_with_colors<R: Runtime>(
    window: &Window<R>,
    solid: bool,
    dark: Color,
    light: Color,
) {
    if solid {
        let theme = window.theme().unwrap_or(Theme::Dark);
        let color = solid_color_for_theme(theme, dark, light);
        apply_backing_color(window, Some(color));
    } else {
        let _ = window.set_background_color(None);
        for webview in window.webviews() {
            let _ = webview.set_background_color(Some(TRANSPARENT_COLOR));
        }
    }
}

fn apply_backing_color<R: Runtime>(window: &Window<R>, color: Option<Color>) {
    let _ = window.set_background_color(color);
    for webview in window.webviews() {
        let _ = webview.set_background_color(color);
    }
}

/// Shows `requested` behind the window and returns what is really shown: Mica in place of a missing Mica
/// Alt, and `Solid` when Windows has no such effect, or has its transparency effects turned off. Call it from `setup` to have the effect before the page loads.
pub fn set_backdrop<R: Runtime>(window: &Window<R>, requested: Backdrop) -> Backdrop {
    let target = if transparency_enabled() {
        BackdropSupport::detect().resolve(requested)
    } else {
        Backdrop::Solid
    };
    let config = window
        .try_state::<BackdropConfig>()
        .map(|c| c.inner().clone())
        .unwrap_or_default();
    let should_paint = config.should_paint_solid(window.label());

    if should_paint && target != Backdrop::Solid {
        paint_solid_with_colors(window, false, config.dark_solid, config.light_solid);
    }

    let state = window.state::<Shown>();
    let mut shown = state.0.lock().unwrap_or_else(PoisonError::into_inner);
    let prev = shown.get(window.label()).copied().unwrap_or_default();
    let applied = switch(window, prev.backdrop, target);
    let needs_clear = should_clear_surface(prev.backdrop, applied, prev.surface_cleared);
    shown.insert(
        window.label().to_owned(),
        WindowState {
            backdrop: applied,
            surface_cleared: applied != Backdrop::Solid && (prev.surface_cleared || needs_clear),
        },
    );
    drop(shown);

    if needs_clear {
        clear_surface(window, applied);
    }
    if should_paint && applied == Backdrop::Solid {
        paint_solid_with_colors(window, true, config.dark_solid, config.light_solid);
    }
    applied
}

fn clear_surface<R: Runtime>(window: &Window<R>, shown: Backdrop) {
    #[cfg(windows)]
    if shown != Backdrop::Solid
        && let Ok(handle) = window.hwnd()
    {
        // Through a raw pointer, in case the app's Tauri uses another version of the `windows` crate.
        surface::clear(windows::Win32::Foundation::HWND(handle.0 as _));
    }
    #[cfg(not(windows))]
    let _ = (window, shown);
}

/// Resizing, restoring and showing a window can leave white under its web view again.
fn keep_clear<R: Runtime>(window: &Window<R>) {
    let followed = window.clone();
    window.on_window_event(move |event| {
        let state = followed.state::<Shown>();
        let mut shown = state.0.lock().unwrap_or_else(PoisonError::into_inner);
        match event {
            WindowEvent::Resized(_) | WindowEvent::Focused(true) => {
                let current = shown.get(followed.label()).copied().unwrap_or_default();
                if current.backdrop != Backdrop::Solid {
                    shown.insert(
                        followed.label().to_owned(),
                        WindowState {
                            backdrop: current.backdrop,
                            surface_cleared: true,
                        },
                    );
                    drop(shown);
                    clear_surface(&followed, current.backdrop);
                }
            }
            WindowEvent::ThemeChanged(theme) => {
                let current = shown.get(followed.label()).copied().unwrap_or_default();
                drop(shown);
                let config = followed
                    .try_state::<BackdropConfig>()
                    .map(|c| c.inner().clone())
                    .unwrap_or_default();
                if config.should_paint_solid(followed.label())
                    && current.backdrop == Backdrop::Solid
                {
                    let color =
                        solid_color_for_theme(*theme, config.dark_solid, config.light_solid);
                    let target = followed.clone();
                    tauri::async_runtime::spawn(async move {
                        let paint_target = target.clone();
                        let _ = target.run_on_main_thread(move || {
                            let is_solid = paint_target
                                .try_state::<Shown>()
                                .map(|state| {
                                    state
                                        .0
                                        .lock()
                                        .unwrap_or_else(PoisonError::into_inner)
                                        .get(paint_target.label())
                                        .copied()
                                        .unwrap_or_default()
                                        .backdrop
                                        == Backdrop::Solid
                                })
                                .unwrap_or(true);
                            if is_solid {
                                apply_backing_color(&paint_target, Some(color));
                            }
                        });
                    });
                }
            }
            // A window made later with the same label starts solid.
            WindowEvent::Destroyed => {
                shown.remove(followed.label());
            }
            _ => {}
        }
    });
}

#[cfg(windows)]
fn switch<R: Runtime>(window: &Window<R>, current: Backdrop, target: Backdrop) -> Backdrop {
    if current == target {
        return current;
    }
    if should_clear_before_switch(current_build(), current, target) {
        clear(window, current);
    }
    // Without a theme, the effect follows the window's own (`set_theme`).
    let shown = match target {
        Backdrop::Solid => Ok(()),
        Backdrop::Mica => window_vibrancy::apply_mica(window, None),
        Backdrop::MicaAlt => window_vibrancy::apply_tabbed(window, None),
        Backdrop::Acrylic => window_vibrancy::apply_acrylic(window, None),
    };
    if shown.is_ok() {
        return target;
    }
    clear(window, target);
    Backdrop::Solid
}

#[cfg(windows)]
fn clear<R: Runtime>(window: &Window<R>, backdrop: Backdrop) {
    let _ = match backdrop {
        Backdrop::Solid => Ok(()),
        Backdrop::Mica => window_vibrancy::clear_mica(window),
        Backdrop::MicaAlt => window_vibrancy::clear_tabbed(window),
        Backdrop::Acrylic => window_vibrancy::clear_acrylic(window),
    };
}

#[cfg(not(windows))]
fn switch<R: Runtime>(_window: &Window<R>, _current: Backdrop, _target: Backdrop) -> Backdrop {
    Backdrop::Solid
}

mod commands {
    use tauri::{Runtime, Webview};

    use crate::{Backdrop, BackdropSupport};

    #[tauri::command]
    pub fn backdrop_support() -> BackdropSupport {
        BackdropSupport::detect()
    }

    /// Async so Tauri releases its plugin-store lock before running the command, then dispatches onto
    /// the main thread cleanly via `run_on_main_thread` so Win32 calls such as `UpdateWindow` inside
    /// `set_background_color` cannot re-enter `on_event_loop_event` and deadlock. Takes `Webview`
    /// rather than `WebviewWindow` so multi-webview windows are supported.
    #[tauri::command]
    pub async fn set_backdrop<R: Runtime>(webview: Webview<R>, backdrop: Backdrop) -> Backdrop {
        let window = webview.window();
        let target = window.clone();
        let (tx, mut rx) = tauri::async_runtime::channel::<Backdrop>(1);
        if window
            .run_on_main_thread(move || {
                let applied = crate::set_backdrop(&target, backdrop);
                let _ = tx.try_send(applied);
            })
            .is_err()
        {
            return Backdrop::Solid;
        }
        rx.recv().await.unwrap_or(Backdrop::Solid)
    }
}

/// The plugin with default options (`paint_solid: false`). The app also needs the `fuzen-backdrop:default` permission.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new().build()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn support_follows_the_windows_build() {
        let shown = |build, requested| BackdropSupport::for_build(build).resolve(requested);
        assert_eq!(shown(17134, Backdrop::Acrylic), Backdrop::Solid);
        assert_eq!(shown(19045, Backdrop::Acrylic), Backdrop::Acrylic);
        assert_eq!(shown(19045, Backdrop::Mica), Backdrop::Solid);
        assert_eq!(shown(22000, Backdrop::Mica), Backdrop::Mica);
        assert_eq!(shown(22000, Backdrop::MicaAlt), Backdrop::Mica);
        assert_eq!(shown(19045, Backdrop::MicaAlt), Backdrop::Solid);
        assert_eq!(shown(22621, Backdrop::MicaAlt), Backdrop::MicaAlt);
    }

    #[test]
    fn switches_atomically_on_win11_22621_and_clears_when_required() {
        // Windows 11 22621+: direct DWMWA_SYSTEMBACKDROP_TYPE switches skip DWMSBT_NONE.
        assert!(!should_clear_before_switch(
            22621,
            Backdrop::Mica,
            Backdrop::MicaAlt
        ));
        assert!(!should_clear_before_switch(
            22621,
            Backdrop::MicaAlt,
            Backdrop::Acrylic
        ));
        assert!(!should_clear_before_switch(
            26100,
            Backdrop::Acrylic,
            Backdrop::Mica
        ));
        // Entering from Solid or no-op never clears.
        assert!(!should_clear_before_switch(
            22621,
            Backdrop::Solid,
            Backdrop::Mica
        ));
        assert!(!should_clear_before_switch(
            22621,
            Backdrop::Mica,
            Backdrop::Mica
        ));
        // Returning to Solid clears the active DWM backdrop.
        assert!(should_clear_before_switch(
            22621,
            Backdrop::Mica,
            Backdrop::Solid
        ));
        // Older builds still clear before switching between SWCA / legacy Mica / DWM.
        assert!(should_clear_before_switch(
            22000,
            Backdrop::Mica,
            Backdrop::Acrylic
        ));
        assert!(should_clear_before_switch(
            19045,
            Backdrop::Acrylic,
            Backdrop::Solid
        ));
    }

    #[test]
    fn skips_redundant_surface_clears_only_when_already_cleared_on_same_effect() {
        assert!(!should_clear_surface(Backdrop::Mica, Backdrop::Solid, true));
        assert!(!should_clear_surface(
            Backdrop::Solid,
            Backdrop::Solid,
            false
        ));
        assert!(should_clear_surface(Backdrop::Solid, Backdrop::Mica, false));
        assert!(should_clear_surface(
            Backdrop::Mica,
            Backdrop::MicaAlt,
            true
        ));
        assert!(should_clear_surface(Backdrop::Mica, Backdrop::Mica, false));
        assert!(!should_clear_surface(Backdrop::Mica, Backdrop::Mica, true));
    }

    #[test]
    fn resolves_builder_defaults_and_theme_solid_colors() {
        let default_builder = Builder::new();
        assert!(!default_builder.config.paint_solid);
        assert!(!default_builder.config.should_paint_solid("main"));
        assert_eq!(default_builder.config.dark_solid, DEFAULT_DARK_SOLID);
        assert_eq!(default_builder.config.light_solid, DEFAULT_LIGHT_SOLID);

        let custom_dark = Color(10, 20, 30, 255);
        let custom_light = Color(240, 242, 245, 255);
        let configured = Builder::new()
            .paint_solid(true)
            .solid_colors(custom_dark, custom_light);
        assert!(configured.config.paint_solid);
        assert!(configured.config.should_paint_solid("main"));
        assert!(!configured.config.should_paint_solid("fuzen-toast-overlay"));

        let custom_skip = Builder::new()
            .paint_solid(true)
            .skip_window("custom-overlay");
        assert!(custom_skip.config.should_paint_solid("main"));
        assert!(!custom_skip.config.should_paint_solid("fuzen-toast-overlay"));
        assert!(!custom_skip.config.should_paint_solid("custom-overlay"));

        assert_eq!(
            solid_color_for_theme(Theme::Dark, custom_dark, custom_light),
            custom_dark
        );
        assert_eq!(
            solid_color_for_theme(Theme::Light, custom_dark, custom_light),
            custom_light
        );
    }

    #[test]
    fn names_match_the_ui_and_older_settings() {
        for (backdrop, name) in [
            (Backdrop::Solid, r#""solid""#),
            (Backdrop::Mica, r#""mica""#),
            (Backdrop::MicaAlt, r#""micaAlt""#),
            (Backdrop::Acrylic, r#""acrylic""#),
        ] {
            assert_eq!(serde_json::to_string(&backdrop).unwrap(), name);
            assert_eq!(serde_json::from_str::<Backdrop>(name).unwrap(), backdrop);
        }
        let read = |name| serde_json::from_str::<Backdrop>(name).unwrap();
        assert_eq!(read(r#""off""#), Backdrop::Solid);
        assert_eq!(read(r#""translucent""#), Backdrop::Acrylic);
    }
}
