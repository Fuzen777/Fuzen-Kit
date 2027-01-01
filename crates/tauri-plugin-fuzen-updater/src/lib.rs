//! Shared signed dual-target updater plugin for Installed (per-user NSIS) and Portable Fuzen
//! Tauri apps (`@fuzen/ui/tauri/react`, `@fuzen/ui/tauri/vanilla`).

pub mod beta_data;
pub mod channel;
pub mod commands;
pub mod copy_kind;
pub mod failed_versions;
pub mod github_private;
pub mod github_token;
pub mod idle;
pub mod portable_swap;
pub mod restore_window;
pub mod staging;
pub mod state_machine;
pub mod types;

pub use channel::{UpdateChannel, is_beta_version};
pub use copy_kind::{
    DEFAULT_PORTABLE_MARKER, META_FILE_NAME, ORPHANED_INSTALL_REASON, UNINSTALLER_NAME,
    detect_copy_kind, probe_writable,
};
pub use portable_swap::{PortableSwapConfig, cleanup_stale_files};
pub use restore_window::{
    StartupArgs, UPDATED_ARG_PREFIX, WAIT_PID_ARG_PREFIX, current_restore_mode,
    handle_startup_args, restore_window_after_update, should_defer_whats_new,
    show_window_on_startup,
};
pub use state_machine::{
    BeforeExitFn, BusyCheckFn, PORTABLE_TARGET, READY_EVENT, RESULT_EVENT, STATE_EVENT,
    UpdaterConfig, UpdaterState, apply_staged_on_startup,
};
pub use types::{
    CopyKind, DownloadProgress, UpdateMode, UpdaterApplyOutcome, UpdaterApplyResult, UpdaterError,
    UpdaterErrorKind, UpdaterPhase, UpdaterSnapshot, WindowRestoreMode,
};

use std::path::PathBuf;
use std::time::Duration;

use tauri::{
    AppHandle, Manager, RunEvent, Runtime, WindowEvent,
    plugin::{Builder as PluginBuilder, TauriPlugin},
};

/// Configures and builds `tauri-plugin-fuzen-updater`.
#[derive(Default)]
pub struct Builder {
    config: UpdaterConfig,
}

impl Builder {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn portable_markers<I, S>(mut self, markers: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.config.portable_markers = markers.into_iter().map(Into::into).collect();
        self
    }

    pub fn preserve_paths<I, S>(mut self, paths: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.config.swap.preserve_paths = paths.into_iter().map(Into::into).collect();
        self
    }

    pub fn companion_paths<I, S>(mut self, paths: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.config.swap.companion_paths = paths.into_iter().map(Into::into).collect();
        self
    }

    pub fn allow_locked_rename_paths<I, S>(mut self, paths: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.config.swap.allow_locked_rename_paths = paths.into_iter().map(Into::into).collect();
        self
    }

    pub fn idle_timeout(mut self, timeout: Duration) -> Self {
        self.config.idle_timeout = timeout;
        self
    }

    pub fn initial_mode(mut self, mode: UpdateMode) -> Self {
        self.config.initial_mode = mode;
        self
    }

    pub fn is_busy<F>(mut self, predicate: F) -> Self
    where
        F: Fn() -> bool + Send + Sync + 'static,
    {
        self.config.is_busy = Some(std::sync::Arc::new(predicate));
        self
    }

    pub fn on_before_exit<F>(mut self, hook: F) -> Self
    where
        F: Fn() + Send + Sync + 'static,
    {
        self.config.on_before_exit = Some(std::sync::Arc::new(hook));
        self
    }

    pub fn auth_header(mut self, name: impl Into<String>, value: impl Into<String>) -> Self {
        self.config.auth_header = Some((name.into(), value.into()));
        self
    }

    /// Configures this app to check and download signed updates through GitHub's REST API
    /// using a user-provided token stored in local app data (for private repositories).
    pub fn github_private_repo(mut self, repo: impl Into<String>) -> Self {
        let raw = repo.into();
        let trimmed = raw.trim();
        self.config.github_private_repo = (!trimmed.is_empty()).then(|| trimmed.to_owned());
        self
    }

    pub fn updates_dir(mut self, dir: PathBuf) -> Self {
        self.config.updates_dir_override = Some(dir);
        self
    }

    pub fn main_window_label(mut self, label: impl Into<String>) -> Self {
        self.config.main_window_label = label.into();
        self
    }

    /// Marks `tauri-plugin-updater` as already registered by the host application so this plugin
    /// skips its lazy registration fallback (useful when customizing `tauri_plugin_updater::Builder`).
    pub fn with_host_updater(mut self) -> Self {
        self.config.updater_plugin_registered = true;
        self
    }

    /// Turns updates off in a Dev build.
    pub fn dev_build(mut self, is_dev_build: bool) -> Self {
        self.config.dev_build = is_dev_build;
        self
    }

    /// Lets the user get betas: GitHub pre-releases numbered like `1.2.0-beta.1`. Without this the app has no such
    /// choice, and is only ever offered stable versions.
    pub fn beta_channel(mut self) -> Self {
        self.config.beta_channel = true;
        self
    }

    /// Lists the files and folders a beta may change for good. They are copied before the first beta, and put back if the
    /// user goes back to the stable version. Without this, leaving Beta only waits for the next stable version, so an
    /// app with no such data passes an empty list.
    ///
    /// They are put back while this plugin starts, so the app must open them in Tauri's `setup` or later. A database's
    /// `-wal` and `-shm` files go in the list too.
    pub fn beta_data<F>(mut self, paths: F) -> Self
    where
        F: Fn() -> Vec<PathBuf> + Send + Sync + 'static,
    {
        self.config.beta_data = Some(std::sync::Arc::new(paths));
        self
    }

    /// Registers both `tauri-plugin-updater` and `tauri-plugin-fuzen-updater` on `tauri_builder`
    /// before `run()`, avoiding runtime registration inside `.setup()`.
    ///
    /// Requires `plugins.updater` to be configured in `tauri.conf.json`. Apps without
    /// `plugins.updater` should call `.plugin(builder.build())` instead.
    pub fn register<R: Runtime>(mut self, tauri_builder: tauri::Builder<R>) -> tauri::Builder<R> {
        if self.config.dev_build {
            return tauri_builder.plugin(self.build());
        }
        self.config.updater_plugin_registered = true;
        tauri_builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(self.build())
    }

    pub fn build<R: Runtime>(self) -> TauriPlugin<R> {
        let main_label = self.config.main_window_label.clone();
        let mut config_slot = Some(self.config);
        PluginBuilder::new("fuzen-updater")
            .invoke_handler(tauri::generate_handler![
                commands::get_state,
                commands::set_mode,
                commands::check_now,
                commands::download_update,
                commands::cancel_download,
                commands::apply_update,
                commands::consume_last_result,
                commands::switch_to_portable,
                commands::repair_installation,
                commands::set_token,
                commands::clear_token,
                commands::set_channel,
                commands::go_back_to_stable,
            ])
            .setup(move |app, _api| {
                let config = config_slot.take().unwrap_or_default();
                let state = UpdaterState::initialize(app, config);
                let state_app = app.clone();
                app.manage(state);
                if let Some(managed) = app.try_state::<UpdaterState>() {
                    managed.spawn_background_loop(state_app);
                }
                Ok(())
            })
            .on_event(move |app, event| {
                if let RunEvent::WindowEvent {
                    label,
                    event: WindowEvent::Focused(focused),
                    ..
                } = event
                    && label == &main_label
                    && let Some(state) = app.try_state::<UpdaterState>()
                {
                    state.on_focus_changed(*focused);
                }
            })
            .build()
    }
}

/// Convenience extension methods on `AppHandle` for interacting with `tauri-plugin-fuzen-updater`.
pub trait FuzenUpdaterExt<R: Runtime> {
    fn fuzen_updater_snapshot(&self) -> Option<UpdaterSnapshot>;
    fn fuzen_updater_set_mode(&self, mode: UpdateMode) -> Option<UpdaterSnapshot>;
    fn fuzen_updater_on_focus(&self, focused: bool);
}

impl<R: Runtime> FuzenUpdaterExt<R> for AppHandle<R> {
    fn fuzen_updater_snapshot(&self) -> Option<UpdaterSnapshot> {
        self.try_state::<UpdaterState>().map(|s| s.snapshot())
    }

    fn fuzen_updater_set_mode(&self, mode: UpdateMode) -> Option<UpdaterSnapshot> {
        self.try_state::<UpdaterState>()
            .map(|s| s.set_mode(self, mode))
    }

    fn fuzen_updater_on_focus(&self, focused: bool) {
        if let Some(state) = self.try_state::<UpdaterState>() {
            state.on_focus_changed(focused);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    fn mock_context_with_updater() -> tauri::Context<tauri::test::MockRuntime> {
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().plugins.0.insert(
            "updater".to_owned(),
            serde_json::json!({
                "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDk3NjJBNDE1OTdBQjVBOTAKUldTUVdxdVhGYVJpbDZXT3NSOWsrUEp1VVBzTmFKVURDeTVlRXZ0SWN2U00yeEZ2VktaV3JwWSsK",
                "endpoints": ["http://127.0.0.1:1/latest.json"],
                "requireSignedVersion": true
            }),
        );
        context
    }

    fn run_with_timeout(label: &str, f: impl FnOnce() + Send + 'static) {
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(f));
            let _ = tx.send(outcome);
        });
        match rx.recv_timeout(Duration::from_secs(5)) {
            Ok(Ok(())) => {}
            Ok(Err(payload)) => std::panic::resume_unwind(payload),
            Err(_) => panic!("{label} timed out after 5s (possible startup Mutex deadlock)"),
        }
    }

    #[test]
    fn startup_does_not_deadlock_with_updater_config_via_plugin() {
        run_with_timeout("plugin() startup with plugins.updater", || {
            let context = mock_context_with_updater();
            let app = tauri::test::mock_builder()
                .plugin(Builder::new().build())
                .build(context)
                .expect("mock app should initialize without deadlocking");
            assert!(app.handle().fuzen_updater_snapshot().is_some());
            // Lazy registration must succeed outside `.setup()` without panicking on missing state.
            let _ = tauri::async_runtime::block_on(state_machine::check_now(app.handle(), true));
        });
    }

    #[test]
    fn startup_does_not_deadlock_with_updater_config_via_register() {
        run_with_timeout("register() startup with plugins.updater", || {
            let context = mock_context_with_updater();
            let app = Builder::new()
                .register(tauri::test::mock_builder())
                .build(context)
                .expect("mock app should initialize without deadlocking");
            assert!(app.handle().fuzen_updater_snapshot().is_some());
        });
    }

    #[test]
    fn a_dev_build_never_checks_for_updates() {
        run_with_timeout("register() startup in a Dev build", || {
            let app = Builder::new()
                .dev_build(true)
                .register(tauri::test::mock_builder())
                .build(mock_context_with_updater())
                .expect("mock app should initialize");
            let checked =
                tauri::async_runtime::block_on(state_machine::check_now(app.handle(), true))
                    .expect("a Dev build answers without checking");
            assert!(!checked.can_self_update);
            assert_eq!(checked.phase, UpdaterPhase::UpToDate);
            assert!(checked.blocked_reason.is_some());
        });
    }
}
