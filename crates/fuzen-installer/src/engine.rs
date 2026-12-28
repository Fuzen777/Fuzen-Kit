//! Installs, upgrades, repairs, extracts and removes an app's files, shortcuts and Windows entry.
//!
//! Files are first extracted beside the app, then swapped in by renaming, so a failure at any point puts the previous
//! copy back. Removal only ever touches files the installer put there.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::thread::sleep;
use std::time::Duration;

use fuzen_launch::{
    AppMeta, DATA_FOLDER_NAME, DataLocationKind, InstallKind, META_FILE_NAME, UNINSTALLER_NAME,
    normalize_comparable_path, read_meta, write_meta_atomic,
};
use serde::{Deserialize, Serialize};

use crate::existing::{Existing, installed_files};
use crate::manifest::{Manifest, check_relative_path};
use crate::payload::{Payload, STAGING_PREFIX};
use crate::places::{Places, Scope};
use crate::registry;
use crate::shortcut;
use crate::{SetupError, SetupResult};

/// What to put where.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallRequest {
    /// A portable copy gets no shortcuts, uninstaller or Windows entry.
    pub portable: bool,
    pub scope: Scope,
    pub folder: PathBuf,
    /// Only for a folder with no copy in it yet: an existing copy keeps its data where it is.
    pub data_location: DataLocationKind,
    pub start_menu: bool,
    pub desktop: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UninstallRequest {
    pub scope: Scope,
    pub folder: PathBuf,
    /// The data beside the app is about to be deleted too, so nothing has to remember it.
    pub forget_local_data: bool,
}

/// A change that may run as administrator, in a process of its own.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "action")]
pub enum Change {
    Install(InstallRequest),
    Uninstall(UninstallRequest),
}

impl Change {
    pub fn scope(&self) -> Scope {
        match self {
            Self::Install(request) if request.portable => Scope::User,
            Self::Install(request) => request.scope,
            Self::Uninstall(request) => request.scope,
        }
    }
}

/// How a change ended when it didn't fail.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    /// Done, with sentences about small things that didn't work, such as a shortcut.
    Done(Vec<String>),
    Cancelled,
}

/// Gets the bytes done and the file being written. Returning `false` cancels, while that is still possible.
pub type Progress<'a> = &'a mut dyn FnMut(u64, &str) -> bool;

const RENAME_TRIES: u32 = 20;
const RENAME_WAIT: Duration = Duration::from_millis(150);

/// Renames, waiting out a virus scanner or indexer that holds the file for a moment.
fn rename_patiently(from: &Path, to: &Path) -> io::Result<()> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut tries = 0;
    loop {
        match fs::rename(from, to) {
            Err(error) if error.kind() != io::ErrorKind::NotFound && tries < RENAME_TRIES => {
                tries += 1;
                sleep(RENAME_WAIT);
            }
            result => return result,
        }
    }
}

fn exists(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok()
}

/// Files moved aside and put in place, able to undo both.
struct Swap<'a> {
    folder: &'a Path,
    old: PathBuf,
    set_aside: Vec<String>,
    placed: Vec<String>,
}

impl<'a> Swap<'a> {
    fn new(folder: &'a Path, staging: &Path) -> Self {
        Self {
            folder,
            old: staging.join("old"),
            set_aside: Vec::new(),
            placed: Vec::new(),
        }
    }

    fn set_aside(&mut self, path: &str) -> io::Result<()> {
        let current = self.folder.join(path);
        if exists(&current) {
            rename_patiently(&current, &self.old.join(path))?;
            self.set_aside.push(path.to_owned());
        }
        Ok(())
    }

    fn place(&mut self, new: &Path, path: &str) -> io::Result<()> {
        self.set_aside(path)?;
        rename_patiently(&new.join(path), &self.folder.join(path))?;
        self.placed.push(path.to_owned());
        Ok(())
    }

    fn undo(self) {
        for path in self.placed.iter().rev() {
            let _ = fs::remove_file(self.folder.join(path));
        }
        for path in self.set_aside.iter().rev() {
            let _ = rename_patiently(&self.old.join(path), &self.folder.join(path));
        }
        for path in self.placed.iter().rev() {
            remove_empty_parents(self.folder, path);
        }
    }
}

/// Removes the folders a file was in, up to the app's own, as long as they are empty.
fn remove_empty_parents(folder: &Path, path: &str) {
    let mut parent = Path::new(path).parent();
    while let Some(current) = parent.filter(|current| !current.as_os_str().is_empty()) {
        if fs::remove_dir(folder.join(current)).is_err() {
            return;
        }
        parent = current.parent();
    }
}

fn files_below(folder: &Path, prefix: &str, found: &mut Vec<String>) {
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let name = format!("{prefix}{}", entry.file_name().to_string_lossy());
        if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            files_below(&entry.path(), &format!("{name}\\"), found);
        } else {
            found.push(name);
        }
    }
}

/// Finishes what an interrupted run left: files it had moved aside go back when nothing replaced them.
fn clean_up_interrupted_runs(folder: &Path) {
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let is_staging = entry
            .file_name()
            .to_string_lossy()
            .starts_with(STAGING_PREFIX)
            && entry.file_type().is_ok_and(|kind| kind.is_dir());
        if !is_staging {
            continue;
        }
        let old = entry.path().join("old");
        let mut left = Vec::new();
        files_below(&old, "", &mut left);
        let mut all_back = true;
        for path in left {
            let target = folder.join(&path);
            if !exists(&target) {
                all_back &= rename_patiently(&old.join(&path), &target).is_ok();
            }
        }
        if all_back {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

/// Refuses folders an app must never be installed into directly.
pub fn check_folder(manifest: &Manifest, places: &Places, folder: &Path) -> SetupResult<()> {
    let refuse = |reason: &str| {
        Err(SetupError::with_detail(
            format!("{reason} Choose another folder."),
            folder.display(),
        ))
    };
    if !folder.is_absolute() || folder.parent().is_none() {
        return refuse("An app can't be installed there.");
    }
    if folder
        .components()
        .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return refuse("An app can't be installed there.");
    }
    let chosen = normalize_comparable_path(folder);
    let mut shared = vec![
        places.user_programs_folder.clone(),
        places.machine_programs_folder.clone(),
        places.user_start_menu.clone(),
        places.machine_start_menu.clone(),
        places.user_desktop.clone(),
        places.machine_desktop.clone(),
        places.roaming_data.clone(),
        places.local_data.clone(),
    ];
    shared.extend(std::env::var_os("USERPROFILE").map(PathBuf::from));
    let windows_folder = std::env::var_os("SystemRoot").map(PathBuf::from);
    if shared
        .iter()
        .any(|folder| normalize_comparable_path(folder) == chosen)
    {
        return refuse("That folder is shared by other apps.");
    }
    let is_inside = |outer: &Path| {
        let outer = normalize_comparable_path(outer);
        chosen == outer || chosen.starts_with(&format!("{outer}\\"))
    };
    if windows_folder.as_deref().is_some_and(is_inside) {
        return refuse("That folder belongs to Windows.");
    }
    // Uninstalling with "Delete My Data" would otherwise take the app's own folder with it, or the reverse.
    if places
        .app_data_folders(manifest)
        .iter()
        .any(|data| is_inside(data))
    {
        return refuse("That folder holds the app's data.");
    }
    if folder.exists() && !folder.is_dir() {
        return refuse("That isn't a folder.");
    }
    Ok(())
}

/// True when `folder` is missing, empty, or holds a copy of this app (or the data of one).
pub fn is_free_or_ours(manifest: &Manifest, folder: &Path) -> bool {
    let Ok(entries) = fs::read_dir(folder) else {
        return true;
    };
    let known = [
        manifest.main_exe.as_str(),
        META_FILE_NAME,
        UNINSTALLER_NAME,
        DATA_FOLDER_NAME,
    ];
    let mut names = entries
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .peekable();
    names.peek().is_none()
        || names.any(|name| known.iter().any(|known| known.eq_ignore_ascii_case(&name)))
}

/// Every program the app may be running from in `folder`.
pub fn programs_in(manifest: &Manifest, folder: &Path) -> Vec<PathBuf> {
    let mut names: Vec<String> = manifest
        .files
        .iter()
        .map(|file| file.path.clone())
        .chain(installed_files(folder))
        .filter(|path| path.to_ascii_lowercase().ends_with(".exe"))
        .chain([manifest.main_exe.clone()])
        .collect();
    names.sort();
    names.dedup();
    names.into_iter().map(|name| folder.join(name)).collect()
}

fn text_of(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

fn write_windows_entry(
    manifest: &Manifest,
    places: &Places,
    request: &InstallRequest,
) -> io::Result<()> {
    let key = places.app_key(manifest);
    let uninstaller = text_of(&request.folder.join(UNINSTALLER_NAME));
    let mut texts = vec![
        ("DisplayName", manifest.name.clone()),
        ("Publisher", manifest.publisher.clone()),
        (
            "DisplayIcon",
            text_of(&request.folder.join(&manifest.main_exe)),
        ),
        ("InstallLocation", text_of(&request.folder)),
        ("UninstallString", format!("\"{uninstaller}\"")),
        ("QuietUninstallString", format!("\"{uninstaller}\" /S")),
    ];
    if let Some(homepage) = &manifest.homepage {
        texts.push(("URLInfoAbout", homepage.clone()));
        texts.push(("URLUpdateInfo", homepage.clone()));
        texts.push(("HelpLink", homepage.clone()));
    }
    // The version goes last: it is what says the entry is complete.
    texts.push(("DisplayVersion", manifest.version.clone()));
    let size = u32::try_from(manifest.total_size() / 1024).unwrap_or(u32::MAX);
    for (name, value) in [("NoModify", 1), ("NoRepair", 1), ("EstimatedSize", size)] {
        registry::write_number(request.scope, &key, name, value)?;
    }
    for (name, value) in &texts {
        registry::write_text(request.scope, &key, name, value)?;
    }
    Ok(())
}

/// Forgets the folder Tauri's NSIS installer remembered.
fn delete_nsis_memory(manifest: &Manifest, places: &Places, scope: Scope) {
    let publisher = format!(r"{}\{}", places.software_key, manifest.publisher);
    let _ = registry::delete_key(scope, &format!(r"{publisher}\{}", manifest.name));
}

fn write_shortcuts(manifest: &Manifest, places: &Places, request: &InstallRequest) -> Vec<String> {
    let target = request.folder.join(&manifest.main_exe);
    [
        (
            request.start_menu,
            "Start Menu",
            places.start_menu_shortcut(manifest, request.scope),
        ),
        (
            request.desktop,
            "desktop",
            places.desktop_shortcut(manifest, request.scope),
        ),
    ]
    .into_iter()
    .filter(|(wanted, _, _)| *wanted)
    .filter_map(|(_, place, shortcut)| {
        shortcut::write(&shortcut, &target, &manifest.id)
            .err()
            .map(|error| format!("The {place} shortcut couldn't be created: {error}"))
    })
    .collect()
}

/// Installs, upgrades, repairs or extracts what `payload` holds. `program` is the setup program itself.
pub fn install(
    payload: &Payload,
    program: &Path,
    places: &Places,
    request: &InstallRequest,
    progress: Progress,
) -> SetupResult<Outcome> {
    let manifest = &payload.manifest;
    let folder = request.folder.as_path();
    if !payload.has_files() {
        return Err(SetupError::new("This program can only uninstall."));
    }
    check_folder(manifest, places, folder)?;
    if request.portable && folder.join(UNINSTALLER_NAME).exists() {
        return Err(SetupError::new(format!(
            "{} is installed in that folder. Choose another one for the portable copy.",
            manifest.name
        )));
    }
    let is_new_folder = !folder.exists();
    let cant_write = |error: io::Error| {
        SetupError::with_detail(
            "Setup couldn't write to the folder. Choose another one, then try again.",
            error,
        )
    };
    fs::create_dir_all(folder).map_err(cant_write)?;
    clean_up_interrupted_runs(folder);
    let staging = folder.join(format!("{STAGING_PREFIX}{}", std::process::id()));
    let result = install_from(payload, program, places, request, &staging, progress);
    // With files still in it after a failed undo, the next run puts them back.
    let is_undone = result.is_ok() || !has_files(&staging.join("old"));
    if is_undone {
        let _ = fs::remove_dir_all(&staging);
    }
    if is_new_folder && !matches!(result, Ok(Outcome::Done(_))) {
        let _ = fs::remove_dir(folder);
    }
    result
}

fn has_files(folder: &Path) -> bool {
    let mut found = Vec::new();
    files_below(folder, "", &mut found);
    !found.is_empty()
}

fn install_from(
    payload: &Payload,
    program: &Path,
    places: &Places,
    request: &InstallRequest,
    staging: &Path,
    progress: Progress,
) -> SetupResult<Outcome> {
    let manifest = &payload.manifest;
    let folder = request.folder.as_path();
    let new = staging.join("new");
    fs::create_dir_all(&new).map_err(|error| {
        SetupError::with_detail(
            "Setup couldn't write to the folder. Choose another one, then try again.",
            error,
        )
    })?;
    if !payload.extract(&new, progress)? {
        return Ok(Outcome::Cancelled);
    }
    let mut names: Vec<String> = manifest
        .files
        .iter()
        .map(|file| file.path.replace('/', "\\"))
        .collect();
    let obsolete: Vec<String> = installed_files(folder)
        .into_iter()
        .map(|path| path.replace('/', "\\"))
        .filter(|path| check_relative_path(path).is_ok())
        .filter(|path| !names.iter().any(|name| name.eq_ignore_ascii_case(path)))
        .collect();
    if !request.portable {
        payload
            .write_uninstaller(program, &new.join(UNINSTALLER_NAME))
            .map_err(|error| SetupError::with_detail("Couldn't write the uninstaller.", error))?;
        names.push(UNINSTALLER_NAME.to_owned());
    }

    let key = places.app_key(manifest);
    let previous_version = registry::read_text(request.scope, &key, "DisplayVersion");
    let previous_meta = read_meta(folder).ok().flatten();
    let mut swap = Swap::new(folder, staging);
    let steps = (|| -> SetupResult<()> {
        for path in &names {
            swap.place(&new, path).map_err(|error| {
                SetupError::with_detail(format!("Couldn't replace {path}."), error)
            })?;
        }
        for path in &obsolete {
            swap.set_aside(path).map_err(|error| {
                SetupError::with_detail(format!("Couldn't remove the old {path}."), error)
            })?;
        }
        write_meta_atomic(folder, &new_meta(request, previous_meta.as_ref(), folder)).map_err(
            |error| SetupError::with_detail("Couldn't save the app's install details.", error),
        )?;
        if !request.portable {
            write_windows_entry(manifest, places, request).map_err(|error| {
                SetupError::with_detail("Couldn't add the app to Windows' list.", error)
            })?;
        }
        Ok(())
    })();
    if let Err(error) = steps {
        swap.undo();
        match &previous_meta {
            Some(meta) => drop(write_meta_atomic(folder, meta)),
            None => drop(fs::remove_file(folder.join(META_FILE_NAME))),
        }
        if !request.portable {
            match &previous_version {
                Some(version) => drop(registry::write_text(
                    request.scope,
                    &key,
                    "DisplayVersion",
                    version,
                )),
                None => drop(registry::delete_key(request.scope, &key)),
            }
        }
        return Err(error);
    }
    for path in &obsolete {
        remove_empty_parents(folder, path);
    }
    if request.portable {
        return Ok(Outcome::Done(Vec::new()));
    }
    delete_nsis_memory(manifest, places, request.scope);
    Ok(Outcome::Done(write_shortcuts(manifest, places, request)))
}

/// An existing copy's data stays where it is. Otherwise a new install would leave it behind.
fn new_meta(request: &InstallRequest, previous: Option<&AppMeta>, folder: &Path) -> AppMeta {
    let mut meta = previous.cloned().unwrap_or_default();
    meta.install_kind = Some(if request.portable {
        InstallKind::Portable
    } else {
        InstallKind::Installed
    });
    if request.portable {
        meta.extra.remove("installScope");
    } else {
        meta.set_installed_for_all_users(request.scope == Scope::Machine);
    }
    if meta.data_location.is_none() {
        meta.data_location = Some(if folder.join(DATA_FOLDER_NAME).is_dir() {
            DataLocationKind::Local
        } else {
            request.data_location
        });
    }
    meta
}

/// Removes the app `manifest` lists from `request.folder`. The user's data is never touched here.
pub fn uninstall(
    manifest: &Manifest,
    places: &Places,
    request: &UninstallRequest,
) -> SetupResult<Outcome> {
    let folder = request.folder.as_path();
    check_folder(manifest, places, folder)?;
    clean_up_interrupted_runs(folder);
    let staging = folder.join(format!("{STAGING_PREFIX}{}", std::process::id()));
    let mut names: Vec<String> = manifest
        .files
        .iter()
        .map(|file| file.path.replace('/', "\\"))
        .collect();
    names.push(UNINSTALLER_NAME.to_owned());
    let mut swap = Swap::new(folder, &staging);
    for path in &names {
        if let Err(error) = swap.set_aside(path) {
            swap.undo();
            let _ = fs::remove_dir_all(&staging);
            return Err(SetupError::with_detail(
                format!("Couldn't remove {path}. Close anything using it, then try again."),
                error,
            ));
        }
    }

    // Shortcuts first: they are checked against the folder, whose path stays known.
    for scope in [Scope::User, Scope::Machine] {
        for shortcut in [
            places.start_menu_shortcut(manifest, scope),
            places.desktop_shortcut(manifest, scope),
        ] {
            let is_ours = shortcut::read_target(&shortcut).is_some_and(|target| {
                target.parent().is_some_and(|parent| {
                    normalize_comparable_path(parent) == normalize_comparable_path(folder)
                })
            });
            if is_ours {
                let _ = fs::remove_file(shortcut);
            }
        }
    }
    let key = places.app_key(manifest);
    let is_our_entry =
        registry::read_text(request.scope, &key, "InstallLocation").is_some_and(|location| {
            normalize_comparable_path(Path::new(location.trim().trim_matches('"')))
                == normalize_comparable_path(folder)
        });
    let mut notes = Vec::new();
    if is_our_entry && let Err(error) = registry::delete_key(request.scope, &key) {
        notes.push(format!(
            "{} may still show in Windows' list of apps: {error}",
            manifest.name
        ));
    }
    delete_nsis_memory(manifest, places, request.scope);

    for path in &names {
        remove_empty_parents(folder, path);
    }
    // Kept data beside the app needs the file that says so, for the next install to find it.
    if request.forget_local_data || !folder.join(DATA_FOLDER_NAME).is_dir() {
        let _ = fs::remove_file(folder.join(META_FILE_NAME));
    }
    move_running_program_away(&staging);
    if fs::remove_dir_all(&staging).is_err() {
        delete_after_restart(&staging);
    }
    let _ = fs::remove_dir(folder);
    Ok(Outcome::Done(notes))
}

/// A program can't delete itself while it runs, but it can be moved. As administrator, Windows deletes it at the next
/// restart; the app's folder is gone right away.
fn move_running_program_away(staging: &Path) {
    let own = staging.join("old").join(UNINSTALLER_NAME);
    let is_running = fs::remove_file(&own).is_err() && own.exists();
    if !is_running {
        return;
    }
    if let Some(windows_folder) = std::env::var_os("SystemRoot") {
        let parked = Path::new(&windows_folder)
            .join("Temp")
            .join(format!("fuzen-uninstall-{}.exe", std::process::id()));
        if fs::rename(&own, &parked).is_ok() {
            delete_after_restart(&parked);
            return;
        }
    }
    delete_after_restart(&own);
}

fn delete_after_restart(path: &Path) {
    use windows::Win32::Storage::FileSystem::{MOVEFILE_DELAY_UNTIL_REBOOT, MoveFileExW};
    use windows::core::{HSTRING, PCWSTR};
    // SAFETY: the path outlives the call, and a null destination asks for a deletion.
    let _ = unsafe {
        MoveFileExW(
            &HSTRING::from(path.as_os_str()),
            PCWSTR::null(),
            MOVEFILE_DELAY_UNTIL_REBOOT,
        )
    };
}

/// The request that upgrades or repairs `existing`, in place. An upgrade leaves shortcuts as the user has them; a
/// repair puts the Start Menu one back.
pub fn request_for_existing(
    manifest: &Manifest,
    places: &Places,
    existing: &Existing,
    repair: bool,
) -> InstallRequest {
    let has = |shortcut: PathBuf| shortcut.is_file();
    InstallRequest {
        portable: false,
        scope: existing.scope,
        folder: existing.folder.clone(),
        data_location: DataLocationKind::AppData,
        start_menu: repair || has(places.start_menu_shortcut(manifest, existing.scope)),
        desktop: has(places.desktop_shortcut(manifest, existing.scope)),
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use std::fs::OpenOptions;
    use std::os::windows::fs::OpenOptionsExt;
    use std::sync::atomic::{AtomicU32, Ordering};

    use super::*;
    use crate::data;
    use crate::existing;
    use crate::payload::tests::write_setup;

    static COUNTER: AtomicU32 = AtomicU32::new(0);

    /// Folders and registry keys of a test's own, gone when it ends.
    pub(crate) struct Sandbox {
        dir: tempfile::TempDir,
        pub(crate) places: Places,
        root_key: String,
    }

    impl Sandbox {
        pub(crate) fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let number = COUNTER.fetch_add(1, Ordering::SeqCst);
            let root_key = format!(r"Software\FuzenSetupTest-{}-{number}", std::process::id());
            let at = |name: &str| dir.path().join(name);
            let places = Places {
                uninstall_key: format!(r"{root_key}\Uninstall"),
                software_key: root_key.clone(),
                user_programs_folder: at("Programs"),
                machine_programs_folder: at("Program Files"),
                user_start_menu: at("Start Menu"),
                machine_start_menu: at("All Start Menu"),
                user_desktop: at("Desktop"),
                machine_desktop: at("Public Desktop"),
                roaming_data: at("Roaming"),
                local_data: at("Local"),
            };
            Self {
                dir,
                places,
                root_key,
            }
        }

        pub(crate) fn setup(&self, version: &str, files: &[(&str, &[u8])]) -> (Payload, PathBuf) {
            let program = self.dir.path().join(format!("setup-{version}.exe"));
            (write_setup(&program, version, files), program)
        }

        pub(crate) fn request(&self) -> InstallRequest {
            InstallRequest {
                portable: false,
                scope: Scope::User,
                folder: self.dir.path().join("Programs").join("Setup Test"),
                data_location: DataLocationKind::AppData,
                start_menu: true,
                desktop: false,
            }
        }

        fn install(
            &self,
            version: &str,
            files: &[(&str, &[u8])],
            request: &InstallRequest,
        ) -> SetupResult<Outcome> {
            let (payload, program) = self.setup(version, files);
            install(&payload, &program, &self.places, request, &mut |_, _| true)
        }
    }

    impl Drop for Sandbox {
        fn drop(&mut self) {
            let _ = registry::delete_key(Scope::User, &self.root_key);
        }
    }

    const DONE: SetupResult<Outcome> = Ok(Outcome::Done(Vec::new()));

    fn names_in(folder: &Path) -> Vec<String> {
        let mut names = Vec::new();
        files_below(folder, "", &mut names);
        names.sort();
        names
    }

    #[test]
    fn a_new_install_is_listed_and_can_be_removed() {
        let sandbox = Sandbox::new();
        let request = sandbox.request();
        let files: [(&str, &[u8]); 2] = [("SetupTest.exe", b"one"), (r"cli\tool.exe", b"tool")];
        assert_eq!(sandbox.install("1.0.0", &files, &request), DONE);
        assert_eq!(
            names_in(&request.folder),
            [
                ".meta.json",
                "SetupTest.exe",
                r"cli\tool.exe",
                "uninstall.exe"
            ]
        );
        let (payload, _) = sandbox.setup("1.0.0", &files);
        let manifest = &payload.manifest;
        let copy = existing::find(manifest, &sandbox.places, None).unwrap();
        assert_eq!(
            (copy.version.as_str(), &copy.folder),
            ("1.0.0", &request.folder)
        );
        let shortcut = sandbox.places.start_menu_shortcut(manifest, Scope::User);
        assert_eq!(
            shortcut::read_target(&shortcut).map(|path| normalize_comparable_path(&path)),
            Some(normalize_comparable_path(
                &request.folder.join("SetupTest.exe")
            ))
        );
        assert!(
            !sandbox
                .places
                .desktop_shortcut(manifest, Scope::User)
                .exists()
        );

        fs::write(request.folder.join("mine.txt"), "kept").unwrap();
        let removal = UninstallRequest {
            scope: Scope::User,
            folder: request.folder.clone(),
            forget_local_data: false,
        };
        assert_eq!(uninstall(manifest, &sandbox.places, &removal), DONE);
        assert_eq!(names_in(&request.folder), ["mine.txt"]);
        assert!(!request.folder.join("cli").exists());
        assert!(!shortcut.exists());
        assert_eq!(existing::find(manifest, &sandbox.places, None), None);
    }

    #[test]
    fn an_upgrade_keeps_data_and_choices_and_drops_old_files() {
        let sandbox = Sandbox::new();
        let request = InstallRequest {
            start_menu: false,
            desktop: true,
            data_location: DataLocationKind::Local,
            ..sandbox.request()
        };
        assert_eq!(
            sandbox.install(
                "1.0.0",
                &[("SetupTest.exe", b"one"), (r"old\a.dll", b"a")],
                &request
            ),
            DONE
        );
        let notes = request.folder.join("data").join("notes.db");
        fs::create_dir_all(notes.parent().unwrap()).unwrap();
        fs::write(&notes, "notes").unwrap();

        let (payload, program) = sandbox.setup("1.1.0", &[("SetupTest.exe", b"two")]);
        let copy = existing::find(&payload.manifest, &sandbox.places, None).unwrap();
        let upgrade = request_for_existing(&payload.manifest, &sandbox.places, &copy, false);
        assert!(!upgrade.start_menu && upgrade.desktop);
        assert_eq!(
            install(
                &payload,
                &program,
                &sandbox.places,
                &upgrade,
                &mut |_, _| true
            ),
            DONE
        );
        assert_eq!(
            fs::read(request.folder.join("SetupTest.exe")).unwrap(),
            b"two"
        );
        assert_eq!(
            names_in(&request.folder),
            [
                ".meta.json",
                "SetupTest.exe",
                r"data\notes.db",
                "uninstall.exe"
            ]
        );
        let meta = read_meta(&request.folder).unwrap().unwrap();
        assert_eq!(meta.data_location, Some(DataLocationKind::Local));
        assert_eq!(
            existing::find(&payload.manifest, &sandbox.places, None)
                .unwrap()
                .version,
            "1.1.0"
        );
        let repair = request_for_existing(&payload.manifest, &sandbox.places, &copy, true);
        assert!(repair.start_menu && repair.desktop);

        // Kept data keeps the file that says where it is, so a later install finds it.
        let removal = UninstallRequest {
            scope: Scope::User,
            folder: request.folder.clone(),
            forget_local_data: false,
        };
        assert_eq!(
            uninstall(&payload.manifest, &sandbox.places, &removal),
            DONE
        );
        assert_eq!(names_in(&request.folder), [".meta.json", r"data\notes.db"]);
        assert_eq!(
            data::data_location(&request.folder),
            DataLocationKind::Local
        );
    }

    #[test]
    fn a_locked_file_puts_the_old_version_back() {
        let sandbox = Sandbox::new();
        let request = sandbox.request();
        assert_eq!(
            sandbox.install(
                "1.0.0",
                &[("SetupTest.exe", b"one"), ("z.dll", b"old")],
                &request
            ),
            DONE
        );
        let lock = OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(request.folder.join("z.dll"))
            .unwrap();
        let error = sandbox
            .install(
                "2.0.0",
                &[
                    ("SetupTest.exe", b"two"),
                    ("new.dll", b"n"),
                    ("z.dll", b"new"),
                ],
                &request,
            )
            .unwrap_err();
        assert_eq!(error.message, "Couldn't replace z.dll.");
        drop(lock);
        assert_eq!(
            fs::read(request.folder.join("SetupTest.exe")).unwrap(),
            b"one"
        );
        assert_eq!(
            names_in(&request.folder),
            [".meta.json", "SetupTest.exe", "uninstall.exe", "z.dll"]
        );
        let (payload, _) = sandbox.setup("1.0.0", &[("SetupTest.exe", b"one")]);
        assert_eq!(
            existing::find(&payload.manifest, &sandbox.places, None)
                .unwrap()
                .version,
            "1.0.0"
        );
    }

    #[test]
    fn cancelling_a_new_install_leaves_nothing() {
        let sandbox = Sandbox::new();
        let request = sandbox.request();
        let (payload, program) = sandbox.setup("1.0.0", &[("SetupTest.exe", b"one")]);
        assert_eq!(
            install(
                &payload,
                &program,
                &sandbox.places,
                &request,
                &mut |_, _| false
            ),
            Ok(Outcome::Cancelled)
        );
        assert!(!request.folder.exists());
        assert_eq!(
            existing::find(&payload.manifest, &sandbox.places, None),
            None
        );
    }

    #[test]
    fn an_interrupted_run_is_finished_by_the_next() {
        let sandbox = Sandbox::new();
        let request = sandbox.request();
        assert_eq!(
            sandbox.install("1.0.0", &[("SetupTest.exe", b"one")], &request),
            DONE
        );
        let old = request.folder.join(".fuzen-setup-1").join("old");
        fs::create_dir_all(&old).unwrap();
        fs::rename(
            request.folder.join("SetupTest.exe"),
            old.join("SetupTest.exe"),
        )
        .unwrap();
        clean_up_interrupted_runs(&request.folder);
        assert_eq!(
            names_in(&request.folder),
            [".meta.json", "SetupTest.exe", "uninstall.exe"]
        );
    }

    #[test]
    fn a_portable_copy_leaves_windows_alone() {
        let sandbox = Sandbox::new();
        let request = InstallRequest {
            portable: true,
            folder: sandbox.dir.path().join("Portable"),
            data_location: DataLocationKind::Local,
            ..sandbox.request()
        };
        assert_eq!(
            sandbox.install("1.0.0", &[("SetupTest.exe", b"one")], &request),
            DONE
        );
        assert_eq!(names_in(&request.folder), [".meta.json", "SetupTest.exe"]);
        let meta = read_meta(&request.folder).unwrap().unwrap();
        assert_eq!(meta.install_kind, Some(InstallKind::Portable));
        assert_eq!(meta.data_location, Some(DataLocationKind::Local));
        let (payload, _) = sandbox.setup("1.0.0", &[("SetupTest.exe", b"one")]);
        assert_eq!(
            existing::find(&payload.manifest, &sandbox.places, None),
            None
        );
        assert!(!sandbox.places.user_start_menu.exists());

        let installed = sandbox.request();
        assert_eq!(
            sandbox.install("1.0.0", &[("SetupTest.exe", b"one")], &installed),
            DONE
        );
        let over_installed = InstallRequest {
            folder: installed.folder,
            ..request
        };
        assert!(
            sandbox
                .install("1.0.0", &[("SetupTest.exe", b"one")], &over_installed)
                .is_err()
        );
    }

    #[test]
    fn an_nsis_install_is_taken_over_where_it_is() {
        let sandbox = Sandbox::new();
        let folder = sandbox.dir.path().join("Local").join("Setup Test");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("SetupTest.exe"), "nsis app").unwrap();
        fs::write(folder.join("uninstall.exe"), "nsis uninstaller").unwrap();
        let (payload, program) = sandbox.setup("1.0.0", &[("SetupTest.exe", b"one")]);
        let key = sandbox.places.app_key(&payload.manifest);
        let quoted = |path: &Path| format!("\"{}\"", path.display());
        for (name, value) in [
            ("InstallLocation", quoted(&folder)),
            ("UninstallString", quoted(&folder.join("uninstall.exe"))),
            ("DisplayVersion", "0.9.0".to_owned()),
        ] {
            registry::write_text(Scope::User, &key, name, &value).unwrap();
        }
        let memory = format!(r"{}\Fuzen Test\Setup Test", sandbox.root_key);
        registry::write_text(Scope::User, &memory, "", &folder.to_string_lossy()).unwrap();

        let copy = existing::find(&payload.manifest, &sandbox.places, None).unwrap();
        assert_eq!((copy.version.as_str(), &copy.folder), ("0.9.0", &folder));
        let request = request_for_existing(&payload.manifest, &sandbox.places, &copy, false);
        assert_eq!(
            install(
                &payload,
                &program,
                &sandbox.places,
                &request,
                &mut |_, _| true
            ),
            DONE
        );
        assert_eq!(installed_files(&folder), ["SetupTest.exe"]);
        assert_eq!(registry::read_text(Scope::User, &memory, ""), None);
        assert_eq!(
            registry::read_text(Scope::User, &key, "InstallLocation").as_deref(),
            folder.to_str()
        );
    }

    #[test]
    fn data_is_found_and_deleted_only_where_it_is_used() {
        let sandbox = Sandbox::new();
        let request = sandbox.request();
        assert_eq!(
            sandbox.install("1.0.0", &[("SetupTest.exe", b"one")], &request),
            DONE
        );
        let (payload, _) = sandbox.setup("1.0.0", &[("SetupTest.exe", b"one")]);
        let used = sandbox.places.roaming_data.join("test.fuzen.setup");
        let left = request.folder.join("data");
        for folder in [&used, &left] {
            fs::create_dir_all(folder).unwrap();
            fs::write(folder.join("notes.db"), "12345").unwrap();
        }
        let mut permissions = fs::metadata(used.join("notes.db")).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(used.join("notes.db"), permissions).unwrap();
        let found = data::find(&payload.manifest, &sandbox.places, &request.folder);
        assert_eq!((found.size, &found.folders), (5, &vec![used.clone()]));
        assert_eq!(found.elsewhere, vec![left.clone()]);
        data::delete(&found).unwrap();
        assert!(!used.exists() && left.exists());
    }

    #[test]
    fn shared_folders_are_refused() {
        let sandbox = Sandbox::new();
        let (payload, _) = sandbox.setup("1.0.0", &[("SetupTest.exe", b"one")]);
        let places = &sandbox.places;
        let check = |folder: &Path| check_folder(&payload.manifest, places, folder);
        for folder in [
            Path::new(r"C:\"),
            Path::new("relative"),
            Path::new(r"C:\Windows\Apps"),
            &places.user_programs_folder,
            &places.roaming_data,
            &places.roaming_data.join("test.fuzen.setup"),
            &places.roaming_data.join("x").join(".."),
        ] {
            assert!(check(folder).is_err(), "{}", folder.display());
        }
        assert_eq!(
            check(&places.user_programs_folder.join("Setup Test")),
            Ok(())
        );
        assert!(is_free_or_ours(
            &payload.manifest,
            &sandbox.dir.path().join("missing")
        ));
        assert!(!is_free_or_ours(&payload.manifest, sandbox.dir.path()));
    }
}
