//! The setup window: a small frameless window showing `ui-dist/index.html`, built from `ui/`.
//!
//! The page asks for things with `window.ipc.postMessage`, and is told things through `window.fuzenSetup`. All work happens
//! on other threads, so the window always answers.

use std::borrow::Cow;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use fuzen_launch::DataLocationKind;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::platform::run_return::EventLoopExtRunReturn;
use tao::platform::windows::{IconExtWindows, WindowBuilderExtWindows, WindowExtWindows};
use tao::window::{Icon, Window, WindowBuilder};
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Dwm::{
    DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DwmSetWindowAttribute,
};
use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance, CoTaskMemFree};
use windows::Win32::UI::Shell::{
    FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, FileOpenDialog, IFileOpenDialog, IShellItem,
    SHCreateItemFromParsingName, SIGDN_FILESYSPATH,
};
use windows::core::HSTRING;
use wry::http::Response;
use wry::{WebContext, WebViewBuilder};

use crate::data;
use crate::engine::{
    InstallRequest, Outcome, check_folder, is_free_or_ours, programs_in, request_for_existing,
};
use crate::existing::{self, Existing};
use crate::manifest::parse_version;
use crate::places::Scope;
use crate::processes::running;
use crate::run::{
    self, EXIT_CANCELLED, EXIT_DONE, EXIT_FAILED, Session, close_app, decided_data_location,
    default_install, open_app, still_open, uninstall_target, wait_for_updating_app,
};
use crate::shortcut::Com;
use crate::{SetupError, SetupResult};

const PAGE: &str = include_str!("../ui-dist/index.html");
const PAGE_ADDRESS: &str = "http://fuzen-setup.localhost/";
const WIDTH: f64 = 460.0;
const FIRST_HEIGHT: f64 = 340.0;
/// The window shows by then even if the page never says it is ready.
const SHOW_TIMEOUT: Duration = Duration::from_secs(10);

/// What the page asks for.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", tag = "type")]
enum Ask {
    Ready { height: f64 },
    Resize { height: f64 },
    Drag,
    Minimize,
    Close,
    Cancel,
    Browse { folder: PathBuf, portable: bool },
    Start(Start),
    OpenApp,
    OpenUninstaller,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Start {
    action: Action,
    #[serde(default)]
    close_app: bool,
    #[serde(default)]
    delete_data: bool,
    #[serde(default)]
    integrations: Vec<String>,
    /// The choices of a new copy.
    install: Option<InstallRequest>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Action {
    Install,
    Upgrade,
    Repair,
    Uninstall,
}

enum Signal {
    Ask(Ask),
    Tell(Value),
    /// The work is over, with the exit code it means and the folder of the app now in place.
    Finished {
        code: i32,
        folder: Option<PathBuf>,
    },
    Exit(i32),
    Show,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderInfo {
    path: PathBuf,
    free_bytes: Option<u64>,
    /// This user can't write there, so installing needs administrator permission.
    needs_admin: bool,
    problem: Option<String>,
    /// Where an earlier copy in that folder keeps its data. It stays there.
    data_location: Option<DataLocationKind>,
}

fn free_bytes(folder: &Path) -> Option<u64> {
    let folder = folder.ancestors().find(|folder| folder.is_dir())?;
    let mut free = 0;
    // SAFETY: the path and the number outlive the call.
    unsafe {
        GetDiskFreeSpaceExW(
            &HSTRING::from(folder.as_os_str()),
            Some(&mut free),
            None,
            None,
        )
        .ok()?;
    }
    Some(free)
}

fn describe_folder(session: &Session, folder: PathBuf) -> FolderInfo {
    let nearest = folder.ancestors().find(|folder| folder.is_dir());
    FolderInfo {
        free_bytes: free_bytes(&folder),
        needs_admin: nearest.is_none_or(|folder| fuzen_launch::probe_writable(folder).is_err()),
        problem: check_folder(session.manifest(), &session.places, &folder)
            .err()
            .map(|error| error.message),
        data_location: decided_data_location(&folder),
        path: folder,
    }
}

/// A picked folder with other things in it gets a folder of the app's own inside.
fn settle_folder(session: &Session, picked: PathBuf) -> PathBuf {
    let is_usable = is_free_or_ours(session.manifest(), &picked)
        && check_folder(session.manifest(), &session.places, &picked).is_ok();
    if is_usable {
        picked
    } else {
        picked.join(&session.manifest().name)
    }
}

/// Windows' own folder picker. It runs on a thread of its own, so the page keeps working under it.
fn pick_folder(owner: isize, start: &Path) -> Option<PathBuf> {
    let _com = Com::start();
    let start = start.ancestors().find(|folder| folder.is_dir());
    // SAFETY: COM is running on this thread, every string outlives its call, and the returned text is freed.
    unsafe {
        let dialog: IFileOpenDialog =
            CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).ok()?;
        let options = dialog.GetOptions().ok()?;
        dialog
            .SetOptions(options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM)
            .ok()?;
        if let Some(start) = start
            && let Ok(item) = SHCreateItemFromParsingName::<_, _, IShellItem>(
                &HSTRING::from(start.as_os_str()),
                None,
            )
        {
            let _ = dialog.SetFolder(&item);
        }
        dialog.Show(Some(HWND(owner as *mut _))).ok()?;
        let raw = dialog
            .GetResult()
            .ok()?
            .GetDisplayName(SIGDN_FILESYSPATH)
            .ok()?;
        let path = raw.to_string().ok().map(PathBuf::from);
        CoTaskMemFree(Some(raw.0.cast()));
        path
    }
}

/// What the page needs to draw itself, once.
fn first_state(session: &Session) -> Value {
    let manifest = session.manifest();
    let arguments = &session.arguments;
    let common = json!({
        "name": manifest.name,
        "version": manifest.version,
        "image": manifest.image,
        "signature": manifest.signature,
        "size": manifest.total_size(),
        "integrations": manifest.integrations.iter().map(|integration| json!({
            "id": integration.id,
            "label": integration.label,
            "default": integration.default,
        })).collect::<Vec<_>>(),
    });
    let mut state = if let Some(copy) = uninstall_target(session) {
        let found = data::find(manifest, &session.places, &copy.folder);
        json!({
            "mode": "uninstall",
            "needsAdmin": copy.scope == Scope::Machine,
            "data": {
                "folders": found.folders,
                "size": found.size,
                "elsewhere": found.elsewhere,
                "description": manifest.data_description,
            },
        })
    } else if arguments.passive {
        json!({ "mode": "progress" })
    } else {
        let places = &session.places;
        let existing = if arguments.portable {
            None
        } else {
            existing::find(manifest, places, arguments.folder.as_deref())
        };
        let folder = |scope| {
            let folder = arguments.folder.clone();
            describe_folder(
                session,
                folder.unwrap_or_else(|| places.default_folder(manifest, scope)),
            )
        };
        json!({
            "mode": "setup",
            "startPortable": arguments.portable,
            "startAllUsers": arguments.all_users,
            "folders": {
                "user": folder(Scope::User),
                "machine": folder(Scope::Machine),
                "portable": describe_folder(session, arguments.folder.clone().unwrap_or_else(|| run::portable_folder(session))),
            },
            "existing": existing.map(|copy| json!({
                "version": copy.version,
                "folder": copy.folder,
                "needsAdmin": copy.scope == Scope::Machine,
                "relation": match parse_version(&copy.version).cmp(&parse_version(&manifest.version)) {
                    std::cmp::Ordering::Less => "older",
                    std::cmp::Ordering::Equal => "same",
                    std::cmp::Ordering::Greater => "newer",
                },
            })),
        })
    };
    if let (Some(state), Value::Object(common)) = (state.as_object_mut(), common) {
        state.extend(common);
    }
    state
}

/// The work behind one click, on a thread of its own.
struct Worker<'a> {
    session: &'a Session,
    proxy: EventLoopProxy<Signal>,
    cancelled: Arc<AtomicBool>,
}

impl Worker<'_> {
    fn tell(&self, message: Value) {
        let _ = self.proxy.send_event(Signal::Tell(message));
    }

    fn finish(&self, code: i32, folder: Option<PathBuf>, message: Value) {
        let _ = self.proxy.send_event(Signal::Finished { code, folder });
        self.tell(message);
    }

    fn fail(&self, error: &SetupError) {
        self.finish(
            EXIT_FAILED,
            None,
            json!({ "type": "failed", "message": error.message, "detail": error.detail }),
        );
    }

    /// `false` while the app is open: the page then asks the user, or says it is still open.
    fn is_app_closed(&self, folder: &Path, close: bool) -> bool {
        if running(&programs_in(self.session.manifest(), folder)).is_empty() {
            return true;
        }
        if close {
            self.tell(json!({ "type": "closing" }));
            if close_app(self.session, folder) {
                return true;
            }
        }
        self.finish(
            EXIT_CANCELLED,
            None,
            json!({
                "type": "running",
                "stillOpen": close,
                "hasWindow": run::app_has_window(self.session.manifest(), folder),
            }),
        );
        false
    }

    fn install(&self, request: &InstallRequest, integrations: &[String]) -> SetupResult<Outcome> {
        let total = self.session.manifest().total_size().max(1);
        let is_elevated = run::needs_admin(&crate::engine::Change::Install(request.clone()));
        let mut last_percent = u64::MAX;
        self.tell(
            json!({ "type": "progress", "percent": 0, "file": "", "canCancel": !is_elevated }),
        );
        run::install(self.session, request, integrations, &mut |done, file| {
            let percent = done * 100 / total;
            if percent != last_percent {
                last_percent = percent;
                self.tell(json!({
                    "type": "progress",
                    "percent": percent,
                    "file": file,
                    // Past the last file, the old copy is being replaced: that either finishes or undoes itself.
                    "canCancel": !is_elevated && percent < 100,
                }));
            }
            !self.cancelled.load(Ordering::SeqCst)
        })
    }

    fn report(&self, result: SetupResult<Outcome>, folder: Option<PathBuf>) {
        match result {
            Ok(Outcome::Done(notes)) => {
                self.finish(EXIT_DONE, folder, json!({ "type": "done", "notes": notes }))
            }
            Ok(Outcome::Cancelled) => {
                self.finish(EXIT_CANCELLED, None, json!({ "type": "cancelled" }));
            }
            Err(error) => self.fail(&error),
        }
    }

    fn start(&self, start: &Start) {
        let session = self.session;
        if start.action == Action::Uninstall {
            let Some(copy) = uninstall_target(session) else {
                return self.fail(&SetupError::new("There is nothing to uninstall."));
            };
            if self.is_app_closed(&copy.folder, start.close_app) {
                self.tell(
                    json!({ "type": "progress", "percent": null, "file": "", "canCancel": false }),
                );
                self.report(run::uninstall(session, &copy, start.delete_data), None);
            }
            return;
        }
        let existing: Option<Existing> = existing::find(
            session.manifest(),
            &session.places,
            session.arguments.folder.as_deref(),
        );
        let request = match (start.action, existing, &start.install) {
            (Action::Install, _, Some(request)) => request.clone(),
            (Action::Upgrade | Action::Repair, Some(copy), _) => request_for_existing(
                session.manifest(),
                &session.places,
                &copy,
                start.action == Action::Repair,
            ),
            _ => {
                return self.fail(&SetupError::new(
                    "The installed copy is gone. Open setup again.",
                ));
            }
        };
        if self.is_app_closed(&request.folder, start.close_app) {
            let result = self.install(&request, &start.integrations);
            self.report(result, Some(request.folder));
        }
    }

    /// `/P`: an update the user started in the app, which has already closed itself.
    fn update(&self) {
        let request = default_install(self.session);
        let is_closed = if self.session.arguments.update {
            wait_for_updating_app(self.session, &request.folder)
        } else {
            true
        };
        if !is_closed && !close_app(self.session, &request.folder) {
            return self.fail(&still_open(self.session.manifest(), &request.folder));
        }
        let result = self.install(&request, &[]);
        let is_done = matches!(result, Ok(Outcome::Done(_)));
        if self.session.arguments.relaunch && !matches!(result, Ok(Outcome::Cancelled)) {
            open_app(
                self.session,
                &request.folder,
                &self.session.arguments.app_arguments,
            );
        }
        if is_done {
            let _ = self.proxy.send_event(Signal::Exit(EXIT_DONE));
        } else {
            self.report(result, None);
        }
    }
}

fn round_corners(window: &Window) {
    let preference = DWMWCP_ROUND;
    // SAFETY: the value and its size match what the attribute takes. Windows 10 doesn't know it, and says so.
    unsafe {
        let _ = DwmSetWindowAttribute(
            HWND(window.hwnd() as *mut _),
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&raw const preference).cast(),
            size_of_val(&preference) as u32,
        );
    }
}

fn center(window: &Window) {
    if let Some(monitor) = window.current_monitor() {
        let (screen, own) = (monitor.size(), window.outer_size());
        let x = monitor.position().x + (screen.width as i32 - own.width as i32) / 2;
        let y = monitor.position().y + (screen.height as i32 - own.height as i32) / 2;
        window.set_outer_position(tao::dpi::PhysicalPosition::new(x, y));
    }
}

/// Shows the window until the user is done, and gives the exit code.
pub fn run(session: &Session) -> SetupResult<i32> {
    crate::webview::ensure(session)?;
    let failed = |error: &dyn ToString| {
        SetupError::with_detail("The setup window couldn't open.", error.to_string())
    };
    let is_uninstall = session.arguments.uninstall_from.is_some();
    let title = if is_uninstall {
        format!("Uninstall {}", session.manifest().name)
    } else {
        format!("{} Setup", session.manifest().name)
    };
    let mut event_loop = EventLoopBuilder::<Signal>::with_user_event().build();
    let icon = Icon::from_resource(1, None).ok();
    let window = WindowBuilder::new()
        .with_title(&title)
        .with_decorations(false)
        .with_undecorated_shadow(true)
        .with_resizable(false)
        .with_visible(false)
        .with_window_icon(icon.clone())
        .with_taskbar_icon(icon)
        .with_inner_size(LogicalSize::new(WIDTH, FIRST_HEIGHT))
        .build(&event_loop)
        .map_err(|error| failed(&error))?;
    round_corners(&window);

    let mut state = first_state(session);
    state["title"] = json!(title);
    let proxy = event_loop.create_proxy();
    let asks = event_loop.create_proxy();
    let mut context = WebContext::new(Some(session.work_folder.join("webview")));
    let web_view = WebViewBuilder::new_with_web_context(&mut context)
        .with_custom_protocol("fuzen-setup".to_owned(), |_, _| {
            Response::builder()
                .header("Content-Type", "text/html; charset=utf-8")
                .header(
                    "Content-Security-Policy",
                    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:",
                )
                .body(Cow::Borrowed(PAGE.as_bytes()))
                .unwrap_or_default()
        })
        .with_initialization_script(format!("window.fuzenSetupState = {state};"))
        .with_ipc_handler(move |request| {
            if let Ok(ask) = serde_json::from_str::<Ask>(request.body()) {
                let _ = asks.send_event(Signal::Ask(ask));
            }
        })
        .with_navigation_handler(|address| address.starts_with(PAGE_ADDRESS))
        .with_devtools(cfg!(debug_assertions))
        .with_hotkeys_zoom(false)
        .with_url(PAGE_ADDRESS)
        .build(&window)
        .map_err(|error| failed(&error))?;

    let timer = proxy.clone();
    std::thread::spawn(move || {
        std::thread::sleep(SHOW_TIMEOUT);
        let _ = timer.send_event(Signal::Show);
    });

    let cancelled = Arc::new(AtomicBool::new(false));
    let mut is_working = false;
    let mut is_closing = false;
    let mut last_code = EXIT_CANCELLED;
    let mut installed_folder: Option<PathBuf> = None;
    let code = std::thread::scope(|threads| {
        let worker = || Worker {
            session,
            proxy: proxy.clone(),
            cancelled: cancelled.clone(),
        };
        event_loop.run_return(|event, _, control_flow| {
            *control_flow = ControlFlow::Wait;
            let show = |height: Option<f64>| {
                if let Some(height) = height {
                    window.set_inner_size(LogicalSize::new(WIDTH, height.clamp(120.0, 900.0)));
                }
                if !window.is_visible() {
                    center(&window);
                    window.set_visible(true);
                    window.set_focus();
                }
            };
            let mut request_close = || {
                if is_working {
                    // Ends once the work has stopped, or has finished if it was too late to stop.
                    is_closing = true;
                    cancelled.store(true, Ordering::SeqCst);
                    None
                } else {
                    Some(last_code)
                }
            };
            match event {
                Event::WindowEvent {
                    event: WindowEvent::CloseRequested,
                    ..
                }
                | Event::UserEvent(Signal::Ask(Ask::Close)) => {
                    if let Some(code) = request_close() {
                        *control_flow = ControlFlow::ExitWithCode(code);
                    }
                }
                Event::UserEvent(Signal::Exit(code)) => {
                    *control_flow = ControlFlow::ExitWithCode(code);
                }
                Event::UserEvent(Signal::Show) => show(None),
                Event::UserEvent(Signal::Tell(message)) => {
                    let _ = web_view.evaluate_script(&format!("window.fuzenSetup?.({message})"));
                }
                Event::UserEvent(Signal::Finished { code, folder }) => {
                    is_working = false;
                    last_code = code;
                    installed_folder = folder.or(installed_folder.take());
                    if is_closing {
                        *control_flow = ControlFlow::ExitWithCode(code);
                    }
                }
                Event::UserEvent(Signal::Ask(ask)) => match ask {
                    Ask::Ready { height } => {
                        show(Some(height));
                        if session.arguments.passive && !is_uninstall && !is_working {
                            is_working = true;
                            let worker = worker();
                            threads.spawn(move || worker.update());
                        }
                    }
                    Ask::Resize { height } => {
                        window.set_inner_size(LogicalSize::new(WIDTH, height.clamp(120.0, 900.0)));
                    }
                    Ask::Drag => {
                        let _ = window.drag_window();
                    }
                    Ask::Minimize => window.set_minimized(true),
                    Ask::Cancel => cancelled.store(true, Ordering::SeqCst),
                    Ask::Browse { folder, portable } => {
                        let owner = window.hwnd() as isize;
                        let proxy = proxy.clone();
                        threads.spawn(move || {
                            let picked = pick_folder(owner, &folder)
                                .map(|picked| settle_folder(session, picked))
                                .map(|picked| describe_folder(session, picked));
                            let _ = proxy.send_event(Signal::Tell(json!({
                                "type": "folder",
                                "portable": portable,
                                "folder": picked,
                            })));
                        });
                    }
                    Ask::Start(start) if !is_working => {
                        is_working = true;
                        cancelled.store(false, Ordering::SeqCst);
                        let worker = worker();
                        threads.spawn(move || worker.start(&start));
                    }
                    Ask::Start(_) | Ask::Close => {}
                    Ask::OpenApp => {
                        if let Some(folder) = &installed_folder {
                            open_app(session, folder, &[]);
                        }
                        *control_flow = ControlFlow::ExitWithCode(last_code);
                    }
                    Ask::OpenUninstaller => {
                        if let Some(copy) = existing::find(
                            session.manifest(),
                            &session.places,
                            session.arguments.folder.as_deref(),
                        ) {
                            let _ = std::process::Command::new(
                                copy.folder.join(fuzen_launch::UNINSTALLER_NAME),
                            )
                            .spawn();
                        }
                        *control_flow = ControlFlow::ExitWithCode(EXIT_CANCELLED);
                    }
                },
                _ => {}
            }
        })
    });
    drop(web_view);
    Ok(code)
}
