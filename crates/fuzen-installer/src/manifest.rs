//! What an app tells the installer about itself. `SourceManifest` is the file kept in the app's repo; `Manifest` is what
//! `fuzen-pack` embeds in the setup program.

use std::path::{Component, Path};

use serde::{Deserialize, Serialize};

use crate::{SetupError, SetupResult};

/// The app's colors, as in `DESIGN.md`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Signature {
    pub fill: String,
    pub fill_hover: String,
    pub text: String,
}

/// A checkbox on the install window for something the app itself turns on, such as its right-click menu entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Integration {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub default: bool,
    /// Arguments the installed app is run with when the box is checked.
    pub args: Vec<String>,
}

/// The arguments of each run of the app a step needs, in order. An empty list skips the step.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Hooks {
    /// Run by the old version, before its files are replaced, as that version's own manifest says.
    pub pre_upgrade: Vec<Vec<String>>,
    /// Run by the new version, after a fresh install, an upgrade or a repair.
    pub post_install: Vec<Vec<String>>,
    /// Run before an uninstall, never before an upgrade.
    pub pre_uninstall: Vec<Vec<String>>,
    /// Asks a running copy to close, for an app that hides to the tray when its window closes.
    pub close: Vec<Vec<String>>,
}

/// One file of the app, relative to its folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PayloadFile {
    pub path: String,
    pub size: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub schema_version: u32,
    /// The app's identifier, also its Windows notification identity (`AppUserModelId`).
    pub id: String,
    pub name: String,
    pub version: String,
    pub publisher: String,
    pub main_exe: String,
    pub homepage: Option<String>,
    /// Name of the Uninstall registry key. Tauri's own installer uses the app's name, which lets this one take over.
    pub registry_key: String,
    pub signature: Signature,
    /// Folders the app keeps data in when it isn't beside the app, under `%APPDATA%` or `%LOCALAPPDATA%`.
    pub data_folders: Vec<String>,
    /// What the data is, for the uninstall window: "budgets and settings".
    pub data_description: String,
    pub integrations: Vec<Integration>,
    pub hooks: Hooks,
    /// The app's picture, as a `data:` address.
    pub image: String,
    pub files: Vec<PayloadFile>,
}

pub const MANIFEST_SCHEMA_VERSION: u32 = 1;

/// A file or folder to pack, `from` being relative to the manifest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourceFile {
    pub from: String,
    pub to: String,
}

/// The `installer.json` kept in an app's repo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourceManifest {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub main_exe: String,
    #[serde(default)]
    pub homepage: Option<String>,
    #[serde(default)]
    pub registry_key: Option<String>,
    pub signature: Signature,
    pub data_folders: Vec<String>,
    pub data_description: String,
    #[serde(default)]
    pub integrations: Vec<Integration>,
    #[serde(default)]
    pub hooks: Hooks,
    /// `.ico` for the setup program, relative to the manifest.
    pub icon: String,
    /// `.png` shown in the setup window, relative to the manifest.
    pub image: String,
    /// `icon` and `image` of the app's Dev version, for `fuzen-pack --dev`.
    #[serde(default)]
    pub dev_icon: Option<String>,
    #[serde(default)]
    pub dev_image: Option<String>,
    pub files: Vec<SourceFile>,
}

impl SourceManifest {
    /// The app's Dev version, installed beside the daily one: `App Dev`, `com.fuzen.app.dev`, `App Dev.exe`. It offers
    /// none of the app's integrations, which would take files or links over from the daily app.
    pub fn into_dev(self) -> SetupResult<Self> {
        let missing = |what: &str| {
            SetupError::new(format!("The manifest needs {what} to pack a Dev version."))
        };
        let dev_exe = |file: &str| match file.rsplit_once('.') {
            Some((stem, extension)) => format!("{stem} Dev.{extension}"),
            None => format!("{file} Dev"),
        };
        let dev_folder = |folder: String| {
            if folder.ends_with(&self.id) {
                format!("{folder}.dev")
            } else {
                format!("{folder} Dev")
            }
        };
        let data_folders = self.data_folders.into_iter().map(dev_folder).collect();
        let main_exe = dev_exe(&self.main_exe);
        let files = self
            .files
            .into_iter()
            .map(|file| {
                if file.to != self.main_exe {
                    return file;
                }
                SourceFile {
                    from: dev_exe(&file.from),
                    to: main_exe.clone(),
                }
            })
            .collect();
        Ok(Self {
            id: format!("{}.dev", self.id),
            name: format!("{} Dev", self.name),
            registry_key: self.registry_key.map(|key| format!("{key} Dev")),
            icon: self.dev_icon.ok_or_else(|| missing("devIcon"))?,
            image: self.dev_image.ok_or_else(|| missing("devImage"))?,
            dev_icon: None,
            dev_image: None,
            integrations: Vec::new(),
            data_folders,
            main_exe,
            files,
            ..self
        })
    }
}

/// Names the installer writes itself, or that hold the user's data.
const RESERVED_NAMES: [&str; 3] = [".meta.json", "uninstall.exe", "data"];

/// Refuses a packed path that would leave the app's folder or replace something that isn't the app's.
pub fn check_relative_path(raw: &str) -> SetupResult<()> {
    let refuse = || SetupError::new(format!("The packed file path \"{raw}\" isn't allowed."));
    let path = Path::new(raw);
    let mut components = path.components();
    let first = match components.next() {
        Some(Component::Normal(first)) => first.to_string_lossy().to_ascii_lowercase(),
        _ => return Err(refuse()),
    };
    if raw.contains(':')
        || !components.all(|component| matches!(component, Component::Normal(_)))
        || RESERVED_NAMES.contains(&first.as_str())
        || first.starts_with(crate::payload::STAGING_PREFIX)
    {
        return Err(refuse());
    }
    Ok(())
}

fn is_file_name(raw: &str) -> bool {
    !raw.trim().is_empty()
        && raw.trim() == raw
        && !raw.ends_with('.')
        && !raw
            .chars()
            .any(|character| character.is_control() || r#"\/:*?"<>|"#.contains(character))
}

fn is_color(raw: &str) -> bool {
    raw.len() == 7
        && raw.starts_with('#')
        && raw[1..]
            .chars()
            .all(|character| character.is_ascii_hexdigit())
}

/// The two places an app's data may be in, and the part after them.
pub fn split_data_folder(raw: &str) -> Option<(DataRoot, &str)> {
    let (root, rest) = if let Some(rest) = raw.strip_prefix(r"%APPDATA%\") {
        (DataRoot::Roaming, rest)
    } else {
        (DataRoot::Local, raw.strip_prefix(r"%LOCALAPPDATA%\")?)
    };
    let mut components = Path::new(rest).components().peekable();
    components.peek()?;
    (!rest.contains(':') && components.all(|component| matches!(component, Component::Normal(_))))
        .then_some((root, rest))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DataRoot {
    Roaming,
    Local,
}

impl Manifest {
    /// Refuses a manifest whose names or paths could reach outside what the app owns.
    pub fn check(&self) -> SetupResult<()> {
        let bad = |what: &str| {
            Err(SetupError::new(format!(
                "The installer's {what} isn't valid."
            )))
        };
        if self.schema_version != MANIFEST_SCHEMA_VERSION {
            return bad("schemaVersion");
        }
        if !is_file_name(&self.name) {
            return bad("name");
        }
        if !is_file_name(&self.id) || self.id.contains(' ') {
            return bad("id");
        }
        if !is_file_name(&self.registry_key) {
            return bad("registryKey");
        }
        if !is_file_name(&self.publisher) {
            return bad("publisher");
        }
        if parse_version(&self.version).is_none() {
            return bad("version");
        }
        if ![
            &self.signature.fill,
            &self.signature.fill_hover,
            &self.signature.text,
        ]
        .iter()
        .all(|color| is_color(color))
        {
            return bad("signature");
        }
        if !is_file_name(&self.main_exe) || !self.main_exe.to_ascii_lowercase().ends_with(".exe") {
            return bad("mainExe");
        }
        if self
            .data_folders
            .iter()
            .any(|folder| split_data_folder(folder).is_none())
        {
            return bad("dataFolders");
        }
        for file in &self.files {
            check_relative_path(&file.path)?;
        }
        Ok(())
    }

    pub fn total_size(&self) -> u64 {
        self.files.iter().map(|file| file.size).sum()
    }
}

/// `1.2.3` as numbers. A suffix such as `-beta.1` is allowed and ignored.
pub fn parse_version(raw: &str) -> Option<[u64; 3]> {
    let core = raw.trim().trim_start_matches('v');
    let core = core.split(['-', '+']).next()?;
    let mut numbers = core.split('.').map(|part| part.parse::<u64>().ok());
    let parsed = [numbers.next()??, numbers.next()??, numbers.next()??];
    numbers.next().is_none().then_some(parsed)
}

/// A version as something that orders: `1.2.3` comes after `1.2.3-beta.10`, which comes after `1.2.3-beta.9`.
pub fn version_rank(raw: &str) -> Option<([u64; 3], u64)> {
    let numbers = parse_version(raw)?;
    let beta = raw.split('+').next()?.split_once('-');
    let rank = beta.map_or(u64::MAX, |(_, suffix)| {
        suffix
            .rsplit('.')
            .next()
            .and_then(|number| number.parse().ok())
            .unwrap_or(0)
    });
    Some((numbers, rank))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) fn sample_manifest() -> Manifest {
        Manifest {
            schema_version: MANIFEST_SCHEMA_VERSION,
            id: "test.fuzen.setup".to_owned(),
            name: "Setup Test".to_owned(),
            version: "1.2.3".to_owned(),
            publisher: "Fuzen Test".to_owned(),
            main_exe: "SetupTest.exe".to_owned(),
            homepage: None,
            registry_key: "Setup Test".to_owned(),
            signature: Signature {
                fill: "#8f6b14".to_owned(),
                fill_hover: "#a87e18".to_owned(),
                text: "#e0bf62".to_owned(),
            },
            data_folders: vec![r"%APPDATA%\test.fuzen.setup".to_owned()],
            data_description: "notes".to_owned(),
            integrations: Vec::new(),
            hooks: Hooks::default(),
            image: String::new(),
            files: Vec::new(),
        }
    }

    #[test]
    fn packed_paths_stay_in_the_app_folder() {
        for good in [
            "App.exe",
            r"cli\app.exe",
            "resources/a/b.txt",
            "database.db",
        ] {
            assert!(check_relative_path(good).is_ok(), "{good}");
        }
        for bad in [
            "",
            r"..\App.exe",
            r"cli\..\..\App.exe",
            r"C:\App.exe",
            r"\App.exe",
            "App.exe:stream",
            r"data\notes.db",
            "Data",
            ".meta.json",
            "Uninstall.exe",
            r".fuzen-setup-1\App.exe",
        ] {
            assert!(check_relative_path(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn data_folders_stay_under_app_data() {
        assert_eq!(
            split_data_folder(r"%APPDATA%\com.app"),
            Some((DataRoot::Roaming, "com.app"))
        );
        assert_eq!(
            split_data_folder(r"%LOCALAPPDATA%\a\b"),
            Some((DataRoot::Local, r"a\b"))
        );
        for bad in [
            r"%APPDATA%\",
            "%APPDATA%",
            r"%APPDATA%\..\x",
            r"%APPDATA%\\x",
            r"C:\x",
            r"%TEMP%\x",
        ] {
            assert_eq!(split_data_folder(bad), None, "{bad}");
        }
    }

    #[test]
    fn a_manifest_with_bad_names_is_refused() {
        assert_eq!(sample_manifest().check(), Ok(()));
        let broken: [fn(&mut Manifest); 7] = [
            |manifest| manifest.name = r"a\b".to_owned(),
            |manifest| manifest.registry_key = String::new(),
            |manifest| manifest.version = "1.2".to_owned(),
            |manifest| manifest.main_exe = r"bin\App.exe".to_owned(),
            |manifest| manifest.signature.fill = "red".to_owned(),
            |manifest| manifest.data_folders = vec![r"C:\".to_owned()],
            |manifest| manifest.schema_version = 2,
        ];
        for change in broken {
            let mut manifest = sample_manifest();
            change(&mut manifest);
            assert!(manifest.check().is_err());
        }
    }

    #[test]
    fn versions_compare_as_numbers() {
        assert!(parse_version("0.10.0") > parse_version("v0.9.12"));
        assert_eq!(parse_version("1.2.3-beta.1"), Some([1, 2, 3]));
        assert_eq!(parse_version("1.2.3.4"), None);
        assert_eq!(parse_version("latest"), None);
        let ordered = ["1.2.2", "1.2.3-beta.9", "1.2.3-beta.10", "1.2.3"];
        for pair in ordered.windows(2) {
            assert!(version_rank(pair[0]) < version_rank(pair[1]), "{pair:?}");
        }
    }
}
