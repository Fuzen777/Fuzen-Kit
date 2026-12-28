//! A Dev build is a separate app, run beside the daily one without touching its data.
//!
//! What makes a build Dev is decided when it is compiled: every debug build is Dev, and so is an optimized one built with
//! `FUZEN_CHANNEL=dev` (a Dev portable copy or setup program). An app keeps the answer in a constant and gives it to
//! everything that depends on it:
//!
//! ```ignore
//! pub const IS_DEV_BUILD: bool = tauri_plugin_fuzen_dev::is_dev_build!();
//!
//! let mut context = tauri::generate_context!();
//! tauri_plugin_fuzen_dev::apply_channel(&mut context, IS_DEV_BUILD);
//! if IS_DEV_BUILD {
//!     builder = builder.plugin(tauri_plugin_fuzen_dev::init());
//! }
//! ```

use tauri::{
    Context, Runtime,
    plugin::{Builder, TauriPlugin},
};

pub const DEV_IDENTIFIER_SUFFIX: &str = ".dev";
pub const DEV_NAME_SUFFIX: &str = " Dev";

/// Whether the crate it is written in is being compiled as a Dev build. It is a macro because only the app's own crate
/// is sure to be compiled again when `FUZEN_CHANNEL` changes.
#[macro_export]
macro_rules! is_dev_build {
    () => {
        cfg!(debug_assertions) || $crate::is_dev_channel(option_env!("FUZEN_CHANNEL"))
    };
}

pub const fn is_dev_channel(channel: Option<&str>) -> bool {
    // Text can't be compared in a constant yet, only its bytes.
    match channel {
        Some(name) => matches!(name.as_bytes(), b"dev"),
        None => false,
    }
}

/// `com.fuzen.app` → `com.fuzen.app.dev`. A Dev identifier stays as it is.
pub fn dev_identifier(identifier: &str) -> String {
    with_suffix(identifier, DEV_IDENTIFIER_SUFFIX)
}

/// `App` → `App Dev`. A Dev name stays as it is.
pub fn dev_name(name: &str) -> String {
    with_suffix(name, DEV_NAME_SUFFIX)
}

fn with_suffix(text: &str, suffix: &str) -> String {
    if text.ends_with(suffix) {
        text.to_owned()
    } else {
        format!("{text}{suffix}")
    }
}

/// Gives a Dev build its own identifier, which its data, web view and notifications follow, and its own name. Call it
/// before anything else reads the context, so a plain `tauri dev` can't open the daily app's data.
///
/// # Panics
///
/// When a daily build carries a Dev identifier: it would write to the daily app's online files while looking like Dev.
pub fn apply_channel<R: Runtime>(context: &mut Context<R>, is_dev_build: bool) {
    let config = context.config_mut();
    if !is_dev_build {
        assert!(
            !config.identifier.ends_with(DEV_IDENTIFIER_SUFFIX),
            "{} was built without FUZEN_CHANNEL=dev",
            config.identifier
        );
        return;
    }
    // Android and iOS name the app and keep its data by its package, which the build already sets.
    if cfg!(any(target_os = "android", target_os = "ios")) {
        return;
    }
    config.identifier = dev_identifier(&config.identifier);
    config.product_name = config.product_name.as_deref().map(dev_name);
    for window in &mut config.app.windows {
        window.title = dev_name(&window.title);
    }
}

/// Stripes the title bar of `@fuzen/ui`, and any element with the class `fui-dev-stripes`, such as a phone header.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("fuzen-dev")
        .js_init_script(stripes_script())
        .build()
}

/// A constructed style sheet, since an app's content security policy may refuse a `<style>` element.
fn stripes_script() -> String {
    format!(
        "(() => {{ const sheet = new CSSStyleSheet(); sheet.replaceSync({:?}); \
         document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; }})();",
        include_str!("dev.css").replace('\r', "")
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn context() -> Context<tauri::test::MockRuntime> {
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        let config = context.config_mut();
        config.identifier = "com.fuzen.app".to_owned();
        config.product_name = Some("App".to_owned());
        config.app.windows = vec![tauri::utils::config::WindowConfig {
            title: "App".to_owned(),
            ..Default::default()
        }];
        context
    }

    #[test]
    fn only_the_dev_channel_is_dev() {
        assert!(is_dev_channel(Some("dev")));
        assert!(!is_dev_channel(Some("")));
        assert!(!is_dev_channel(None));
        const { assert!(is_dev_build!()) };
    }

    #[test]
    fn a_dev_build_gets_its_own_identity_once() {
        let mut context = context();
        apply_channel(&mut context, true);
        apply_channel(&mut context, true);
        let config = context.config();
        assert_eq!(config.identifier, "com.fuzen.app.dev");
        assert_eq!(config.product_name.as_deref(), Some("App Dev"));
        assert_eq!(config.app.windows[0].title, "App Dev");
    }

    #[test]
    fn a_daily_build_is_left_alone() {
        let mut context = context();
        apply_channel(&mut context, false);
        assert_eq!(context.config().identifier, "com.fuzen.app");
        assert_eq!(context.config().app.windows[0].title, "App");
    }

    #[test]
    #[should_panic(expected = "without FUZEN_CHANNEL=dev")]
    fn a_daily_build_refuses_a_dev_identifier() {
        let mut context = context();
        context.config_mut().identifier = "com.fuzen.app.dev".to_owned();
        apply_channel(&mut context, false);
    }

    #[test]
    fn the_script_carries_the_style_sheet_as_one_string() {
        let script = stripes_script();
        assert!(script.contains(".fui-dev-stripes"));
        assert!(!script.contains('\n'));
    }
}
