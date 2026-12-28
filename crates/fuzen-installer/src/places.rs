//! Where Windows keeps shortcuts, app data and the list of installed apps. Tests point these at their own folders and keys.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::UI::Shell::{
    FOLDERID_CommonPrograms, FOLDERID_Desktop, FOLDERID_LocalAppData, FOLDERID_ProgramFiles,
    FOLDERID_Programs, FOLDERID_PublicDesktop, FOLDERID_RoamingAppData, KF_FLAG_DEFAULT,
    SHGetKnownFolderPath,
};
use windows::core::GUID;

use crate::manifest::{DataRoot, Manifest, split_data_folder};
use crate::{SetupError, SetupResult};

/// Who an installed copy is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Scope {
    User,
    Machine,
}

#[derive(Debug, Clone)]
pub struct Places {
    /// Key holding one subkey per installed app, in `HKCU` or `HKLM`.
    pub uninstall_key: String,
    /// Key where Tauri's NSIS installer remembers folders, under `HKCU` or `HKLM`.
    pub software_key: String,
    pub user_programs_folder: PathBuf,
    pub machine_programs_folder: PathBuf,
    pub user_start_menu: PathBuf,
    pub machine_start_menu: PathBuf,
    pub user_desktop: PathBuf,
    pub machine_desktop: PathBuf,
    pub roaming_data: PathBuf,
    pub local_data: PathBuf,
}

fn known_folder(id: &GUID) -> SetupResult<PathBuf> {
    // SAFETY: Windows returns a NUL-terminated string that is freed once copied.
    unsafe {
        let raw = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None)
            .map_err(|error| SetupError::with_detail("Couldn't find a Windows folder.", error))?;
        let text = raw.to_string();
        CoTaskMemFree(Some(raw.0.cast()));
        text.map(PathBuf::from)
            .map_err(|error| SetupError::with_detail("Couldn't find a Windows folder.", error))
    }
}

impl Places {
    pub fn system() -> SetupResult<Self> {
        let local_data = known_folder(&FOLDERID_LocalAppData)?;
        Ok(Self {
            uninstall_key: r"Software\Microsoft\Windows\CurrentVersion\Uninstall".to_owned(),
            software_key: "Software".to_owned(),
            user_programs_folder: local_data.join("Programs"),
            machine_programs_folder: known_folder(&FOLDERID_ProgramFiles)?,
            user_start_menu: known_folder(&FOLDERID_Programs)?,
            machine_start_menu: known_folder(&FOLDERID_CommonPrograms)?,
            user_desktop: known_folder(&FOLDERID_Desktop)?,
            machine_desktop: known_folder(&FOLDERID_PublicDesktop)?,
            roaming_data: known_folder(&FOLDERID_RoamingAppData)?,
            local_data,
        })
    }

    pub fn app_key(&self, manifest: &Manifest) -> String {
        format!(r"{}\{}", self.uninstall_key, manifest.registry_key)
    }

    pub fn default_folder(&self, manifest: &Manifest, scope: Scope) -> PathBuf {
        match scope {
            Scope::User => self.user_programs_folder.join(&manifest.name),
            Scope::Machine => self.machine_programs_folder.join(&manifest.name),
        }
    }

    pub fn start_menu_shortcut(&self, manifest: &Manifest, scope: Scope) -> PathBuf {
        let folder = match scope {
            Scope::User => &self.user_start_menu,
            Scope::Machine => &self.machine_start_menu,
        };
        folder.join(format!("{}.lnk", manifest.name))
    }

    pub fn desktop_shortcut(&self, manifest: &Manifest, scope: Scope) -> PathBuf {
        let folder = match scope {
            Scope::User => &self.user_desktop,
            Scope::Machine => &self.machine_desktop,
        };
        folder.join(format!("{}.lnk", manifest.name))
    }

    /// The app's data folders outside its own folder.
    pub fn app_data_folders(&self, manifest: &Manifest) -> Vec<PathBuf> {
        manifest
            .data_folders
            .iter()
            .filter_map(|folder| split_data_folder(folder))
            .map(|(root, rest)| {
                let root: &Path = match root {
                    DataRoot::Roaming => &self.roaming_data,
                    DataRoot::Local => &self.local_data,
                };
                root.join(rest)
            })
            .collect()
    }
}
