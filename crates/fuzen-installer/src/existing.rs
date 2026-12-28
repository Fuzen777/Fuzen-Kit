//! Finds the copy of the app Windows already lists as installed, by this installer or by Tauri's NSIS one.

use std::path::{Path, PathBuf};

use fuzen_launch::{
    UNINSTALLER_NAME, extract_exe_from_uninstall_string, normalize_comparable_path,
};

use crate::manifest::Manifest;
use crate::payload::Payload;
use crate::places::{Places, Scope};
use crate::registry::read_text;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Existing {
    pub scope: Scope,
    pub folder: PathBuf,
    pub version: String,
}

fn find_in(manifest: &Manifest, places: &Places, scope: Scope) -> Option<Existing> {
    let key = places.app_key(manifest);
    let folder = read_text(scope, &key, "InstallLocation")
        .map(|location| PathBuf::from(location.trim().trim_matches('"')))
        .filter(|folder| folder.is_absolute())
        .or_else(|| {
            let command = read_text(scope, &key, "UninstallString")?;
            let program = extract_exe_from_uninstall_string(&command)?;
            program.parent().map(Path::to_path_buf)
        })?;
    // An entry whose files are gone is a leftover: a fresh install replaces it.
    let is_there =
        folder.join(&manifest.main_exe).is_file() || folder.join(UNINSTALLER_NAME).is_file();
    is_there.then(|| Existing {
        scope,
        folder,
        version: read_text(scope, &key, "DisplayVersion").unwrap_or_default(),
    })
}

/// The installed copy. With one for this user and one for everybody, the one in `preferred_folder` wins, then the user's.
pub fn find(
    manifest: &Manifest,
    places: &Places,
    preferred_folder: Option<&Path>,
) -> Option<Existing> {
    let found: Vec<Existing> = [Scope::User, Scope::Machine]
        .into_iter()
        .filter_map(|scope| find_in(manifest, places, scope))
        .collect();
    let preferred = preferred_folder.and_then(|folder| {
        let folder = normalize_comparable_path(folder);
        found
            .iter()
            .find(|copy| normalize_comparable_path(&copy.folder) == folder)
    });
    preferred.or_else(|| found.first()).cloned()
}

/// The files this installer put in `folder` last time, from its `uninstall.exe`. Empty for an NSIS install.
pub fn installed_files(folder: &Path) -> Vec<String> {
    Payload::read(&folder.join(UNINSTALLER_NAME))
        .ok()
        .flatten()
        .map(|payload| {
            payload
                .manifest
                .files
                .into_iter()
                .map(|file| file.path)
                .collect()
        })
        .unwrap_or_default()
}
