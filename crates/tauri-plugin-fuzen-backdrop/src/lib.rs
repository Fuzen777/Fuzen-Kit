//! Windows' Mica, Mica Alt and Acrylic behind a Tauri window. The window has to be made with `transparent: true`; the
//! layers drawn over the effect are in `@fuzen/ui/styles.css`, which `setBackdrop` of `@fuzen/ui/tauri/react` and
//! `@fuzen/ui/tauri/vanilla` turns on.

#[cfg(windows)]
mod surface;

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

use serde::{Deserialize, Serialize};
use tauri::{
    Manager, Runtime, Window, WindowEvent,
    plugin::{Builder, TauriPlugin},
};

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
            mica_alt: build >= 22621,
            acrylic: build >= 17763,
        }
    }

    pub fn detect() -> Self {
        #[cfg(windows)]
        {
            Self::for_build(windows_version::OsVersion::current().build)
        }
        #[cfg(not(windows))]
        {
            Self::for_build(0)
        }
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

/// The effect each window shows, by label.
#[derive(Default)]
struct Shown(Mutex<HashMap<String, Backdrop>>);

/// Shows `requested` behind the window and returns what is really shown: Mica in place of a missing Mica
/// Alt, and `Solid` when Windows has no such effect, or has its transparency effects turned off. Call it from `setup` to have the effect before the page loads.
pub fn set_backdrop<R: Runtime>(window: &Window<R>, requested: Backdrop) -> Backdrop {
    let target = if transparency_enabled() {
        BackdropSupport::detect().resolve(requested)
    } else {
        Backdrop::Solid
    };
    let state = window.state::<Shown>();
    let mut shown = state.0.lock().unwrap_or_else(PoisonError::into_inner);
    let current = shown.get(window.label()).copied().unwrap_or_default();
    let applied = switch(window, current, target);
    shown.insert(window.label().to_owned(), applied);
    drop(shown);
    clear_surface(window, applied);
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
                drop(shown);
                clear_surface(&followed, current);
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
    clear(window, current);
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

    /// Not async, so it runs on the thread that owns the window. It takes a `Webview`, not a `WebviewWindow`, which Tauri
    /// refuses to a window with several web views.
    #[tauri::command]
    pub fn set_backdrop<R: Runtime>(webview: Webview<R>, backdrop: Backdrop) -> Backdrop {
        crate::set_backdrop(&webview.window(), backdrop)
    }
}

/// The plugin. The app also needs the `fuzen-backdrop:default` permission.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("fuzen-backdrop")
        .invoke_handler(tauri::generate_handler![
            commands::backdrop_support,
            commands::set_backdrop
        ])
        .setup(|app, _| {
            app.manage(Shown::default());
            Ok(())
        })
        .on_window_ready(|window| keep_clear(&window))
        .build()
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
