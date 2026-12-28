//! What a setup program does from start to finish, with or without a window.

use std::fs;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use fuzen_launch::{
    DATA_FOLDER_NAME, DataLocationKind, META_FILE_NAME, UNINSTALLER_NAME,
    normalize_comparable_path, probe_writable,
};
use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_ABANDONED, WAIT_OBJECT_0};
use windows::Win32::System::Threading::{CreateMutexW, WaitForSingleObject};
use windows::Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MB_OK, MessageBoxW};
use windows::core::HSTRING;

use crate::cli::{Arguments, UNINSTALL_FROM_PREFIX};
use crate::data;
use crate::elevate;
use crate::engine::{
    self, Change, InstallRequest, Outcome, Progress, UninstallRequest, programs_in,
    request_for_existing,
};
use crate::existing::{self, Existing};
use crate::manifest::Manifest;
use crate::payload::Payload;
use crate::places::{Places, Scope};
use crate::processes::{ask_to_close, has_window, wait_for_exit, wait_until_closed};
use crate::{SetupError, SetupResult};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// How long the app may take for one of its own steps.
const HOOK_TIMEOUT: Duration = Duration::from_secs(60);
/// How long an updating app gets to close after it started this program.
const EXIT_TIMEOUT: Duration = Duration::from_secs(30);
/// How long an app asked to close gets.
pub const CLOSE_TIMEOUT: Duration = Duration::from_secs(15);

pub const EXIT_DONE: i32 = 0;
pub const EXIT_CANCELLED: i32 = 1;
pub const EXIT_FAILED: i32 = 2;

/// Everything a run needs to know about itself.
pub struct Session {
    pub payload: Payload,
    pub program: PathBuf,
    pub places: Places,
    pub arguments: Arguments,
    /// A folder of this run's own, deleted when it ends.
    pub work_folder: PathBuf,
}

impl Session {
    pub fn manifest(&self) -> &Manifest {
        &self.payload.manifest
    }
}

/// One setup at a time per app.
struct Lock(HANDLE);

impl Lock {
    fn take(manifest: &Manifest) -> Option<Self> {
        // SAFETY: the name outlives the call, and the handle is closed when the lock is dropped.
        unsafe {
            let name = HSTRING::from(format!(r"Local\fuzen-setup-{}", manifest.id));
            let handle = CreateMutexW(None, false, &name).ok()?;
            let result = WaitForSingleObject(handle, 5_000);
            if result == WAIT_OBJECT_0 || result == WAIT_ABANDONED {
                return Some(Self(handle));
            }
            let _ = CloseHandle(handle);
            None
        }
    }
}

impl Drop for Lock {
    fn drop(&mut self) {
        // SAFETY: the lock owns the handle. Closing it, then ending the thread, releases the mutex.
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

pub fn show_error(title: &str, error: &SetupError) {
    let text = match &error.detail {
        Some(detail) => format!("{}\n\n{detail}", error.message),
        None => error.message.clone(),
    };
    // SAFETY: both strings outlive the call.
    unsafe {
        MessageBoxW(
            None,
            &HSTRING::from(text),
            &HSTRING::from(title),
            MB_OK | MB_ICONERROR,
        );
    }
}

/// Runs the program and gives its exit code.
pub fn main() -> i32 {
    let arguments = Arguments::parse(std::env::args().skip(1));
    let is_quiet = arguments.silent || arguments.apply.is_some();
    match start(arguments) {
        Ok(code) => code,
        Err(error) => {
            if is_quiet {
                eprintln!("{}", error.full_text());
            } else {
                show_error("Setup", &error);
            }
            EXIT_FAILED
        }
    }
}

fn start(arguments: Arguments) -> SetupResult<i32> {
    let program = std::env::current_exe()
        .map_err(|error| SetupError::with_detail("Setup couldn't find itself.", error))?;
    let payload = Payload::read(&program)?.ok_or_else(|| {
        SetupError::new("This setup program has no app in it. Download it again.")
    })?;
    let places = Places::system()?;
    if let Some(order) = &arguments.apply {
        return elevate::apply(&payload, &program, &places, order).map(|()| EXIT_DONE);
    }
    if !payload.has_files() && arguments.uninstall_from.is_none() {
        return run_from_a_copy(&program);
    }
    let Some(_lock) = Lock::take(&payload.manifest) else {
        return Err(SetupError::new(format!(
            "{} is already being installed or removed.",
            payload.manifest.name
        )));
    };
    let work_folder = std::env::temp_dir().join(format!("fuzen-setup-{}", std::process::id()));
    fs::create_dir_all(&work_folder).map_err(|error| {
        SetupError::with_detail("Setup couldn't use the temporary folder.", error)
    })?;
    let session = Session {
        payload,
        program,
        places,
        arguments,
        work_folder,
    };
    let code = if session.arguments.silent {
        run_silently(&session)
    } else {
        crate::ui::run(&session)
    };
    delete_when_closed(&session.work_folder);
    if let Some(folder) = own_copy_folder(&session) {
        delete_when_closed(&folder);
    }
    code
}

const COPY_PREFIX: &str = "fuzen-uninstall-";

/// `uninstall.exe` can't delete itself while running, so it goes on from a copy in the temporary folder.
fn run_from_a_copy(program: &Path) -> SetupResult<i32> {
    let failed = |error: std::io::Error| {
        SetupError::with_detail("The uninstaller couldn't use the temporary folder.", error)
    };
    let folder = program
        .parent()
        .ok_or_else(|| SetupError::new("The uninstaller couldn't find the app's folder."))?;
    let copy_folder = std::env::temp_dir().join(format!("{COPY_PREFIX}{}", std::process::id()));
    fs::create_dir_all(&copy_folder).map_err(failed)?;
    let copy = copy_folder.join(UNINSTALLER_NAME);
    fs::copy(program, &copy).map_err(failed)?;
    Command::new(&copy)
        .arg(format!("{UNINSTALL_FROM_PREFIX}{}", folder.display()))
        .args(std::env::args().skip(1))
        .current_dir(std::env::temp_dir())
        .spawn()
        .map_err(failed)?;
    Ok(EXIT_DONE)
}

fn own_copy_folder(session: &Session) -> Option<PathBuf> {
    let folder = session.program.parent()?;
    let is_copy = session.arguments.uninstall_from.is_some()
        && folder
            .file_name()?
            .to_string_lossy()
            .starts_with(COPY_PREFIX)
        && normalize_comparable_path(folder.parent()?)
            == normalize_comparable_path(&std::env::temp_dir());
    is_copy.then(|| folder.to_path_buf())
}

/// Deletes one of this run's folders a few seconds after it ends, once its browser processes let go of it. The folder is
/// named relative to its parent, and its name is made of letters, digits and dashes, so nothing in it needs quoting.
fn delete_when_closed(folder: &Path) {
    if fs::remove_dir_all(folder).is_ok() {
        return;
    }
    let (Some(parent), Some(name)) = (folder.parent(), folder.file_name()) else {
        return;
    };
    let name = name.to_string_lossy();
    let _ = Command::new("cmd.exe")
        .raw_arg(format!(
            "/d /q /c for /l %i in (1,1,15) do if exist {name} (ping -n 2 127.0.0.1 >nul & rd /s /q {name} 2>nul)"
        ))
        .current_dir(parent)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
}

/// Runs the app for each of `commands`, one after the other. A step that fails never stops the setup.
fn run_app_steps(program: &Path, commands: &[Vec<String>]) {
    if !program.is_file() {
        return;
    }
    for arguments in commands {
        let Ok(mut child) = Command::new(program)
            .args(arguments)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
        else {
            continue;
        };
        let deadline = Instant::now() + HOOK_TIMEOUT;
        while Instant::now() < deadline && matches!(child.try_wait(), Ok(None)) {
            std::thread::sleep(Duration::from_millis(100));
        }
    }
}

/// Makes a change in this process.
pub fn apply_here(
    payload: &Payload,
    program: &Path,
    places: &Places,
    change: &Change,
    progress: Progress,
) -> SetupResult<Outcome> {
    match change {
        Change::Install(request) => engine::install(payload, program, places, request, progress),
        Change::Uninstall(request) => engine::uninstall(&payload.manifest, places, request),
    }
}

/// Whether making `change` means asking for administrator permission.
pub fn needs_admin(change: &Change) -> bool {
    change.scope() == Scope::Machine && !elevate::is_admin()
}

fn apply(session: &Session, change: &Change, progress: Progress) -> SetupResult<Outcome> {
    if !needs_admin(change) {
        return apply_here(
            &session.payload,
            &session.program,
            &session.places,
            change,
            progress,
        );
    }
    // The uninstaller in the app's folder runs as administrator, not its copy in the temporary folder.
    let program = match change {
        Change::Install(_) => session.program.clone(),
        Change::Uninstall(request) => request.folder.join(UNINSTALLER_NAME),
    };
    elevate::run(&program, change, progress)
}

/// Installs, then has the app do its own steps, plus those of the checked `integrations`.
pub fn install(
    session: &Session,
    request: &InstallRequest,
    integrations: &[String],
    progress: Progress,
) -> SetupResult<Outcome> {
    if let Ok(Some(previous)) = Payload::read(&request.folder.join(UNINSTALLER_NAME)) {
        let program = request.folder.join(&previous.manifest.main_exe);
        run_app_steps(&program, &previous.manifest.hooks.pre_upgrade);
    }
    let outcome = apply(session, &Change::Install(request.clone()), progress)?;
    if matches!(outcome, Outcome::Done(_)) && !request.portable {
        let manifest = session.manifest();
        let program = request.folder.join(&manifest.main_exe);
        run_app_steps(&program, &manifest.hooks.post_install);
        let chosen: Vec<Vec<String>> = manifest
            .integrations
            .iter()
            .filter(|integration| integrations.contains(&integration.id))
            .map(|integration| integration.args.clone())
            .collect();
        run_app_steps(&program, &chosen);
    }
    Ok(outcome)
}

/// The installed copy this uninstaller removes.
pub fn uninstall_target(session: &Session) -> Option<Existing> {
    let folder = session.arguments.uninstall_from.as_ref()?;
    let found = existing::find(session.manifest(), &session.places, Some(folder));
    let matches = |copy: &Existing| {
        normalize_comparable_path(&copy.folder) == normalize_comparable_path(folder)
    };
    // Windows may have lost its entry, after a reinstall for instance. The files can still go.
    Some(found.filter(matches).unwrap_or_else(|| Existing {
        scope: if probe_writable(folder).is_ok() {
            Scope::User
        } else {
            Scope::Machine
        },
        folder: folder.clone(),
        version: session.manifest().version.clone(),
    }))
}

/// Has the app clean up after itself, removes it, then deletes its data if `delete_data` says so.
pub fn uninstall(session: &Session, copy: &Existing, delete_data: bool) -> SetupResult<Outcome> {
    let manifest = session.manifest();
    let app_data = data::find(manifest, &session.places, &copy.folder);
    let local_data = copy.folder.join(DATA_FOLDER_NAME);
    let request = UninstallRequest {
        scope: copy.scope,
        folder: copy.folder.clone(),
        forget_local_data: delete_data && app_data.folders.contains(&local_data),
    };
    run_app_steps(
        &copy.folder.join(&manifest.main_exe),
        &manifest.hooks.pre_uninstall,
    );
    let outcome = apply(session, &Change::Uninstall(request), &mut |_, _| true)?;
    if delete_data && matches!(outcome, Outcome::Done(_)) {
        data::delete(&app_data)?;
        let _ = fs::remove_dir(&copy.folder);
    }
    Ok(outcome)
}

/// Waits for the app that started an update to close. `true` once no copy of it runs in `folder`.
pub fn wait_for_updating_app(session: &Session, folder: &Path) -> bool {
    if let Some(pid) = session.arguments.wait_pid {
        wait_for_exit(pid, EXIT_TIMEOUT);
    }
    wait_until_closed(&programs_in(session.manifest(), folder), EXIT_TIMEOUT)
}

/// Asks the app in `folder` to close, and waits for it.
pub fn close_app(session: &Session, folder: &Path) -> bool {
    let manifest = session.manifest();
    let programs = programs_in(manifest, folder);
    ask_to_close(
        &folder.join(&manifest.main_exe),
        &programs,
        &manifest.hooks.close,
    );
    wait_until_closed(&programs, CLOSE_TIMEOUT)
}

/// Whether the app in `folder` shows a window the user could close.
pub fn app_has_window(manifest: &Manifest, folder: &Path) -> bool {
    has_window(&programs_in(manifest, folder))
}

pub fn still_open(manifest: &Manifest, folder: &Path) -> SetupError {
    let name = &manifest.name;
    SetupError::new(if app_has_window(manifest, folder) {
        format!("{name} is still open. Close it, then try again.")
    } else {
        format!(
            "{name} is still running, but without a window. Quit it from its tray icon, or end it in Task Manager, then try again."
        )
    })
}

/// Opens the installed app, never as administrator.
pub fn open_app(session: &Session, folder: &Path, arguments: &[String]) {
    let program = folder.join(&session.manifest().main_exe);
    let mut command = if elevate::is_admin() && arguments.is_empty() {
        let mut explorer = Command::new("explorer.exe");
        explorer.arg(&program);
        explorer
    } else {
        let mut app = Command::new(&program);
        app.args(arguments);
        app
    };
    let _ = command.current_dir(folder).spawn();
}

/// What a run without choices installs: an update or upgrade where the app already is, else a new copy.
pub fn default_install(session: &Session) -> InstallRequest {
    let arguments = &session.arguments;
    let manifest = session.manifest();
    if !arguments.portable
        && let Some(copy) = existing::find(
            manifest,
            &session.places,
            arguments
                .update_folder
                .as_deref()
                .or(arguments.folder.as_deref()),
        )
    {
        return request_for_existing(manifest, &session.places, &copy, false);
    }
    let scope = if arguments.all_users && !arguments.portable {
        Scope::Machine
    } else {
        Scope::User
    };
    let folder = arguments.folder.clone().unwrap_or_else(|| {
        if arguments.portable {
            portable_folder(session)
        } else {
            session.places.default_folder(manifest, scope)
        }
    });
    InstallRequest {
        portable: arguments.portable,
        scope,
        folder,
        data_location: if arguments.portable {
            DataLocationKind::Local
        } else {
            DataLocationKind::AppData
        },
        start_menu: true,
        desktop: false,
    }
}

/// Beside the setup file, or on the desktop when that folder can't be written to.
pub fn portable_folder(session: &Session) -> PathBuf {
    let beside = session.program.parent().map(Path::to_path_buf);
    let parent = beside
        .filter(|folder| probe_writable(folder).is_ok())
        .unwrap_or_else(|| session.places.user_desktop.clone());
    parent.join(&session.manifest().name)
}

/// The data place a folder already decided on, by an earlier copy in it.
pub fn decided_data_location(folder: &Path) -> Option<DataLocationKind> {
    (folder.join(META_FILE_NAME).is_file() || folder.join(DATA_FOLDER_NAME).is_dir())
        .then(|| data::data_location(folder))
}

fn run_silently(session: &Session) -> SetupResult<i32> {
    if let Some(copy) = uninstall_target(session) {
        if !close_app(session, &copy.folder) {
            return Err(still_open(session.manifest(), &copy.folder));
        }
        // Data is only ever deleted by someone who saw what would go.
        return uninstall(session, &copy, false).map(exit_code);
    }
    let request = default_install(session);
    let is_closed = if session.arguments.update {
        wait_for_updating_app(session, &request.folder) || close_app(session, &request.folder)
    } else {
        close_app(session, &request.folder)
    };
    if !is_closed {
        return Err(still_open(session.manifest(), &request.folder));
    }
    let result = install(session, &request, &[], &mut |_, _| true);
    // A failed update put the old version back, so the app comes back either way.
    if session.arguments.relaunch {
        open_app(session, &request.folder, &session.arguments.app_arguments);
    }
    result.map(exit_code)
}

pub fn exit_code(outcome: Outcome) -> i32 {
    match outcome {
        Outcome::Done(_) => EXIT_DONE,
        Outcome::Cancelled => EXIT_CANCELLED,
    }
}
