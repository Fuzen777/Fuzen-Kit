//! The user's data at uninstall time: where it is, how big, and deleting it when asked to.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::thread::sleep;
use std::time::Duration;

use fuzen_launch::{DATA_FOLDER_NAME, DataLocationKind, read_meta};

use crate::manifest::Manifest;
use crate::places::Places;
use crate::{SetupError, SetupResult};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AppData {
    /// Folders the app uses, that exist.
    pub folders: Vec<PathBuf>,
    pub size: u64,
    /// Data left in the place the app no longer uses, after its data was moved. Never deleted.
    pub elsewhere: Vec<PathBuf>,
}

/// A link's own size is nothing: what it points to isn't the app's.
fn is_real_folder(path: &Path) -> bool {
    use std::os::windows::fs::MetadataExt;
    const REPARSE_POINT: u32 = 0x400;
    fs::symlink_metadata(path)
        .is_ok_and(|data| data.is_dir() && data.file_attributes() & REPARSE_POINT == 0)
}

fn size_of_folder(folder: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(folder) else {
        return 0;
    };
    entries
        .flatten()
        .map(|entry| {
            let path = entry.path();
            if is_real_folder(&path) {
                size_of_folder(&path)
            } else {
                fs::symlink_metadata(&path).map_or(0, |data| data.len())
            }
        })
        .sum()
}

/// Where the copy in `folder` keeps its data, by the same rule the app follows.
pub fn data_location(folder: &Path) -> DataLocationKind {
    read_meta(folder)
        .ok()
        .flatten()
        .and_then(|meta| meta.data_location)
        .unwrap_or(if folder.join(DATA_FOLDER_NAME).is_dir() {
            DataLocationKind::Local
        } else {
            DataLocationKind::AppData
        })
}

pub fn find(manifest: &Manifest, places: &Places, folder: &Path) -> AppData {
    let real = |folders: Vec<PathBuf>| -> Vec<PathBuf> {
        folders
            .into_iter()
            .filter(|folder| is_real_folder(folder))
            .collect()
    };
    let local = real(vec![folder.join(DATA_FOLDER_NAME)]);
    let app_data = real(places.app_data_folders(manifest));
    let (folders, elsewhere) = match data_location(folder) {
        DataLocationKind::Local => (local, app_data),
        DataLocationKind::AppData => (app_data, local),
    };
    AppData {
        size: folders.iter().map(|folder| size_of_folder(folder)).sum(),
        folders,
        elsewhere,
    }
}

/// Read-only files can't be deleted as they are. Links are left alone, so nothing outside the folder changes.
fn clear_read_only(folder: &Path) {
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let path = entry.path();
        if is_real_folder(&path) {
            clear_read_only(&path);
        } else if let Ok(data) = fs::symlink_metadata(&path)
            && data.permissions().readonly()
            && data.is_file()
        {
            let mut permissions = data.permissions();
            #[expect(clippy::permissions_set_readonly_false, reason = "Windows only")]
            permissions.set_readonly(false);
            let _ = fs::set_permissions(&path, permissions);
        }
    }
}

/// The app's browser processes may hold files for a few seconds after its window is gone.
fn delete_patiently(folder: &Path) -> io::Result<()> {
    clear_read_only(folder);
    let mut tries = 0;
    loop {
        match fs::remove_dir_all(folder) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
            Err(_) if tries < 25 => {
                tries += 1;
                sleep(Duration::from_millis(200));
            }
            result => return result,
        }
    }
}

/// Deletes the folders `find` gave.
pub fn delete(data: &AppData) -> SetupResult<()> {
    for folder in &data.folders {
        delete_patiently(folder).map_err(|error| {
            SetupError::with_detail(
                format!("Couldn't delete all of {}.", folder.display()),
                error,
            )
        })?;
    }
    Ok(())
}
