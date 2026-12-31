//! Transparent, non-activating desktop notification overlay window with zero-daemon
//! cross-app stacking (`FUZEN_TOAST_OVERLAY:<app-id>:<corner>` + `Local\FuzenToastOverlayLayout`).

use std::sync::{Mutex, PoisonError};
use std::time::Instant;

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

use crate::layout::Corner;
use crate::stack::{AppIdentity, NotificationInput, NotificationTarget, OverlayToast, ToastStack};

/// Tauri window label for the plugin's overlay WebView.
pub const OVERLAY_LABEL: &str = "fuzen-toast-overlay";

/// Emitted to the overlay WebView whenever the active toast stack changes.
pub const CHANGED_EVENT: &str = "fuzen-notifications://changed";

/// Emitted to the main WebView when a user clicks a desktop toast card.
pub const OPENED_EVENT: &str = "fuzen-notifications://opened";

/// Emitted to the app when a button on a desktop toast is pressed.
pub const ACTION_EVENT: &str = "fuzen-notifications://action";

/// Emitted to the main WebView when fullscreen/DND suppresses an alert (for Missed History).
pub const MISSED_EVENT: &str = "fuzen-notifications://missed";

/// Emitted to the overlay WebView whenever configuration changes.
pub const CONFIG_CHANGED_EVENT: &str = "fuzen-notifications://config-changed";

/// Default logical geometry of the overlay window (card width + shadow gutter).
const OVERLAY_WIDTH_LOGICAL: f64 = 384.0;
const DEFAULT_HEIGHT_LOGICAL: f64 = 112.0;
const MIN_HEIGHT_LOGICAL: f64 = 64.0;
const MAX_HEIGHT_LOGICAL: f64 = 640.0;
const EDGE_MARGIN_LOGICAL: f64 = 12.0;
const STACK_GAP_LOGICAL: f64 = 8.0;

#[cfg(windows)]
const OVERLAY_TITLE_PREFIX: &str = "FUZEN_TOAST_OVERLAY:";

/// Which button was pressed, and what its toast was about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PressedAction {
    pub notification_id: u64,
    pub action_id: String,
    pub target: Option<NotificationTarget>,
}

/// Runtime configuration synced between host app and overlay WebView.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayConfig {
    #[serde(default)]
    pub corner: Corner,
    #[serde(default = "default_true")]
    pub show_countdown: bool,
    #[serde(default)]
    pub sound: bool,
    #[serde(default = "default_overlay_url")]
    pub overlay_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app: Option<AppIdentity>,
}

fn default_true() -> bool {
    true
}

fn default_overlay_url() -> String {
    "index.html?window=fuzen-toasts".to_owned()
}

impl Default for OverlayConfig {
    fn default() -> Self {
        Self {
            corner: Corner::Br,
            show_countdown: true,
            sound: false,
            overlay_url: default_overlay_url(),
            app: None,
        }
    }
}

/// Authoritative overlay display decision derived from stack state and measured height.
#[derive(Debug, Clone, Copy, PartialEq)]
enum OverlayDisplay {
    Hide,
    Show { height_logical: f64 },
}

struct SyncBatch {
    display: OverlayDisplay,
    corner: Corner,
    title: String,
    title_changed: bool,
    create_if_needed: bool,
    snapshot: Option<Vec<OverlayToast>>,
    url: String,
}

struct OverlayInner {
    stack: ToastStack,
    config: OverlayConfig,
    height_logical: f64,
    last_applied_title: Option<String>,
    sync_running: bool,
    sync_dirty: bool,
    pending_create: bool,
    pending_emit: bool,
}

impl OverlayInner {
    fn new(config: OverlayConfig) -> Self {
        Self {
            stack: ToastStack::default(),
            config,
            height_logical: DEFAULT_HEIGHT_LOGICAL,
            last_applied_title: None,
            sync_running: false,
            sync_dirty: false,
            pending_create: false,
            pending_emit: false,
        }
    }

    fn queue_sync(&mut self, create_if_needed: bool, emit_snapshot: bool) -> bool {
        self.pending_create |= create_if_needed;
        self.pending_emit |= emit_snapshot;
        if self.sync_running {
            self.sync_dirty = true;
            false
        } else {
            self.sync_running = true;
            self.sync_dirty = false;
            true
        }
    }

    fn take_sync_batch(&mut self) -> SyncBatch {
        let create_if_needed = self.pending_create;
        let emit_snapshot = self.pending_emit;
        self.sync_dirty = false;
        self.pending_create = false;
        self.pending_emit = false;
        let title = self.window_title();
        let title_changed = self.last_applied_title.as_deref() != Some(title.as_str());
        SyncBatch {
            display: self.display(),
            corner: self.config.corner,
            title,
            title_changed,
            create_if_needed,
            snapshot: emit_snapshot.then(|| self.stack.snapshot()),
            url: self.config.overlay_url.clone(),
        }
    }

    fn finish_sync_iteration(&mut self) -> bool {
        if self.sync_dirty {
            true
        } else {
            self.sync_running = false;
            false
        }
    }

    fn display(&self) -> OverlayDisplay {
        if self.stack.is_empty() {
            OverlayDisplay::Hide
        } else {
            OverlayDisplay::Show {
                height_logical: self.height_logical,
            }
        }
    }

    fn push(
        &mut self,
        now: Instant,
        mut input: NotificationInput,
    ) -> (Vec<OverlayToast>, OverlayDisplay) {
        if input.app.is_none() {
            input.app = self.config.app.clone();
        }
        let toasts = self.stack.push(now, input);
        (toasts, self.display())
    }

    fn dismiss(&mut self, id: u64) -> (Vec<OverlayToast>, OverlayDisplay) {
        let toasts = self.stack.dismiss(id);
        if self.stack.is_empty() {
            self.height_logical = DEFAULT_HEIGHT_LOGICAL;
        }
        (toasts, self.display())
    }

    fn resize(&mut self, height: f64) -> OverlayDisplay {
        let clamped = if height.is_finite() {
            height.clamp(0.0, MAX_HEIGHT_LOGICAL)
        } else {
            DEFAULT_HEIGHT_LOGICAL
        };
        if self.stack.is_empty() {
            self.height_logical = DEFAULT_HEIGHT_LOGICAL;
            return OverlayDisplay::Hide;
        }
        if clamped <= 1.0 {
            return OverlayDisplay::Hide;
        }
        self.height_logical = clamped.max(MIN_HEIGHT_LOGICAL);
        OverlayDisplay::Show {
            height_logical: self.height_logical,
        }
    }

    fn clear(&mut self) {
        self.stack.clear();
        self.height_logical = DEFAULT_HEIGHT_LOGICAL;
        self.last_applied_title = None;
    }

    fn window_title(&self) -> String {
        let app_id = self
            .config
            .app
            .as_ref()
            .map(|app| app.id.as_str())
            .unwrap_or("app");
        format!(
            "FUZEN_TOAST_OVERLAY:{app_id}:{}",
            self.config.corner.as_str()
        )
    }
}

/// Managed plugin state for the toast stack, config, and overlay window sizing.
pub struct NotificationsState {
    inner: Mutex<OverlayInner>,
}

impl NotificationsState {
    pub fn new(config: OverlayConfig) -> Self {
        Self {
            inner: Mutex::new(OverlayInner::new(config)),
        }
    }

    pub fn snapshot(&self) -> Vec<OverlayToast> {
        self.inner
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .stack
            .snapshot()
    }

    pub fn config(&self) -> OverlayConfig {
        self.inner
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .config
            .clone()
    }
}

/// Returns whether Windows allows showing non-intrusive notifications right now
/// (suppressing over fullscreen D3D games/videos, presentation mode, busy mode, or quiet hours).
pub fn allows_custom_notifications() -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Shell::{
            QUNS_ACCEPTS_NOTIFICATIONS, QUNS_APP, SHQueryUserNotificationState,
        };
        // SAFETY: standard read-only Win32 query returning a USER_NOTIFICATION_STATE value.
        match unsafe { SHQueryUserNotificationState() } {
            Ok(state) => state == QUNS_ACCEPTS_NOTIFICATIONS || state == QUNS_APP,
            Err(_) => true,
        }
    }
    #[cfg(not(windows))]
    {
        true
    }
}

/// Pushes a desktop notification into the coordinated overlay stack.
/// Returns `false` if suppressed by fullscreen/quiet mode (emitting `fuzen-notifications://missed`).
pub fn push<R: Runtime>(app: &AppHandle<R>, input: NotificationInput) -> bool {
    let Some(state) = app.try_state::<NotificationsState>() else {
        return false;
    };
    if !allows_custom_notifications() {
        let mut missed = input;
        if missed.app.is_none() {
            missed.app = state.config().app;
        }
        let _ = app.emit(MISSED_EVENT, &missed);
        return false;
    }
    state
        .inner
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .push(Instant::now(), input);
    schedule_sync_window(app, true, true);
    true
}

/// Dismisses one toast card without focusing the host app.
pub fn dismiss<R: Runtime>(app: &AppHandle<R>, id: u64) -> Vec<OverlayToast> {
    let Some(state) = app.try_state::<NotificationsState>() else {
        return Vec::new();
    };
    let (toasts, display) = state
        .inner
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .dismiss(id);
    let _ = app.emit_to(OVERLAY_LABEL, CHANGED_EVENT, &toasts);
    if matches!(display, OverlayDisplay::Hide) {
        schedule_sync_window(app, false, false);
    }
    toasts
}

/// Dismisses a toast card, focuses the host main window if present, and emits `fuzen-notifications://opened`.
pub fn open<R: Runtime>(app: &AppHandle<R>, id: u64, target: Option<NotificationTarget>) {
    let _ = dismiss(app, id);
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let focus_handle = handle.clone();
        let _ = run_on_main_and_wait(&handle, move || {
            if let Some(main) = focus_handle.get_webview_window("main") {
                let _ = main.unminimize();
                let _ = main.show();
                let _ = main.set_focus();
            }
        })
        .await;
        let _ = handle.emit(OPENED_EVENT, &target);
    });
}

/// Closes a toast and emits `ACTION_EVENT` for one of its buttons, without focusing the host app.
pub fn press_action<R: Runtime>(app: &AppHandle<R>, id: u64, action_id: String) {
    let Some(state) = app.try_state::<NotificationsState>() else {
        return;
    };
    let toast = state.snapshot().into_iter().find(|toast| toast.id == id);
    let Some(toast) = toast.filter(|toast| toast.actions.iter().any(|a| a.id == action_id)) else {
        return;
    };
    let _ = dismiss(app, id);
    let pressed = PressedAction {
        notification_id: id,
        action_id,
        target: toast.target,
    };
    let _ = app.emit(ACTION_EVENT, &pressed);
}

/// Updates overlay height from the WebView `ResizeObserver` and repositions cleanly.
pub fn resize<R: Runtime>(app: &AppHandle<R>, height: f64) {
    let Some(state) = app.try_state::<NotificationsState>() else {
        return;
    };
    state
        .inner
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .resize(height);
    schedule_sync_window(app, false, false);
}

/// Hides the overlay if the stack is empty.
pub fn hide_if_empty<R: Runtime>(app: &AppHandle<R>) {
    schedule_sync_window(app, false, false);
}

/// Updates runtime configuration and broadcasts it to the overlay WebView.
pub fn set_config<R: Runtime>(app: &AppHandle<R>, next: OverlayConfig) {
    let Some(state) = app.try_state::<NotificationsState>() else {
        return;
    };
    {
        let mut guard = state.inner.lock().unwrap_or_else(PoisonError::into_inner);
        guard.config = next.clone();
    }
    let _ = app.emit_to(OVERLAY_LABEL, CONFIG_CHANGED_EVENT, &next);
    schedule_sync_window(app, false, false);
}

/// Clears all queued toasts and destroys the overlay window.
pub fn clear_and_destroy<R: Runtime>(app: &AppHandle<R>) {
    if let Some(state) = app.try_state::<NotificationsState>() {
        state
            .inner
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clear();
    }
    #[cfg(windows)]
    win::broadcast_layout_changed(None);
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let hide_handle = handle.clone();
        let _ = run_on_main_and_wait(&handle, move || {
            if let Some(window) = hide_handle.get_webview_window(OVERLAY_LABEL) {
                hide_overlay_window(&window);
            }
        })
        .await;
        // `window.destroy()` MUST run off the main thread because `tauri-runtime-wry`
        // panics if `WindowMessage::Destroy` is handled directly on the main thread.
        if let Some(window) = handle.get_webview_window(OVERLAY_LABEL) {
            let _ = window.destroy();
        }
        #[cfg(windows)]
        win::broadcast_layout_changed(None);
    });
}

struct SyncRunGuard<R: Runtime> {
    app: AppHandle<R>,
    completed: bool,
}

impl<R: Runtime> Drop for SyncRunGuard<R> {
    fn drop(&mut self) {
        if !self.completed
            && let Some(state) = self.app.try_state::<NotificationsState>()
        {
            state
                .inner
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .sync_running = false;
        }
    }
}

async fn run_on_main_and_wait<R: Runtime, F>(app: &AppHandle<R>, task: F) -> bool
where
    F: FnOnce() + Send + 'static,
{
    let (tx, mut rx) = tauri::async_runtime::channel::<()>(1);
    if app
        .run_on_main_thread(move || {
            task();
            let _ = tx.try_send(());
        })
        .is_err()
    {
        return false;
    }
    rx.recv().await.is_some()
}

fn schedule_sync_window<R: Runtime>(
    app: &AppHandle<R>,
    create_if_needed: bool,
    emit_snapshot: bool,
) {
    let should_spawn = {
        let Some(state) = app.try_state::<NotificationsState>() else {
            return;
        };
        state
            .inner
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .queue_sync(create_if_needed, emit_snapshot)
    };
    if should_spawn {
        let handle = app.clone();
        tauri::async_runtime::spawn(run_sync_loop(handle));
    }
}

async fn run_sync_loop<R: Runtime>(handle: AppHandle<R>) {
    let mut guard = SyncRunGuard {
        app: handle.clone(),
        completed: false,
    };
    loop {
        let batch = {
            let Some(state) = handle.try_state::<NotificationsState>() else {
                break;
            };
            state
                .inner
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .take_sync_batch()
        };

        match batch.display {
            OverlayDisplay::Hide => {
                if handle.get_webview_window(OVERLAY_LABEL).is_some() {
                    let hide_handle = handle.clone();
                    let _ = run_on_main_and_wait(&handle, move || {
                        if let Some(window) = hide_handle.get_webview_window(OVERLAY_LABEL) {
                            hide_overlay_window(&window);
                        }
                    })
                    .await;
                }
            }
            OverlayDisplay::Show { height_logical } => {
                let mut newly_created = false;
                let existing = handle.get_webview_window(OVERLAY_LABEL);
                let window_ready = if existing.is_some() {
                    true
                } else if batch.create_if_needed {
                    let build_handle = handle.clone();
                    let build_url = batch.url.clone();
                    let build_title = batch.title.clone();
                    let created = tauri::async_runtime::spawn_blocking(move || {
                        build_overlay_window(&build_handle, &build_url, &build_title)
                    })
                    .await
                    .ok()
                    .flatten();
                    newly_created = created.is_some();
                    newly_created
                } else {
                    false
                };

                if window_ready {
                    let show_handle = handle.clone();
                    let show_title = batch.title.clone();
                    let corner = batch.corner;
                    let title_changed = batch.title_changed;
                    let applied = run_on_main_and_wait(&handle, move || {
                        if let Some(window) = show_handle.get_webview_window(OVERLAY_LABEL) {
                            if newly_created {
                                #[cfg(windows)]
                                win::prepare_overlay_hwnd(&window);
                            } else if title_changed {
                                let _ = window.set_title(&show_title);
                            }
                            position_and_show(&window, corner, height_logical);
                        }
                    })
                    .await;
                    if applied && let Some(state) = handle.try_state::<NotificationsState>() {
                        state
                            .inner
                            .lock()
                            .unwrap_or_else(PoisonError::into_inner)
                            .last_applied_title = Some(batch.title);
                    }
                }
            }
        }

        if let Some(toasts) = batch.snapshot {
            let _ = handle.emit_to(OVERLAY_LABEL, CHANGED_EVENT, &toasts);
        }

        let keep_going = handle
            .try_state::<NotificationsState>()
            .is_some_and(|state| {
                state
                    .inner
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .finish_sync_iteration()
            });
        if !keep_going {
            guard.completed = true;
            break;
        }
    }
}

fn build_overlay_window<R: Runtime>(
    app: &AppHandle<R>,
    overlay_url: &str,
    title: &str,
) -> Option<WebviewWindow<R>> {
    if let Some(existing) = app.get_webview_window(OVERLAY_LABEL) {
        return Some(existing);
    }
    let url = WebviewUrl::App(overlay_url.into());
    WebviewWindowBuilder::new(app, OVERLAY_LABEL, url)
        .title(title)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .inner_size(OVERLAY_WIDTH_LOGICAL, MAX_HEIGHT_LOGICAL)
        .build()
        .ok()
}

fn hide_overlay_window<R: Runtime>(window: &WebviewWindow<R>) {
    #[cfg(windows)]
    {
        if let Ok(hwnd) = window.hwnd() {
            let hwnd = windows::Win32::Foundation::HWND(hwnd.0 as _);
            if win::hide_hwnd(hwnd) {
                win::broadcast_layout_changed(Some(hwnd));
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = window.hide();
    }
}

fn position_and_show<R: Runtime>(window: &WebviewWindow<R>, corner: Corner, height_logical: f64) {
    #[cfg(windows)]
    {
        if let Ok(hwnd) = window.hwnd() {
            let hwnd = windows::Win32::Foundation::HWND(hwnd.0 as _);
            win::position_and_show_hwnd(hwnd, corner, height_logical);
        }
    }
    #[cfg(not(windows))]
    let _ = (window, corner, height_logical);
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::cell::Cell;
    use std::sync::OnceLock;
    use windows::Win32::Foundation::{
        CloseHandle, HANDLE, HWND, LPARAM, LRESULT, RECT, WAIT_ABANDONED, WAIT_OBJECT_0, WPARAM,
    };
    use windows::Win32::Graphics::Gdi::{
        CreateRectRgn, DeleteObject, GetWindowRgnBox, NULLREGION, RGN_ERROR, SetWindowRgn,
    };
    use windows::Win32::System::Threading::{CreateMutexW, ReleaseMutex, WaitForSingleObject};
    use windows::Win32::UI::HiDpi::GetDpiForWindow;
    use windows::Win32::UI::Shell::{
        DefSubclassProc, GetWindowSubclass, RemoveWindowSubclass, SetWindowSubclass,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GWL_EXSTYLE, GetPropW, GetWindowLongPtrW, GetWindowRect, GetWindowTextW,
        HWND_TOPMOST, IsWindowVisible, PostMessageW, RegisterWindowMessageW, RemovePropW,
        SPI_GETWORKAREA, SW_HIDE, SWP_FRAMECHANGED, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, SetPropW,
        SetWindowLongPtrW, SetWindowPos, ShowWindow, SystemParametersInfoW,
        USER_DEFAULT_SCREEN_DPI, WM_NCDESTROY, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
    };
    use windows::core::{BOOL, PCWSTR, w};

    use crate::layout::{
        PixelRect, PlacedOverlay, WorkArea, compute_overlay_geometry, next_turn, overlays_to_clear,
    };

    const SUBCLASS_ID: usize = 0x6675_6e6f;
    /// Other processes read it, so its name must not change.
    const TURN_PROPERTY: PCWSTR = w!("FUZEN_TOAST_TURN");
    const MUTEX_TIMEOUT_MS: u32 = 250;

    fn layout_changed_msg() -> u32 {
        static MSG: OnceLock<u32> = OnceLock::new();
        *MSG.get_or_init(|| {
            // SAFETY: registers a constant global window message name for zero-daemon reflow.
            unsafe { RegisterWindowMessageW(w!("FUZEN_TOAST_LAYOUT_CHANGED")) }
        })
    }

    struct MutexGuard(HANDLE);

    impl MutexGuard {
        fn try_acquire() -> Option<Self> {
            // SAFETY: opens or creates the per-session named layout mutex and waits briefly.
            unsafe {
                let handle =
                    CreateMutexW(None, false, w!("Local\\FuzenToastOverlayLayout")).ok()?;
                let wait = WaitForSingleObject(handle, MUTEX_TIMEOUT_MS);
                if wait == WAIT_OBJECT_0 || wait == WAIT_ABANDONED {
                    Some(Self(handle))
                } else {
                    let _ = CloseHandle(handle);
                    None
                }
            }
        }
    }

    impl Drop for MutexGuard {
        fn drop(&mut self) {
            // SAFETY: balances successful WaitForSingleObject and CreateMutexW ownership.
            unsafe {
                let _ = ReleaseMutex(self.0);
                let _ = CloseHandle(self.0);
            }
        }
    }

    struct SubclassData {
        corner: Cell<Corner>,
        height_logical: Cell<f64>,
    }

    pub(super) fn prepare_overlay_hwnd<R: Runtime>(window: &WebviewWindow<R>) {
        let Ok(raw) = window.hwnd() else {
            return;
        };
        let hwnd = HWND(raw.0 as _);
        // SAFETY: sets extended window styles and installs reflow subclass on our owned overlay HWND.
        unsafe {
            let current = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
            let next = current | WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0 | WS_EX_TOPMOST.0;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next as isize);
            let _ = SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED,
            );
            let data = Box::into_raw(Box::new(SubclassData {
                corner: Cell::new(Corner::Br),
                height_logical: Cell::new(DEFAULT_HEIGHT_LOGICAL),
            }));
            let _ = SetWindowSubclass(hwnd, Some(overlay_wnd_proc), SUBCLASS_ID, data as usize);
        }
    }

    unsafe extern "system" fn overlay_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _subclass_id: usize,
        ref_data: usize,
    ) -> LRESULT {
        let data = ref_data as *mut SubclassData;
        if msg == layout_changed_msg() && !data.is_null() {
            // SAFETY: `data` stays valid until `WM_NCDESTROY` removes this subclass.
            let (corner, height_logical) =
                unsafe { ((*data).corner.get(), (*data).height_logical.get()) };
            // SAFETY: only visible overlays need reflowing.
            if unsafe { IsWindowVisible(hwnd).as_bool() } {
                position_and_show_hwnd(hwnd, corner, height_logical);
            }
            return LRESULT(0);
        }
        if msg == WM_NCDESTROY {
            // SAFETY: cleans up subclass and frees the heap-allocated `SubclassData` once.
            unsafe {
                let _ = RemovePropW(hwnd, TURN_PROPERTY);
                let _ = RemoveWindowSubclass(hwnd, Some(overlay_wnd_proc), SUBCLASS_ID);
                if !data.is_null() {
                    drop(Box::from_raw(data));
                }
            }
        }
        // SAFETY: forwards unhandled messages to the next window procedure in the chain.
        unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
    }

    fn window_title(hwnd: HWND) -> Option<String> {
        let mut buf = [0u16; 256];
        // SAFETY: reads title text into our stack buffer.
        let len = unsafe { GetWindowTextW(hwnd, &mut buf) };
        if len <= 0 {
            return None;
        }
        Some(String::from_utf16_lossy(&buf[..len as usize]))
    }

    /// The band of a visible overlay that shows cards.
    fn placed_overlay(hwnd: HWND) -> Option<PlacedOverlay> {
        // SAFETY: read-only visibility, bounds and region inspection.
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() {
                return None;
            }
            let mut rect = RECT::default();
            GetWindowRect(hwnd, &mut rect).ok()?;
            let mut band = RECT::default();
            let kind = GetWindowRgnBox(hwnd, &mut band);
            let rect = if kind != RGN_ERROR && kind != NULLREGION {
                PixelRect {
                    left: rect.left + band.left,
                    top: rect.top + band.top,
                    right: rect.left + band.right,
                    bottom: rect.top + band.bottom,
                }
            } else {
                PixelRect {
                    left: rect.left,
                    top: rect.top,
                    right: rect.right,
                    bottom: rect.bottom,
                }
            };
            let turn = GetPropW(hwnd, TURN_PROPERTY).0 as isize;
            Some(PlacedOverlay {
                rect,
                turn: (turn > 0).then_some(turn),
                id: hwnd.0 as isize,
            })
        }
    }

    /// The other apps' visible overlays in `corner`.
    fn peer_overlays(self_hwnd: HWND, corner: Corner) -> Vec<(HWND, PlacedOverlay)> {
        struct Search {
            self_hwnd: HWND,
            suffix: String,
            peers: Vec<(HWND, PlacedOverlay)>,
        }

        unsafe extern "system" fn visit(hwnd: HWND, lparam: LPARAM) -> BOOL {
            // SAFETY: `lparam` points to the live `Search` struct on `peer_overlays`'s stack.
            let search = unsafe { &mut *(lparam.0 as *mut Search) };
            if hwnd == search.self_hwnd {
                return BOOL(1);
            }
            if let Some(placed) = placed_overlay(hwnd)
                && window_title(hwnd).is_some_and(|title| {
                    title.starts_with(OVERLAY_TITLE_PREFIX) && title.ends_with(&search.suffix)
                })
            {
                search.peers.push((hwnd, placed));
            }
            BOOL(1)
        }

        let mut search = Search {
            self_hwnd,
            suffix: format!(":{}", corner.as_str()),
            peers: Vec::new(),
        };
        // SAFETY: synchronous window enumeration; `search` outlives the call.
        unsafe {
            let _ = EnumWindows(Some(visit), LPARAM((&mut search as *mut Search) as isize));
        }
        search.peers
    }

    pub(super) fn broadcast_layout_changed(exclude: Option<HWND>) {
        let msg = layout_changed_msg();
        struct Targets {
            exclude: Option<HWND>,
            hwnds: Vec<HWND>,
        }
        unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
            // SAFETY: `lparam` points to `Targets` on caller's stack.
            let targets = unsafe { &mut *(lparam.0 as *mut Targets) };
            if targets.exclude == Some(hwnd) {
                return BOOL(1);
            }
            // SAFETY: read-only visibility and title check.
            unsafe {
                if IsWindowVisible(hwnd).as_bool()
                    && window_title(hwnd)
                        .is_some_and(|title| title.starts_with(OVERLAY_TITLE_PREFIX))
                {
                    targets.hwnds.push(hwnd);
                }
            }
            BOOL(1)
        }

        let mut targets = Targets {
            exclude,
            hwnds: Vec::new(),
        };
        // SAFETY: synchronous enumeration followed by async `PostMessageW`.
        unsafe {
            let _ = EnumWindows(
                Some(collect),
                LPARAM((&mut targets as *mut Targets) as isize),
            );
            for hwnd in targets.hwnds {
                let _ = PostMessageW(Some(hwnd), msg, WPARAM(0), LPARAM(0));
            }
        }
    }

    /// Asks the stacks farther from the corner to follow. Those nearer never depend on this one.
    fn tell_farther_overlays(own: PlacedOverlay, corner: Corner, peers: &[(HWND, PlacedOverlay)]) {
        for (hwnd, peer) in peers {
            if own.is_nearer(peer, corner) {
                // SAFETY: posts an argument-free registered message; a closed window just fails.
                unsafe {
                    let _ = PostMessageW(Some(*hwnd), layout_changed_msg(), WPARAM(0), LPARAM(0));
                }
            }
        }
    }

    pub(super) fn hide_hwnd(hwnd: HWND) -> bool {
        // SAFETY: clears WS_VISIBLE directly without letting tao overwrite WS_EX_NOACTIVATE.
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() {
                return false;
            }
            let _ = SetWindowPos(
                hwnd,
                None,
                0,
                0,
                0,
                0,
                SWP_HIDEWINDOW | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
            );
            let _ = ShowWindow(hwnd, SW_HIDE);
            let _ = RemovePropW(hwnd, TURN_PROPERTY);
            true
        }
    }

    pub(super) fn apply_overlay_region(hwnd: HWND, width: i32, rgn_top: i32, rgn_bottom: i32) {
        // SAFETY: updates the owned overlay HWND clipping region; Windows takes ownership of `rgn`
        // when `SetWindowRgn` returns non-zero.
        unsafe {
            let mut current = RECT::default();
            let current_type = GetWindowRgnBox(hwnd, &mut current);
            if current_type != RGN_ERROR
                && current_type != NULLREGION
                && current.left == 0
                && current.top == rgn_top
                && current.right == width
                && current.bottom == rgn_bottom
            {
                return;
            }
            let rgn = CreateRectRgn(0, rgn_top, width, rgn_bottom);
            if rgn.is_invalid() {
                return;
            }
            if SetWindowRgn(hwnd, Some(rgn), true) == 0 {
                let _ = DeleteObject(rgn.into());
            }
        }
    }

    pub(super) fn position_and_show_hwnd(hwnd: HWND, corner: Corner, height_logical: f64) {
        let _guard = MutexGuard::try_acquire();
        let mut stays_in_corner = true;
        // SAFETY: updates our owned subclass state if present so future reflow messages use the latest size/corner.
        unsafe {
            let mut ref_data = 0usize;
            if GetWindowSubclass(
                hwnd,
                Some(overlay_wnd_proc),
                SUBCLASS_ID,
                Some(&mut ref_data),
            )
            .as_bool()
                && ref_data != 0
            {
                let data = &*(ref_data as *const SubclassData);
                stays_in_corner = data.corner.replace(corner) == corner;
                data.height_logical.set(height_logical);
            }
        }
        // SAFETY: queries primary work area, coordinates peer overlay rects, clips visible band,
        // and keeps the overlay HWND fixed-height to prevent WebView2 resize/hover flashes.
        unsafe {
            let mut work_area = RECT::default();
            if SystemParametersInfoW(
                SPI_GETWORKAREA,
                0,
                Some((&mut work_area as *mut RECT).cast()),
                SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
            )
            .is_err()
            {
                return;
            }
            let dpi = match GetDpiForWindow(hwnd) {
                0 => USER_DEFAULT_SCREEN_DPI,
                dpi => dpi,
            };
            let scale = f64::from(dpi) / f64::from(USER_DEFAULT_SCREEN_DPI);
            let peers = peer_overlays(hwnd, corner);
            let before = placed_overlay(hwnd).filter(|_| stays_in_corner);
            let placed_peers: Vec<_> = peers.iter().map(|(_, peer)| *peer).collect();
            if before.is_none() {
                // Taken once and kept until it hides, whatever moves in between.
                let turn = HANDLE(next_turn(&placed_peers) as _);
                let _ = SetPropW(hwnd, TURN_PROPERTY, Some(turn));
            }
            let clear = overlays_to_clear(corner, before, &placed_peers);
            let geom = compute_overlay_geometry(
                WorkArea {
                    left: work_area.left,
                    top: work_area.top,
                    right: work_area.right,
                    bottom: work_area.bottom,
                },
                corner,
                (OVERLAY_WIDTH_LOGICAL * scale).round() as i32,
                (MAX_HEIGHT_LOGICAL * scale).round() as i32,
                (height_logical.clamp(MIN_HEIGHT_LOGICAL, MAX_HEIGHT_LOGICAL) * scale).round()
                    as i32,
                (EDGE_MARGIN_LOGICAL * scale).round() as i32,
                (STACK_GAP_LOGICAL * scale).round() as i32,
                &clear,
            );
            let visible = IsWindowVisible(hwnd).as_bool();
            let needs_pos = if visible {
                let mut current = RECT::default();
                GetWindowRect(hwnd, &mut current).is_err()
                    || current.left != geom.win_x
                    || current.top != geom.win_y
                    || (current.right - current.left) != geom.win_w
                    || (current.bottom - current.top) != geom.win_h
            } else {
                true
            };
            if !visible {
                apply_overlay_region(hwnd, geom.win_w, geom.rgn_top, geom.rgn_bottom);
            }
            if needs_pos {
                let _ = SetWindowPos(
                    hwnd,
                    Some(HWND_TOPMOST),
                    geom.win_x,
                    geom.win_y,
                    geom.win_w,
                    geom.win_h,
                    SWP_NOACTIVATE | SWP_SHOWWINDOW,
                );
            }
            if visible {
                apply_overlay_region(hwnd, geom.win_w, geom.rgn_top, geom.rgn_bottom);
            }
            let after = placed_overlay(hwnd);
            if before.is_some()
                && after != before
                && let Some(after) = after
            {
                tell_farther_overlays(after, corner, &peers);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_stack_rejects_stale_resizes_and_resets_height() {
        let mut inner = OverlayInner::new(OverlayConfig::default());
        assert_eq!(inner.display(), OverlayDisplay::Hide);
        assert_eq!(inner.resize(140.0), OverlayDisplay::Hide);
        assert_eq!(inner.height_logical, DEFAULT_HEIGHT_LOGICAL);

        let (toasts, display) = inner.push(Instant::now(), NotificationInput::info("Hi", "Body"));
        assert_eq!(toasts.len(), 1);
        assert_eq!(
            display,
            OverlayDisplay::Show {
                height_logical: DEFAULT_HEIGHT_LOGICAL
            }
        );

        assert_eq!(
            inner.resize(180.0),
            OverlayDisplay::Show {
                height_logical: 180.0
            }
        );
        let (remaining, after_dismiss) = inner.dismiss(toasts[0].id);
        assert!(remaining.is_empty());
        assert_eq!(after_dismiss, OverlayDisplay::Hide);
        assert_eq!(inner.height_logical, DEFAULT_HEIGHT_LOGICAL);
        assert_eq!(inner.resize(200.0), OverlayDisplay::Hide);
    }

    #[test]
    fn sync_coalesces_batches_tracks_titles_and_resets_on_clear() {
        let mut inner = OverlayInner::new(OverlayConfig::default());
        assert!(inner.queue_sync(true, true));
        assert!(!inner.queue_sync(false, false));
        assert!(inner.sync_dirty);

        let batch = inner.take_sync_batch();
        assert!(batch.create_if_needed);
        assert!(batch.title_changed);
        assert!(batch.snapshot.is_some());
        assert_eq!(batch.title, "FUZEN_TOAST_OVERLAY:app:br");
        assert!(!inner.finish_sync_iteration());
        assert!(!inner.sync_running);

        inner.last_applied_title = Some(batch.title);
        assert!(inner.queue_sync(false, false));
        let unchanged = inner.take_sync_batch();
        assert!(!unchanged.create_if_needed);
        assert!(!unchanged.title_changed);
        assert!(unchanged.snapshot.is_none());
        assert!(!inner.queue_sync(true, true));
        assert!(inner.finish_sync_iteration());
        let follow_up = inner.take_sync_batch();
        assert!(follow_up.create_if_needed);
        assert!(follow_up.snapshot.is_some());
        assert!(!inner.finish_sync_iteration());

        inner.config.corner = Corner::Tl;
        assert!(inner.queue_sync(false, false));
        let corner_batch = inner.take_sync_batch();
        assert!(corner_batch.title_changed);
        assert_eq!(corner_batch.title, "FUZEN_TOAST_OVERLAY:app:tl");
        inner.last_applied_title = Some(corner_batch.title);
        assert!(!inner.finish_sync_iteration());

        inner.clear();
        assert!(inner.last_applied_title.is_none());
    }

    #[cfg(windows)]
    #[test]
    fn win32_show_and_hide_preserves_non_activating_exstyles() {
        use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
        use windows::Win32::System::LibraryLoader::GetModuleHandleW;
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DestroyWindow, GWL_EXSTYLE, GWL_STYLE,
            GetWindowLongPtrW, HWND_TOPMOST, IsWindowVisible, RegisterClassExW, SWP_NOACTIVATE,
            SWP_SHOWWINDOW, SetWindowPos, WNDCLASSEXW, WS_EX_NOACTIVATE, WS_EX_NOREDIRECTIONBITMAP,
            WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP, WS_VISIBLE,
        };
        use windows::core::{PCWSTR, w};

        unsafe extern "system" fn test_wnd_proc(
            hwnd: HWND,
            msg: u32,
            wparam: WPARAM,
            lparam: LPARAM,
        ) -> LRESULT {
            // SAFETY: delegates directly to DefWindowProcW inside isolated test HWND.
            unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
        }

        struct HwndGuard(HWND);
        impl Drop for HwndGuard {
            fn drop(&mut self) {
                // SAFETY: destroys owned test HWND before test exits.
                unsafe {
                    let _ = DestroyWindow(self.0);
                }
            }
        }

        const TEST_CLASS: PCWSTR = w!("FUZEN_TOAST_OVERLAY_UNIT_TEST");
        // SAFETY: creates a minimal non-activating popup HWND strictly for unit testing.
        let hwnd = unsafe {
            let instance = GetModuleHandleW(None).unwrap();
            let class = WNDCLASSEXW {
                cbSize: size_of::<WNDCLASSEXW>() as u32,
                lpfnWndProc: Some(test_wnd_proc),
                hInstance: instance.into(),
                lpszClassName: TEST_CLASS,
                ..Default::default()
            };
            let _ = RegisterClassExW(&class);
            CreateWindowExW(
                WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOREDIRECTIONBITMAP,
                TEST_CLASS,
                PCWSTR::null(),
                WS_POPUP,
                0,
                0,
                1,
                1,
                None,
                None,
                Some(instance.into()),
                None,
            )
            .unwrap()
        };
        let _guard = HwndGuard(hwnd);

        // SAFETY: validates visibility toggle and extended styles on owned test HWND.
        unsafe {
            SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                0,
                0,
                1,
                1,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            )
            .unwrap();
            assert!(IsWindowVisible(hwnd).as_bool());

            assert!(win::hide_hwnd(hwnd));
            assert!(!win::hide_hwnd(hwnd));
            assert!(!IsWindowVisible(hwnd).as_bool());
            assert_eq!(GetWindowLongPtrW(hwnd, GWL_STYLE) as u32 & WS_VISIBLE.0, 0);
            let required = WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0 | WS_EX_TOPMOST.0;
            assert_eq!(
                GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32 & required,
                required
            );
        }
    }

    #[cfg(windows)]
    #[test]
    fn win32_apply_overlay_region_clips_to_visible_band() {
        use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
        use windows::Win32::Graphics::Gdi::{GetWindowRgnBox, NULLREGION, RGN_ERROR};
        use windows::Win32::System::LibraryLoader::GetModuleHandleW;
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DestroyWindow, RegisterClassExW, WNDCLASSEXW,
            WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
        };
        use windows::core::{PCWSTR, w};

        unsafe extern "system" fn test_wnd_proc(
            hwnd: HWND,
            msg: u32,
            wparam: WPARAM,
            lparam: LPARAM,
        ) -> LRESULT {
            // SAFETY: delegates directly to DefWindowProcW inside isolated test HWND.
            unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
        }

        struct HwndGuard(HWND);
        impl Drop for HwndGuard {
            fn drop(&mut self) {
                // SAFETY: destroys owned test HWND before test exits.
                unsafe {
                    let _ = DestroyWindow(self.0);
                }
            }
        }

        const TEST_CLASS: PCWSTR = w!("FUZEN_TOAST_REGION_UNIT_TEST");
        // SAFETY: creates a minimal popup HWND strictly for unit testing `SetWindowRgn`.
        let hwnd = unsafe {
            let instance = GetModuleHandleW(None).unwrap();
            let class = WNDCLASSEXW {
                cbSize: size_of::<WNDCLASSEXW>() as u32,
                lpfnWndProc: Some(test_wnd_proc),
                hInstance: instance.into(),
                lpszClassName: TEST_CLASS,
                ..Default::default()
            };
            let _ = RegisterClassExW(&class);
            CreateWindowExW(
                WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                TEST_CLASS,
                PCWSTR::null(),
                WS_POPUP,
                0,
                0,
                384,
                640,
                None,
                None,
                Some(instance.into()),
                None,
            )
            .unwrap()
        };
        let _guard = HwndGuard(hwnd);

        win::apply_overlay_region(hwnd, 384, 520, 640);
        let mut rgn_box = RECT::default();
        // SAFETY: queries the region box applied to our owned test HWND.
        let rgn_type = unsafe { GetWindowRgnBox(hwnd, &mut rgn_box) };
        assert_ne!(rgn_type, RGN_ERROR);
        assert_ne!(rgn_type, NULLREGION);
        assert_eq!(
            (rgn_box.left, rgn_box.top, rgn_box.right, rgn_box.bottom),
            (0, 520, 384, 640)
        );
    }
}
