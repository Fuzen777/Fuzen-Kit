//! Per-user Windows Default Apps registration (`HKCU`) for file extensions and URL protocols.
//!
//! Supports multiple ProgIDs per app (for example `Hodoku.Archive` across 31 archive formats, or
//! `Tsundoku.Torrent` + `Tsundoku.Magnet` for `.torrent` files and `magnet:` URLs), never touches
//! Windows-protected `UserChoice` / `UserChoiceLatest`, directly claims only unclaimed/HKLM-only
//! file extensions or ownership-tracked URL schemes, and removes only keys owned by the current
//! executable path so installed and portable copies coexist safely alongside `--remove-handlers`.

use std::collections::{BTreeMap, BTreeSet};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use serde::{Deserialize, Serialize};

use crate::meta::normalize_comparable_path;

/// Standard CLI argument passed by NSIS uninstallers to clean up registered handlers.
pub const REMOVE_HANDLERS_ARG: &str = "--remove-handlers";

const CLASSES_ROOT: &str = r"Software\Classes";
const REGISTERED_APPS_KEY: &str = r"Software\RegisteredApplications";
const FILE_EXTS_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts";
const URL_ASSOCS_KEY: &str = r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations";
const DEFAULT_APPS_FALLBACK_URI: &str = "ms-settings:defaultapps";

/// Whether an association entry registers a file extension (`.zip`, `.md`) or a URL scheme (`magnet`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AssociationKind {
    FileExtension,
    UrlScheme,
}

/// Specification for one ProgID registered under `HKCU\Software\Classes\<id>`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProgIdSpec {
    pub id: String,
    pub display_name: String,
    /// Optional explicit icon path (defaults to `"<exe>",0`).
    pub icon_path: Option<PathBuf>,
    /// Optional open command arguments (defaults to `"\"%1\""`).
    pub open_args: Option<String>,
}

impl ProgIdSpec {
    pub fn new(id: impl Into<String>, display_name: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            display_name: display_name.into(),
            icon_path: None,
            open_args: None,
        }
    }
}

/// Specification for one file extension or URL protocol scheme owned by an app.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssociationEntrySpec {
    /// Stable entry ID (typically `".zip"` for extensions or `"magnet"` for URL schemes).
    pub id: String,
    pub kind: AssociationKind,
    /// Normalized target string (`".zip"` with leading dot, or `"magnet"` without colon).
    pub target: String,
    /// ProgID identifier matching one entry in [`AppAssociationsSpec::prog_ids`].
    pub prog_id: String,
    /// Optional group identifier forwarded to the UI picker (e.g. `"common"`, `"unixCompressed"`).
    pub group: Option<String>,
    /// Optional human-friendly display label (e.g. `".torrent"`, `"magnet:"`).
    pub label: Option<String>,
    /// Whether this entry is part of the app's default selection when no list is saved yet.
    pub default_selected: bool,
}

impl AssociationEntrySpec {
    pub fn file_ext(ext: impl Into<String>, prog_id: impl Into<String>) -> Self {
        let raw = ext.into();
        let normalized = if raw.starts_with('.') {
            raw.to_ascii_lowercase()
        } else {
            format!(".{}", raw.to_ascii_lowercase())
        };
        Self {
            id: normalized.clone(),
            kind: AssociationKind::FileExtension,
            target: normalized,
            prog_id: prog_id.into(),
            group: None,
            label: None,
            default_selected: false,
        }
    }

    pub fn url_scheme(scheme: impl Into<String>, prog_id: impl Into<String>) -> Self {
        let raw = scheme.into();
        let normalized = raw.trim().trim_end_matches(':').to_ascii_lowercase();
        Self {
            id: normalized.clone(),
            kind: AssociationKind::UrlScheme,
            label: Some(format!("{normalized}:")),
            target: normalized,
            prog_id: prog_id.into(),
            group: None,
            default_selected: false,
        }
    }

    pub fn with_group(mut self, group: impl Into<String>) -> Self {
        self.group = Some(group.into());
        self
    }

    pub fn with_label(mut self, label: impl Into<String>) -> Self {
        self.label = Some(label.into());
        self
    }

    pub fn with_default_selected(mut self, default_selected: bool) -> Self {
        self.default_selected = default_selected;
        self
    }
}

/// Complete association definition for one Fuzen app.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppAssociationsSpec {
    /// Registered name under `HKCU\Software\RegisteredApplications` and `ms-settings:defaultapps`.
    pub app_name: String,
    /// App description displayed in Windows Default Apps.
    pub description: String,
    /// Registry subkey name under `HKCU\Software\` (defaults to `app_name`).
    pub software_key_name: String,
    /// Optional executable file name for `Applications\<exe_name>` (e.g. `"Hodoku.exe"`).
    pub exe_name: Option<String>,
    /// Owner value name stored inside ProgID/App keys.
    pub owner_value_name: String,
    /// ProgIDs managed by this app.
    pub prog_ids: Vec<ProgIdSpec>,
    /// File extensions and URL schemes managed by this app.
    pub entries: Vec<AssociationEntrySpec>,
}

impl AppAssociationsSpec {
    pub fn new(app_name: impl Into<String>, description: impl Into<String>) -> Self {
        let name = app_name.into();
        Self {
            software_key_name: name.clone(),
            app_name: name,
            description: description.into(),
            exe_name: None,
            owner_value_name: "FuzenOwnerExe".to_owned(),
            prog_ids: Vec::new(),
            entries: Vec::new(),
        }
    }

    pub fn software_key(&self) -> String {
        format!(r"Software\{}", self.software_key_name)
    }

    pub fn capabilities_key(&self) -> String {
        format!(r"{}\Capabilities", self.software_key())
    }

    pub fn file_caps_key(&self) -> String {
        format!(r"{}\FileAssociations", self.capabilities_key())
    }

    pub fn url_caps_key(&self) -> String {
        format!(r"{}\URLAssociations", self.capabilities_key())
    }

    fn app_exec_key(&self, exe: &Path) -> Option<String> {
        let name = self
            .exe_name
            .as_deref()
            .or_else(|| exe.file_name().and_then(|n| n.to_str()))?;
        (!name.is_empty()).then(|| format!(r"{CLASSES_ROOT}\Applications\{name}"))
    }

    fn is_own_prog_id(&self, prog_id: &str, exe: &Path) -> bool {
        let trimmed = prog_id.trim();
        if self
            .prog_ids
            .iter()
            .any(|spec| spec.id.eq_ignore_ascii_case(trimmed))
        {
            return true;
        }
        if let Some(app_exec) = self.app_exec_key(exe)
            && let Some(short) = app_exec.strip_prefix(&format!(r"{CLASSES_ROOT}\"))
            && trimmed.eq_ignore_ascii_case(short)
        {
            return true;
        }
        false
    }

    fn find_prog_id(&self, id: &str) -> Option<&ProgIdSpec> {
        self.prog_ids
            .iter()
            .find(|spec| spec.id.eq_ignore_ascii_case(id))
    }

    fn find_entry(&self, id: &str) -> Option<&AssociationEntrySpec> {
        self.entries
            .iter()
            .find(|entry| entry.id.eq_ignore_ascii_case(id))
    }
}

/// Result of querying the OS shell for an association's live default handler.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ShellAssociation {
    /// OS shell query unavailable (tests without explicit override or non-Windows).
    FallbackToRegistry,
    /// OS shell confirmed no default handler is assigned.
    None,
    /// OS shell resolved a live default handler.
    Handler {
        executable: Option<String>,
        prog_id: Option<String>,
        friendly_app_name: Option<String>,
    },
}

/// Live default-handler ownership state for one extension or URL scheme (1:1 with TypeScript).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AssociationOwnerKind {
    ThisApp,
    ThisAppDirect,
    OtherCopy,
    Other,
    WindowsAsks,
    Unclaimed,
}

/// Per-entry status returned to the Settings picker (1:1 with TypeScript).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssociationEntryStatus {
    pub id: String,
    pub kind: AssociationKind,
    pub target: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    pub owner_kind: AssociationOwnerKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub holder_path: Option<String>,
    pub can_direct_claim: bool,
}

/// Overall registration and ownership state for an app copy (1:1 with TypeScript).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileAssociationsStatus {
    pub registered: bool,
    pub owned_by_this_copy: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub holder_path: Option<String>,
    pub default_apps_uri: String,
    pub effective_ids: Vec<String>,
    pub entries: Vec<AssociationEntryStatus>,
}

/// Testable registry and shell-association abstraction (`HKCU` text values plus `HKLM` read).
pub trait Registry: Send + Sync {
    fn get(&self, key: &str, name: &str) -> Option<String>;
    fn get_hklm(&self, _key: &str, _name: &str) -> Option<String> {
        None
    }
    fn key_exists(&self, key: &str) -> bool;
    fn key_exists_hklm(&self, _key: &str) -> bool {
        false
    }
    fn resolve_association(&self, _kind: AssociationKind, _target: &str) -> ShellAssociation {
        ShellAssociation::FallbackToRegistry
    }
    fn is_empty(&self, key: &str) -> bool;
    fn set(&self, key: &str, name: &str, data: &str) -> io::Result<()>;
    fn remove_value(&self, key: &str, name: &str) -> io::Result<()>;
    fn remove_key(&self, key: &str) -> io::Result<()>;
    fn changed(&self);
}

/// Returns the Windows Settings URI for `registered_app_name`.
pub fn default_apps_uri(registered_app_name: &str) -> String {
    format!("{DEFAULT_APPS_FALLBACK_URI}?registeredAppUser={registered_app_name}")
}

/// Opens Windows Default Apps focused on `registered_app_name`, falling back to the top-level page.
pub fn open_default_apps_settings(registered_app_name: &str) -> io::Result<()> {
    #[cfg(windows)]
    {
        windows_imp::open_default_apps(registered_app_name)
    }
    #[cfg(not(windows))]
    {
        let _ = registered_app_name;
        Err(io::Error::from(io::ErrorKind::Unsupported))
    }
}

fn prog_id_key(prog_id: &str) -> String {
    format!(r"{CLASSES_ROOT}\{prog_id}")
}

fn target_class_key(target: &str) -> String {
    format!(r"{CLASSES_ROOT}\{target}")
}

fn open_with_progids_key(ext: &str) -> String {
    format!(r"{CLASSES_ROOT}\{ext}\OpenWithProgids")
}

fn url_scheme_record_value(scheme: &str) -> String {
    format!("UrlSchemeCommand:{scheme}")
}

fn owner_value_for_associations(app_name: &str) -> String {
    format!("{app_name}AssociationsExe")
}

fn icon_string_for(exe: &Path, custom_icon: Option<&Path>) -> String {
    match custom_icon {
        Some(path) => format!("\"{}\",0", path.display()),
        None => format!("\"{}\",0", exe.display()),
    }
}

fn command_string_for(exe: &Path, custom_args: Option<&str>) -> String {
    match custom_args {
        Some(args) => format!("\"{}\" {args}", exe.display()),
        None => format!("\"{}\" \"%1\"", exe.display()),
    }
}

fn exe_in_command(command: &str) -> Option<PathBuf> {
    let command = command.trim();
    let exe = match command.strip_prefix('"') {
        Some(rest) => rest.split('"').next()?,
        None => command.split(' ').next()?,
    };
    (!exe.is_empty()).then(|| PathBuf::from(exe))
}

fn same_path(first: &Path, second: &Path) -> bool {
    normalize_comparable_path(first) == normalize_comparable_path(second)
}

fn prune_if_empty(registry: &dyn Registry, key: &str) -> io::Result<()> {
    if registry.key_exists(key) && registry.is_empty(key) {
        registry.remove_key(key)?;
    }
    Ok(())
}

fn owner_of_key(registry: &dyn Registry, key: &str, owner_value_name: &str) -> Option<PathBuf> {
    if let Some(owner) = registry
        .get(key, owner_value_name)
        .filter(|value| !value.trim().is_empty())
    {
        return Some(PathBuf::from(owner));
    }
    registry
        .get(&format!(r"{key}\shell\open\command"), "")
        .and_then(|cmd| exe_in_command(&cmd))
}

fn prog_id_exists(registry: &dyn Registry, prog_id: &str) -> bool {
    let trimmed = prog_id.trim();
    if trimmed.is_empty() {
        return false;
    }
    let key = prog_id_key(trimmed);
    registry.key_exists(&key) || registry.key_exists_hklm(&key)
}

fn user_choice_prog_id(
    registry: &dyn Registry,
    kind: AssociationKind,
    target: &str,
) -> Option<String> {
    let root = match kind {
        AssociationKind::FileExtension => FILE_EXTS_KEY,
        AssociationKind::UrlScheme => URL_ASSOCS_KEY,
    };
    registry
        .get(
            &format!(r"{root}\{target}\UserChoiceLatest\ProgId"),
            "ProgId",
        )
        .filter(|value| !value.trim().is_empty())
        .or_else(|| {
            registry
                .get(&format!(r"{root}\{target}\UserChoice"), "ProgId")
                .filter(|value| !value.trim().is_empty())
        })
}

fn read_friendly_name(registry: &dyn Registry, key: &str, value_name: &str) -> Option<String> {
    registry
        .get(key, value_name)
        .or_else(|| registry.get_hklm(key, value_name))
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty() && !value.starts_with('@'))
}

fn is_windows_builtin_prog_id(prog_id: &str) -> bool {
    let lower = prog_id.trim().to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "compressedfolder" | "cabfolder" | "archivefolder" | "windows.isofile"
    ) || lower.starts_with("windows.")
        || lower.starts_with("explorer.")
}

fn friendly_owner_name(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    prog_id: &str,
) -> String {
    let trimmed = prog_id.trim();
    if spec.is_own_prog_id(trimmed, exe) {
        return spec.app_name.clone();
    }
    if is_windows_builtin_prog_id(trimmed) {
        return "Windows".to_owned();
    }

    let class_key = prog_id_key(trimmed);
    if let Some(name) = read_friendly_name(
        registry,
        &format!(r"{class_key}\Application"),
        "ApplicationName",
    ) {
        return name;
    }
    if let Some(name) = read_friendly_name(registry, &class_key, "FriendlyAppName") {
        return name;
    }
    if let Some(rest) = trimmed
        .get(..r"Applications\".len())
        .filter(|prefix| prefix.eq_ignore_ascii_case(r"Applications\"))
        .and_then(|_| trimmed.get(r"Applications\".len()..))
    {
        let stripped = rest
            .get(rest.len().saturating_sub(4)..)
            .filter(|suffix| suffix.eq_ignore_ascii_case(".exe"))
            .map_or(rest, |_| &rest[..rest.len() - 4]);
        if !stripped.is_empty() {
            return stripped.to_owned();
        }
    }
    if let Some((prefix, _)) = trimmed.split_once('.')
        && !prefix.is_empty()
    {
        return prefix.to_owned();
    }
    trimmed.to_owned()
}

fn can_direct_claim_file_ext(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    entry: &AssociationEntrySpec,
) -> bool {
    let has_live_user_choice = user_choice_prog_id(registry, entry.kind, &entry.target)
        .is_some_and(|prog_id| prog_id_exists(registry, &prog_id));
    if has_live_user_choice {
        return false;
    }
    registry
        .get(&target_class_key(&entry.target), "")
        .filter(|value| !value.trim().is_empty())
        .is_none_or(|value| {
            let trimmed = value.trim();
            trimmed.eq_ignore_ascii_case(&entry.prog_id) || !prog_id_exists(registry, trimmed)
        })
        || spec.prog_ids.iter().any(|p| {
            p.id.eq_ignore_ascii_case(
                registry
                    .get(&target_class_key(&entry.target), "")
                    .as_deref()
                    .unwrap_or(""),
            )
        })
}

fn can_direct_claim_url_scheme(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    entry: &AssociationEntrySpec,
) -> bool {
    let has_live_user_choice = user_choice_prog_id(registry, entry.kind, &entry.target)
        .is_some_and(|prog_id| prog_id_exists(registry, &prog_id));
    if has_live_user_choice {
        return false;
    }
    let scheme_key = target_class_key(&entry.target);
    if !registry.key_exists(&scheme_key) {
        return true;
    }
    let recorded = registry.get(
        &spec.software_key(),
        &url_scheme_record_value(&entry.target),
    );
    recorded.is_some() && recorded == registry.get(&format!(r"{scheme_key}\shell\open\command"), "")
}

fn can_direct_claim(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    entry: &AssociationEntrySpec,
) -> bool {
    match entry.kind {
        AssociationKind::FileExtension => can_direct_claim_file_ext(registry, spec, entry),
        AssociationKind::UrlScheme => can_direct_claim_url_scheme(registry, spec, entry),
    }
}

fn inspect_entry(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    entry: &AssociationEntrySpec,
) -> AssociationEntryStatus {
    let can_claim = can_direct_claim(registry, spec, entry);
    let label = entry.label.clone().unwrap_or_else(|| entry.target.clone());

    let make = |owner_kind, owner_label, holder_path, can_direct_claim| AssociationEntryStatus {
        id: entry.id.clone(),
        kind: entry.kind,
        target: entry.target.clone(),
        label: label.clone(),
        group: entry.group.clone(),
        owner_kind,
        owner_label,
        holder_path,
        can_direct_claim,
    };

    match registry.resolve_association(entry.kind, &entry.target) {
        ShellAssociation::Handler {
            executable,
            prog_id,
            friendly_app_name,
        } => {
            let file_name = executable
                .as_deref()
                .and_then(|p| Path::new(p).file_name())
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            if prog_id.as_deref() == Some("Undecided")
                || file_name.eq_ignore_ascii_case("OpenWith.exe")
            {
                return make(
                    AssociationOwnerKind::WindowsAsks,
                    Some("Windows".to_owned()),
                    None,
                    can_claim,
                );
            }

            let is_this_app = prog_id
                .as_deref()
                .is_some_and(|id| spec.is_own_prog_id(id, exe))
                || friendly_app_name
                    .as_deref()
                    .is_some_and(|name| name.eq_ignore_ascii_case(&spec.app_name))
                || executable
                    .as_deref()
                    .is_some_and(|path| same_path(Path::new(path), exe));

            if is_this_app {
                if let Some(exec_path) = executable.as_deref()
                    && !same_path(Path::new(exec_path), exe)
                {
                    return make(
                        AssociationOwnerKind::OtherCopy,
                        Some(spec.app_name.clone()),
                        Some(exec_path.to_owned()),
                        can_claim,
                    );
                }
                let is_user_choice = user_choice_prog_id(registry, entry.kind, &entry.target)
                    .as_deref()
                    .is_some_and(|id| spec.is_own_prog_id(id, exe));
                return make(
                    if is_user_choice {
                        AssociationOwnerKind::ThisApp
                    } else {
                        AssociationOwnerKind::ThisAppDirect
                    },
                    Some(spec.app_name.clone()),
                    executable,
                    !is_user_choice,
                );
            }

            let is_windows = prog_id.as_deref().is_some_and(is_windows_builtin_prog_id)
                || friendly_app_name
                    .as_deref()
                    .is_some_and(|name| name.eq_ignore_ascii_case("Windows Explorer"));
            let owner_label = if is_windows {
                "Windows".to_owned()
            } else {
                friendly_app_name
                    .map(|name| name.trim().to_owned())
                    .filter(|name| !name.is_empty() && !name.starts_with('@'))
                    .or_else(|| {
                        prog_id
                            .as_deref()
                            .map(|id| friendly_owner_name(registry, spec, exe, id))
                    })
                    .unwrap_or_else(|| "Other App".to_owned())
            };
            return make(
                AssociationOwnerKind::Other,
                Some(owner_label),
                executable,
                can_claim,
            );
        }
        ShellAssociation::None => {
            return make(AssociationOwnerKind::Unclaimed, None, None, can_claim);
        }
        ShellAssociation::FallbackToRegistry => {}
    }

    if let Some(prog_id) = user_choice_prog_id(registry, entry.kind, &entry.target)
        && prog_id_exists(registry, &prog_id)
    {
        if spec.is_own_prog_id(&prog_id, exe) {
            let holder = owner_of_key(registry, &prog_id_key(&prog_id), &spec.owner_value_name);
            let is_other_copy = holder.as_deref().is_some_and(|path| !same_path(path, exe));
            return make(
                if is_other_copy {
                    AssociationOwnerKind::OtherCopy
                } else {
                    AssociationOwnerKind::ThisApp
                },
                Some(spec.app_name.clone()),
                holder.map(|p| p.display().to_string()),
                false,
            );
        }
        return make(
            AssociationOwnerKind::Other,
            Some(friendly_owner_name(registry, spec, exe, &prog_id)),
            None,
            false,
        );
    }

    if entry.kind == AssociationKind::UrlScheme {
        let scheme_key = target_class_key(&entry.target);
        if let Some(cmd) = registry.get(&format!(r"{scheme_key}\shell\open\command"), "")
            && let Some(cmd_exe) = exe_in_command(&cmd)
        {
            let recorded = registry.get(
                &spec.software_key(),
                &url_scheme_record_value(&entry.target),
            );
            let is_ours = recorded.as_deref() == Some(cmd.as_str());
            if is_ours {
                let is_other_copy = !same_path(&cmd_exe, exe);
                return make(
                    if is_other_copy {
                        AssociationOwnerKind::OtherCopy
                    } else {
                        AssociationOwnerKind::ThisAppDirect
                    },
                    Some(spec.app_name.clone()),
                    Some(cmd_exe.display().to_string()),
                    !is_other_copy,
                );
            }
            let owner = cmd_exe
                .file_stem()
                .map(|stem| stem.to_string_lossy().into_owned())
                .unwrap_or_else(|| "Other App".to_owned());
            return make(
                AssociationOwnerKind::Other,
                Some(owner),
                Some(cmd_exe.display().to_string()),
                false,
            );
        }
        return make(AssociationOwnerKind::Unclaimed, None, None, can_claim);
    }

    if let Some(prog_id) = registry
        .get(&target_class_key(&entry.target), "")
        .filter(|value| !value.trim().is_empty())
        && prog_id_exists(registry, &prog_id)
    {
        if spec.is_own_prog_id(&prog_id, exe) {
            let holder = owner_of_key(registry, &prog_id_key(&prog_id), &spec.owner_value_name);
            let is_other_copy = holder.as_deref().is_some_and(|path| !same_path(path, exe));
            return make(
                if is_other_copy {
                    AssociationOwnerKind::OtherCopy
                } else {
                    AssociationOwnerKind::ThisAppDirect
                },
                Some(spec.app_name.clone()),
                holder.map(|p| p.display().to_string()),
                !is_other_copy,
            );
        }
        return make(
            AssociationOwnerKind::Other,
            Some(friendly_owner_name(registry, spec, exe, &prog_id)),
            None,
            false,
        );
    }

    if let Some(prog_id) = registry
        .get_hklm(&target_class_key(&entry.target), "")
        .filter(|value| !value.trim().is_empty())
        && prog_id_exists(registry, &prog_id)
    {
        if spec.is_own_prog_id(&prog_id, exe) {
            return make(
                AssociationOwnerKind::ThisAppDirect,
                Some(spec.app_name.clone()),
                None,
                true,
            );
        }
        return make(
            AssociationOwnerKind::Other,
            Some(friendly_owner_name(registry, spec, exe, &prog_id)),
            None,
            true,
        );
    }

    make(AssociationOwnerKind::Unclaimed, None, None, can_claim)
}

/// Resolves the effective list of selected entry IDs from explicit config or default policy.
pub fn resolve_selected_ids(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    configured_ids: Option<&[String]>,
    enabled: Option<bool>,
    portable: bool,
) -> Vec<String> {
    if let Some(explicit) = configured_ids {
        let mut seen = BTreeSet::new();
        return explicit
            .iter()
            .filter_map(|id| spec.find_entry(id).map(|e| e.id.clone()))
            .filter(|id| seen.insert(id.clone()))
            .collect();
    }
    let is_enabled = enabled.unwrap_or(!portable);
    if !is_enabled {
        return Vec::new();
    }
    let mut chosen = BTreeSet::new();
    for entry in &spec.entries {
        if entry.default_selected {
            chosen.insert(entry.id.clone());
            continue;
        }
        let inspected = inspect_entry(registry, spec, exe, entry);
        if matches!(
            inspected.owner_kind,
            AssociationOwnerKind::ThisApp | AssociationOwnerKind::ThisAppDirect
        ) {
            chosen.insert(entry.id.clone());
        }
    }
    chosen.into_iter().collect()
}

/// Returns whether this app currently has Default Apps entries registered in `HKCU`.
pub fn is_registered(registry: &dyn Registry, spec: &AppAssociationsSpec) -> bool {
    spec.prog_ids
        .iter()
        .any(|prog| registry.key_exists(&prog_id_key(&prog.id)))
        || registry.get(REGISTERED_APPS_KEY, &spec.app_name).is_some()
}

fn remove_file_direct_claim_if_own(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    entry: &AssociationEntrySpec,
) -> io::Result<()> {
    let class_key = target_class_key(&entry.target);
    if registry.get(&class_key, "").is_some_and(|val| {
        let trimmed = val.trim();
        trimmed.eq_ignore_ascii_case(&entry.prog_id)
            || spec
                .prog_ids
                .iter()
                .any(|p| p.id.eq_ignore_ascii_case(trimmed))
    }) {
        registry.remove_value(&class_key, "")?;
    }
    Ok(())
}

fn remove_url_direct_claim_if_own(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    entry: &AssociationEntrySpec,
) -> io::Result<()> {
    let record_name = url_scheme_record_value(&entry.target);
    if let Some(recorded) = registry.get(&spec.software_key(), &record_name) {
        let scheme_key = target_class_key(&entry.target);
        if registry
            .get(&format!(r"{scheme_key}\shell\open\command"), "")
            .as_deref()
            == Some(recorded.as_str())
        {
            registry.remove_key(&scheme_key)?;
        }
        registry.remove_value(&spec.software_key(), &record_name)?;
    }
    Ok(())
}

/// Applies `selected_ids` to the current user's `HKCU` Default Apps registry keys for `exe`.
///
/// An empty `selected_ids` delegates to [`unregister`], removing only keys owned by `exe`.
pub fn apply(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    selected_ids: &[String],
) -> io::Result<()> {
    let selected_set: BTreeSet<String> = selected_ids
        .iter()
        .filter_map(|id| spec.find_entry(id).map(|e| e.id.clone()))
        .collect();
    if selected_set.is_empty() {
        return unregister(registry, spec, exe);
    }

    let exe_str = exe.display().to_string();
    let active_prog_ids: BTreeSet<String> = spec
        .entries
        .iter()
        .filter(|entry| selected_set.contains(&entry.id))
        .map(|entry| entry.prog_id.clone())
        .collect();

    // Register active ProgIDs and remove unselected ProgIDs owned by this exe.
    for prog in &spec.prog_ids {
        let key = prog_id_key(&prog.id);
        if active_prog_ids.contains(&prog.id) {
            let icon = icon_string_for(exe, prog.icon_path.as_deref());
            let open_cmd = command_string_for(exe, prog.open_args.as_deref());
            let needs_url_proto = spec.entries.iter().any(|entry| {
                entry.kind == AssociationKind::UrlScheme
                    && selected_set.contains(&entry.id)
                    && entry.prog_id.eq_ignore_ascii_case(&prog.id)
            });

            registry.set(&key, "", &prog.display_name)?;
            if needs_url_proto {
                registry.set(&key, "URL Protocol", "")?;
            } else {
                registry.remove_value(&key, "URL Protocol")?;
            }
            registry.set(&key, &spec.owner_value_name, &exe_str)?;
            registry.set(&format!(r"{key}\DefaultIcon"), "", &icon)?;
            registry.set(&format!(r"{key}\shell\open\command"), "", &open_cmd)?;
        } else if owner_of_key(registry, &key, &spec.owner_value_name)
            .as_deref()
            .is_some_and(|holder| same_path(holder, exe))
        {
            registry.remove_key(&key)?;
        }
    }

    let has_selected_files = spec
        .entries
        .iter()
        .any(|e| e.kind == AssociationKind::FileExtension && selected_set.contains(&e.id));

    let app_exec = spec.app_exec_key(exe);
    if has_selected_files && let Some(ref exec_key) = app_exec {
        let icon = icon_string_for(exe, None);
        let open_cmd = command_string_for(exe, None);
        registry.set(exec_key, "FriendlyAppName", &spec.app_name)?;
        registry.set(exec_key, &spec.owner_value_name, &exe_str)?;
        registry.set(&format!(r"{exec_key}\DefaultIcon"), "", &icon)?;
        registry.set(&format!(r"{exec_key}\shell\open\command"), "", &open_cmd)?;
    }

    let file_caps_key = spec.file_caps_key();
    let url_caps_key = spec.url_caps_key();
    let supported_types_key = app_exec.as_ref().map(|k| format!(r"{k}\SupportedTypes"));

    for entry in &spec.entries {
        let selected = selected_set.contains(&entry.id);
        match entry.kind {
            AssociationKind::FileExtension => {
                let owp_key = open_with_progids_key(&entry.target);
                let class_key = target_class_key(&entry.target);
                if selected {
                    if let Some(ref types_key) = supported_types_key {
                        registry.set(types_key, &entry.target, "")?;
                    }
                    registry.set(&owp_key, &entry.prog_id, "")?;
                    registry.set(&file_caps_key, &entry.target, &entry.prog_id)?;
                    if can_direct_claim_file_ext(registry, spec, entry) {
                        registry.set(&class_key, "", &entry.prog_id)?;
                    }
                } else {
                    registry.remove_value(&file_caps_key, &entry.target)?;
                    if let Some(ref types_key) = supported_types_key {
                        registry.remove_value(types_key, &entry.target)?;
                    }
                    registry.remove_value(&owp_key, &entry.prog_id)?;
                    prune_if_empty(registry, &owp_key)?;
                    remove_file_direct_claim_if_own(registry, spec, entry)?;
                    prune_if_empty(registry, &class_key)?;
                }
            }
            AssociationKind::UrlScheme => {
                let scheme_key = target_class_key(&entry.target);
                if selected {
                    registry.set(&url_caps_key, &entry.target, &entry.prog_id)?;
                    if can_direct_claim_url_scheme(registry, spec, entry) {
                        let prog = spec.find_prog_id(&entry.prog_id);
                        let icon = icon_string_for(exe, prog.and_then(|p| p.icon_path.as_deref()));
                        let open_cmd =
                            command_string_for(exe, prog.and_then(|p| p.open_args.as_deref()));
                        let scheme_title =
                            format!("URL:{}", prog.map_or(&entry.target, |p| &p.display_name));
                        registry.set(&scheme_key, "", &scheme_title)?;
                        registry.set(&scheme_key, "URL Protocol", "")?;
                        registry.set(&format!(r"{scheme_key}\DefaultIcon"), "", &icon)?;
                        registry.set(
                            &format!(r"{scheme_key}\shell\open\command"),
                            "",
                            &open_cmd,
                        )?;
                        registry.set(
                            &spec.software_key(),
                            &url_scheme_record_value(&entry.target),
                            &open_cmd,
                        )?;
                    }
                } else {
                    registry.remove_value(&url_caps_key, &entry.target)?;
                    remove_url_direct_claim_if_own(registry, spec, entry)?;
                }
            }
        }
    }

    if !has_selected_files
        && let Some(ref exec_key) = app_exec
        && owner_of_key(registry, exec_key, &spec.owner_value_name)
            .as_deref()
            .is_some_and(|holder| same_path(holder, exe))
    {
        registry.remove_key(exec_key)?;
    }
    prune_if_empty(registry, &file_caps_key)?;
    prune_if_empty(registry, &url_caps_key)?;

    let caps_key = spec.capabilities_key();
    registry.set(&caps_key, "ApplicationName", &spec.app_name)?;
    registry.set(&caps_key, "ApplicationDescription", &spec.description)?;
    registry.set(&caps_key, &spec.owner_value_name, &exe_str)?;

    registry.set(REGISTERED_APPS_KEY, &spec.app_name, &caps_key)?;
    registry.set(
        &spec.software_key(),
        &owner_value_for_associations(&spec.app_name),
        &exe_str,
    )?;

    registry.changed();
    Ok(())
}

/// Removes only association keys owned by `exe`, preserving another copy's registration and
/// unrelated applications. Safe to run during `--remove-handlers` on uninstall.
pub fn unregister(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
) -> io::Result<()> {
    let assoc_owner_value = owner_value_for_associations(&spec.app_name);
    let mut removed_any_prog_id = false;
    let mut any_prog_id_left = false;

    for prog in &spec.prog_ids {
        let key = prog_id_key(&prog.id);
        if !registry.key_exists(&key) {
            continue;
        }
        let owner = owner_of_key(registry, &key, &spec.owner_value_name);
        if owner
            .as_deref()
            .is_some_and(|holder| same_path(holder, exe))
        {
            registry.remove_key(&key)?;
            removed_any_prog_id = true;
            for entry in spec
                .entries
                .iter()
                .filter(|e| e.prog_id.eq_ignore_ascii_case(&prog.id))
            {
                match entry.kind {
                    AssociationKind::FileExtension => {
                        let owp_key = open_with_progids_key(&entry.target);
                        remove_file_direct_claim_if_own(registry, spec, entry)?;
                        registry.remove_value(&owp_key, &entry.prog_id)?;
                        prune_if_empty(registry, &owp_key)?;
                        prune_if_empty(registry, &target_class_key(&entry.target))?;
                    }
                    AssociationKind::UrlScheme => {
                        remove_url_direct_claim_if_own(registry, spec, entry)?;
                    }
                }
            }
        } else {
            any_prog_id_left = true;
        }
    }

    if let Some(exec_key) = spec.app_exec_key(exe)
        && owner_of_key(registry, &exec_key, &spec.owner_value_name)
            .as_deref()
            .is_some_and(|holder| same_path(holder, exe))
    {
        registry.remove_key(&exec_key)?;
    }

    let caps_key = spec.capabilities_key();
    let caps_owner = registry
        .get(&caps_key, &spec.owner_value_name)
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            registry
                .get(&spec.software_key(), &assoc_owner_value)
                .filter(|v| !v.is_empty())
                .map(PathBuf::from)
        });

    if !any_prog_id_left
        && (removed_any_prog_id
            || caps_owner
                .as_deref()
                .is_some_and(|holder| same_path(holder, exe)))
    {
        registry.remove_key(&caps_key)?;
        if let Some(target) = registry.get(REGISTERED_APPS_KEY, &spec.app_name)
            && target.eq_ignore_ascii_case(&caps_key)
        {
            registry.remove_value(REGISTERED_APPS_KEY, &spec.app_name)?;
        }
    }

    if let Some(holder) = registry.get(&spec.software_key(), &assoc_owner_value)
        && same_path(Path::new(&holder), exe)
    {
        registry.remove_value(&spec.software_key(), &assoc_owner_value)?;
    }
    prune_if_empty(registry, &spec.software_key())?;

    registry.changed();
    Ok(())
}

/// Inspects current `HKCU` registration state and live per-entry ownership relative to `exe`.
pub fn status(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    configured_ids: Option<&[String]>,
    enabled: Option<bool>,
    portable: bool,
) -> FileAssociationsStatus {
    let registered = is_registered(registry, spec);
    let assoc_owner_value = owner_value_for_associations(&spec.app_name);

    let holder_path = if registered {
        spec.prog_ids
            .iter()
            .find_map(|prog| owner_of_key(registry, &prog_id_key(&prog.id), &spec.owner_value_name))
            .or_else(|| {
                registry
                    .get(&spec.capabilities_key(), &spec.owner_value_name)
                    .filter(|v| !v.is_empty())
                    .map(PathBuf::from)
            })
            .or_else(|| {
                registry
                    .get(&spec.software_key(), &assoc_owner_value)
                    .filter(|v| !v.is_empty())
                    .map(PathBuf::from)
            })
            .map(|p| p.display().to_string())
    } else {
        None
    };

    let owned_by_this_copy = registered
        && holder_path
            .as_deref()
            .is_some_and(|holder| same_path(Path::new(holder), exe));

    let effective_ids =
        resolve_selected_ids(registry, spec, exe, configured_ids, enabled, portable);
    let entries = spec
        .entries
        .iter()
        .map(|entry| inspect_entry(registry, spec, exe, entry))
        .collect();

    FileAssociationsStatus {
        registered,
        owned_by_this_copy,
        holder_path,
        default_apps_uri: default_apps_uri(&spec.app_name),
        effective_ids,
        entries,
    }
}

/// Live Windows `HKEY_CURRENT_USER` / `HKEY_LOCAL_MACHINE` registry and shell association backend.
pub struct WindowsRegistry;

#[cfg(windows)]
mod windows_imp {
    use std::io;
    use std::ptr;

    use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS, WIN32_ERROR};
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WRITE, REG_OPTION_NON_VOLATILE,
        REG_SZ, RRF_RT_REG_SZ, RegCloseKey, RegCreateKeyExW, RegDeleteKeyValueW, RegGetValueW,
        RegOpenKeyExW, RegQueryInfoKeyW, RegSetValueExW,
    };
    use windows::Win32::UI::Shell::{
        ASSOCF, ASSOCF_IS_PROTOCOL, ASSOCF_NONE, ASSOCSTR, ASSOCSTR_EXECUTABLE,
        ASSOCSTR_FRIENDLYAPPNAME, ASSOCSTR_PROGID, AssocQueryStringW, SHCNE_ASSOCCHANGED,
        SHCNF_IDLIST, SHChangeNotify, SHDeleteKeyW, ShellExecuteW,
    };
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::{PCWSTR, PWSTR};

    use super::{
        AssociationKind, DEFAULT_APPS_FALLBACK_URI, Registry, ShellAssociation, WindowsRegistry,
        default_apps_uri,
    };
    use crate::win32::wide_text;

    fn checked(err: WIN32_ERROR) -> io::Result<()> {
        if err == ERROR_SUCCESS {
            Ok(())
        } else {
            Err(io::Error::from_raw_os_error(err.0 as i32))
        }
    }

    struct OpenKey(HKEY);
    impl OpenKey {
        fn read(root: HKEY, key: &str) -> Option<Self> {
            let wide_key = wide_text(key);
            let mut handle = HKEY::default();
            // SAFETY: NUL-terminated key name outlives the call; handle is owned and closed on drop.
            let status = unsafe {
                RegOpenKeyExW(
                    root,
                    PCWSTR(wide_key.as_ptr()),
                    Some(0),
                    KEY_READ,
                    &mut handle,
                )
            };
            (status == ERROR_SUCCESS).then_some(Self(handle))
        }
    }

    impl Drop for OpenKey {
        fn drop(&mut self) {
            if !self.0.is_invalid() && !self.0.0.is_null() {
                // SAFETY: `OpenKey` owns `self.0` exclusively.
                unsafe {
                    let _ = RegCloseKey(self.0);
                }
            }
        }
    }

    fn read_value(root: HKEY, key: &str, name: &str) -> Option<String> {
        let wide_key = wide_text(key);
        let wide_name = wide_text(name);
        let mut size = 0u32;
        // SAFETY: Queries required buffer size first; both strings are NUL-terminated.
        unsafe {
            let status = RegGetValueW(
                root,
                PCWSTR(wide_key.as_ptr()),
                PCWSTR(wide_name.as_ptr()),
                RRF_RT_REG_SZ,
                None,
                None,
                Some(&mut size),
            );
            if status != ERROR_SUCCESS || size == 0 {
                return None;
            }
            let mut buf = vec![0u16; (size as usize).div_ceil(2)];
            let status = RegGetValueW(
                root,
                PCWSTR(wide_key.as_ptr()),
                PCWSTR(wide_name.as_ptr()),
                RRF_RT_REG_SZ,
                None,
                Some(buf.as_mut_ptr().cast()),
                Some(&mut size),
            );
            if status != ERROR_SUCCESS {
                return None;
            }
            let len = buf.iter().position(|c| *c == 0).unwrap_or(buf.len());
            Some(String::from_utf16_lossy(&buf[..len]))
        }
    }

    fn query_assoc(flags: ASSOCF, what: ASSOCSTR, target: &str) -> (i32, Option<String>) {
        let wide_target = wide_text(target);
        let wide_verb = wide_text("open");
        let mut len = 1024u32;
        let mut buf = vec![0u16; len as usize];
        // SAFETY: NUL-terminated inputs and sized output buffer outlive `AssocQueryStringW`.
        let hr = unsafe {
            AssocQueryStringW(
                flags,
                what,
                PCWSTR(wide_target.as_ptr()),
                PCWSTR(wide_verb.as_ptr()),
                Some(PWSTR(buf.as_mut_ptr())),
                &mut len,
            )
        };
        if hr.is_err() {
            return (hr.0, None);
        }
        let end = buf.iter().position(|c| *c == 0).unwrap_or(buf.len());
        let text = String::from_utf16_lossy(&buf[..end]);
        (0, (!text.is_empty()).then_some(text))
    }

    pub(super) fn open_default_apps(registered_app_name: &str) -> io::Result<()> {
        let specific = wide_text(&default_apps_uri(registered_app_name));
        let verb = wide_text("open");
        // SAFETY: Launches Windows Settings URI with NUL-terminated strings.
        let res = unsafe {
            ShellExecuteW(
                None,
                PCWSTR(verb.as_ptr()),
                PCWSTR(specific.as_ptr()),
                None,
                None,
                SW_SHOWNORMAL,
            )
        };
        if (res.0 as isize) > 32 {
            return Ok(());
        }
        let fallback = wide_text(DEFAULT_APPS_FALLBACK_URI);
        // SAFETY: Falls back to top-level Default Apps URI.
        let res = unsafe {
            ShellExecuteW(
                None,
                PCWSTR(verb.as_ptr()),
                PCWSTR(fallback.as_ptr()),
                None,
                None,
                SW_SHOWNORMAL,
            )
        };
        if (res.0 as isize) > 32 {
            Ok(())
        } else {
            Err(io::Error::other("failed to open Windows Default Apps"))
        }
    }

    impl Registry for WindowsRegistry {
        fn get(&self, key: &str, name: &str) -> Option<String> {
            read_value(HKEY_CURRENT_USER, key, name)
        }

        fn get_hklm(&self, key: &str, name: &str) -> Option<String> {
            read_value(HKEY_LOCAL_MACHINE, key, name)
        }

        fn key_exists(&self, key: &str) -> bool {
            OpenKey::read(HKEY_CURRENT_USER, key).is_some()
        }

        fn key_exists_hklm(&self, key: &str) -> bool {
            OpenKey::read(HKEY_LOCAL_MACHINE, key).is_some()
        }

        fn resolve_association(&self, kind: AssociationKind, target: &str) -> ShellAssociation {
            // `ERROR_NO_ASSOCIATION` (0x80070483)
            const HRESULT_NO_ASSOC: i32 = 0x8007_0483_u32 as i32;
            let flags = match kind {
                AssociationKind::UrlScheme => ASSOCF_IS_PROTOCOL,
                AssociationKind::FileExtension => ASSOCF_NONE,
            };
            let (hr, executable) = query_assoc(flags, ASSOCSTR_EXECUTABLE, target);
            if hr == HRESULT_NO_ASSOC {
                return ShellAssociation::None;
            }
            if hr != 0 {
                return ShellAssociation::FallbackToRegistry;
            }
            let (_, prog_id) = query_assoc(flags, ASSOCSTR_PROGID, target);
            let (_, friendly_app_name) = query_assoc(flags, ASSOCSTR_FRIENDLYAPPNAME, target);
            ShellAssociation::Handler {
                executable,
                prog_id,
                friendly_app_name,
            }
        }

        fn is_empty(&self, key: &str) -> bool {
            let Some(open) = OpenKey::read(HKEY_CURRENT_USER, key) else {
                return true;
            };
            let (mut subkeys, mut values) = (0u32, 0u32);
            // SAFETY: Only subkey/value count out-pointers are passed.
            let status = unsafe {
                RegQueryInfoKeyW(
                    open.0,
                    None,
                    None,
                    None,
                    Some(&mut subkeys),
                    None,
                    None,
                    Some(&mut values),
                    None,
                    None,
                    None,
                    None,
                )
            };
            status == ERROR_SUCCESS && subkeys == 0 && values == 0
        }

        fn set(&self, key: &str, name: &str, data: &str) -> io::Result<()> {
            let wide_key = wide_text(key);
            let wide_name = wide_text(name);
            let wide_data = wide_text(data);
            let mut handle = HKEY::default();
            // SAFETY: Creates/opens key with NUL-terminated strings, writes `REG_SZ`, closes handle.
            unsafe {
                checked(RegCreateKeyExW(
                    HKEY_CURRENT_USER,
                    PCWSTR(wide_key.as_ptr()),
                    Some(0),
                    None,
                    REG_OPTION_NON_VOLATILE,
                    KEY_WRITE,
                    None,
                    &mut handle,
                    None,
                ))?;
                let bytes = std::slice::from_raw_parts(
                    wide_data.as_ptr().cast::<u8>(),
                    wide_data.len() * 2,
                );
                let result = checked(RegSetValueExW(
                    handle,
                    PCWSTR(wide_name.as_ptr()),
                    Some(0),
                    REG_SZ,
                    Some(bytes),
                ));
                let _ = RegCloseKey(handle);
                result
            }
        }

        fn remove_value(&self, key: &str, name: &str) -> io::Result<()> {
            let wide_key = wide_text(key);
            let wide_name = wide_text(name);
            // SAFETY: NUL-terminated key and value names outlive the call.
            let status = unsafe {
                RegDeleteKeyValueW(
                    HKEY_CURRENT_USER,
                    PCWSTR(wide_key.as_ptr()),
                    PCWSTR(wide_name.as_ptr()),
                )
            };
            if status == ERROR_FILE_NOT_FOUND {
                return Ok(());
            }
            checked(status)
        }

        fn remove_key(&self, key: &str) -> io::Result<()> {
            let wide_key = wide_text(key);
            // SAFETY: NUL-terminated key name outlives `SHDeleteKeyW`.
            let status = unsafe { SHDeleteKeyW(HKEY_CURRENT_USER, PCWSTR(wide_key.as_ptr())) };
            if status == ERROR_FILE_NOT_FOUND {
                return Ok(());
            }
            checked(status)
        }

        fn changed(&self) {
            // SAFETY: `SHCNE_ASSOCCHANGED` accepts null item pointers.
            unsafe {
                SHChangeNotify(
                    SHCNE_ASSOCCHANGED,
                    SHCNF_IDLIST,
                    Some(ptr::null()),
                    Some(ptr::null()),
                );
            }
        }
    }
}

#[cfg(not(windows))]
impl Registry for WindowsRegistry {
    fn get(&self, _key: &str, _name: &str) -> Option<String> {
        None
    }
    fn key_exists(&self, _key: &str) -> bool {
        false
    }
    fn is_empty(&self, _key: &str) -> bool {
        true
    }
    fn set(&self, _key: &str, _name: &str, _data: &str) -> io::Result<()> {
        Err(io::Error::from(io::ErrorKind::Unsupported))
    }
    fn remove_value(&self, _key: &str, _name: &str) -> io::Result<()> {
        Ok(())
    }
    fn remove_key(&self, _key: &str) -> io::Result<()> {
        Ok(())
    }
    fn changed(&self) {}
}

/// Thread-safe in-memory registry mock for unit-testing association logic without touching Windows.
#[derive(Default)]
pub struct FakeRegistry {
    keys: Mutex<BTreeMap<String, BTreeMap<String, String>>>,
    hklm: Mutex<BTreeMap<String, BTreeMap<String, String>>>,
    shell_assocs: Mutex<BTreeMap<String, ShellAssociation>>,
    changes: Mutex<u32>,
}

impl FakeRegistry {
    pub fn set_hklm(&self, key: &str, name: &str, data: &str) {
        let lower = key.to_ascii_lowercase();
        let mut guard = self.hklm.lock().unwrap_or_else(PoisonError::into_inner);
        let mut built = String::new();
        for segment in lower.split('\\') {
            if !built.is_empty() {
                built.push('\\');
            }
            built.push_str(segment);
            guard.entry(built.clone()).or_default();
        }
        guard
            .entry(lower)
            .or_default()
            .insert(name.to_ascii_lowercase(), data.to_owned());
    }

    pub fn set_shell_association(
        &self,
        kind: AssociationKind,
        target: &str,
        assoc: ShellAssociation,
    ) {
        let key = format!("{kind:?}:{}", target.to_ascii_lowercase());
        self.shell_assocs
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(key, assoc);
    }

    pub fn change_count(&self) -> u32 {
        *self.changes.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Registry for FakeRegistry {
    fn get(&self, key: &str, name: &str) -> Option<String> {
        self.keys
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&key.to_ascii_lowercase())?
            .get(&name.to_ascii_lowercase())
            .cloned()
    }

    fn get_hklm(&self, key: &str, name: &str) -> Option<String> {
        self.hklm
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&key.to_ascii_lowercase())?
            .get(&name.to_ascii_lowercase())
            .cloned()
    }

    fn key_exists(&self, key: &str) -> bool {
        self.keys
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .contains_key(&key.to_ascii_lowercase())
    }

    fn key_exists_hklm(&self, key: &str) -> bool {
        self.hklm
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .contains_key(&key.to_ascii_lowercase())
    }

    fn resolve_association(&self, kind: AssociationKind, target: &str) -> ShellAssociation {
        let key = format!("{kind:?}:{}", target.to_ascii_lowercase());
        self.shell_assocs
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&key)
            .cloned()
            .unwrap_or(ShellAssociation::FallbackToRegistry)
    }

    fn is_empty(&self, key: &str) -> bool {
        let lower = key.to_ascii_lowercase();
        let prefix = format!(r"{lower}\");
        let guard = self.keys.lock().unwrap_or_else(PoisonError::into_inner);
        !guard.get(&lower).is_some_and(|v| !v.is_empty())
            && !guard.keys().any(|k| k.starts_with(&prefix))
    }

    fn set(&self, key: &str, name: &str, data: &str) -> io::Result<()> {
        let lower = key.to_ascii_lowercase();
        let mut guard = self.keys.lock().unwrap_or_else(PoisonError::into_inner);
        let mut built = String::new();
        for segment in lower.split('\\') {
            if !built.is_empty() {
                built.push('\\');
            }
            built.push_str(segment);
            guard.entry(built.clone()).or_default();
        }
        guard
            .entry(lower)
            .or_default()
            .insert(name.to_ascii_lowercase(), data.to_owned());
        Ok(())
    }

    fn remove_value(&self, key: &str, name: &str) -> io::Result<()> {
        if let Some(values) = self
            .keys
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get_mut(&key.to_ascii_lowercase())
        {
            values.remove(&name.to_ascii_lowercase());
        }
        Ok(())
    }

    fn remove_key(&self, key: &str) -> io::Result<()> {
        let lower = key.to_ascii_lowercase();
        let prefix = format!(r"{lower}\");
        self.keys
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .retain(|k, _| k != &lower && !k.starts_with(&prefix));
        Ok(())
    }

    fn changed(&self) {
        *self.changes.lock().unwrap_or_else(PoisonError::into_inner) += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hodoku_like_spec() -> AppAssociationsSpec {
        let mut spec =
            AppAssociationsSpec::new("Hodoku", "Fast archive extractor and browser for Windows.");
        spec.exe_name = Some("Hodoku.exe".to_owned());
        spec.prog_ids
            .push(ProgIdSpec::new("Hodoku.Archive", "Hodoku Archive"));
        spec.entries.push(
            AssociationEntrySpec::file_ext(".zip", "Hodoku.Archive")
                .with_group("common")
                .with_default_selected(true),
        );
        spec.entries.push(
            AssociationEntrySpec::file_ext(".7z", "Hodoku.Archive")
                .with_group("common")
                .with_default_selected(true),
        );
        spec.entries.push(
            AssociationEntrySpec::file_ext(".tar", "Hodoku.Archive").with_group("unixCompressed"),
        );
        spec
    }

    fn tsundoku_like_spec() -> AppAssociationsSpec {
        let mut spec =
            AppAssociationsSpec::new("Tsundoku", "Downloads videos, posts and torrents.");
        spec.prog_ids
            .push(ProgIdSpec::new("Tsundoku.Torrent", "Torrent File"));
        spec.prog_ids
            .push(ProgIdSpec::new("Tsundoku.Magnet", "Magnet Link"));
        spec.entries.push(
            AssociationEntrySpec::file_ext(".torrent", "Tsundoku.Torrent")
                .with_default_selected(false),
        );
        spec.entries.push(
            AssociationEntrySpec::url_scheme("magnet", "Tsundoku.Magnet")
                .with_default_selected(false),
        );
        spec
    }

    #[test]
    fn registers_multi_extension_app_respecting_user_choice_and_hklm() {
        let reg = FakeRegistry::default();
        let spec = hodoku_like_spec();
        let exe = Path::new(r"C:\Apps\Hodoku\Hodoku.exe");

        // UserChoiceLatest on .zip owned by Bandizip
        reg.set(r"Software\Classes\Bandizip.zip", "", "Bandizip ZIP")
            .unwrap();
        reg.set(
            &format!(r"{FILE_EXTS_KEY}\.zip\UserChoiceLatest\ProgId"),
            "ProgId",
            "Bandizip.zip",
        )
        .unwrap();
        // HKLM-only default on .7z -> safe to direct-claim under HKCU
        reg.set_hklm(r"Software\Classes\Windows.7z", "", "7z File");
        reg.set_hklm(r"Software\Classes\.7z", "", "Windows.7z");

        let selected = resolve_selected_ids(&reg, &spec, exe, None, None, false);
        assert_eq!(selected, vec![".7z".to_owned(), ".zip".to_owned()]);

        apply(&reg, &spec, exe, &selected).unwrap();
        assert_eq!(reg.change_count(), 1);
        assert_eq!(
            reg.get(r"Software\Classes\.zip", ""),
            None,
            "must not override UserChoiceLatest"
        );
        assert_eq!(
            reg.get(r"Software\Classes\.zip\OpenWithProgids", "Hodoku.Archive")
                .as_deref(),
            Some("")
        );
        assert_eq!(
            reg.get(r"Software\Classes\.7z", "").as_deref(),
            Some("Hodoku.Archive")
        );
        assert_eq!(
            reg.get(r"Software\Hodoku\Capabilities\FileAssociations", ".zip")
                .as_deref(),
            Some("Hodoku.Archive")
        );
        assert_eq!(
            reg.get(REGISTERED_APPS_KEY, "Hodoku").as_deref(),
            Some(r"Software\Hodoku\Capabilities")
        );

        let st = status(&reg, &spec, exe, Some(&selected), Some(true), false);
        assert!(st.registered);
        assert!(st.owned_by_this_copy);
        let zip = st.entries.iter().find(|e| e.id == ".zip").unwrap();
        assert_eq!(zip.owner_kind, AssociationOwnerKind::Other);
        assert!(!zip.can_direct_claim);
        let seven_z = st.entries.iter().find(|e| e.id == ".7z").unwrap();
        assert_eq!(seven_z.owner_kind, AssociationOwnerKind::ThisAppDirect);
    }

    #[test]
    fn registers_multi_progid_torrent_and_magnet_and_preserves_other_copy_on_unregister() {
        let reg = FakeRegistry::default();
        let spec = tsundoku_like_spec();
        let installed = Path::new(r"C:\Apps\Tsundoku\Tsundoku.exe");
        let portable = Path::new(r"D:\Portable\Tsundoku\Tsundoku.exe");

        // Register magnet + .torrent for installed copy
        apply(
            &reg,
            &spec,
            installed,
            &["magnet".into(), ".torrent".into()],
        )
        .unwrap();
        assert_eq!(
            reg.get(r"Software\Classes\Tsundoku.Magnet", "URL Protocol")
                .as_deref(),
            Some("")
        );
        assert_eq!(
            reg.get(r"Software\Classes\magnet\shell\open\command", "")
                .as_deref(),
            Some(r#""C:\Apps\Tsundoku\Tsundoku.exe" "%1""#)
        );
        assert_eq!(
            reg.get(r"Software\Tsundoku\Capabilities\URLAssociations", "magnet")
                .as_deref(),
            Some("Tsundoku.Magnet")
        );

        // Portable copy trying to unregister must NOT touch installed copy's keys
        unregister(&reg, &spec, portable).unwrap();
        assert!(is_registered(&reg, &spec));
        assert!(reg.key_exists(r"Software\Classes\magnet"));

        // Deselecting only magnet removes Tsundoku.Magnet and magnet scheme, keeps .torrent
        apply(&reg, &spec, installed, &[".torrent".into()]).unwrap();
        assert!(!reg.key_exists(r"Software\Classes\Tsundoku.Magnet"));
        assert!(!reg.key_exists(r"Software\Classes\magnet"));
        assert!(reg.key_exists(r"Software\Classes\Tsundoku.Torrent"));

        // Unregistering by installed copy removes everything cleanly
        unregister(&reg, &spec, installed).unwrap();
        assert!(!is_registered(&reg, &spec));
        assert!(!reg.key_exists(r"Software\Tsundoku\Capabilities"));
    }

    #[test]
    fn maps_shell_association_states_including_other_copy_and_windows_asks() {
        let reg = FakeRegistry::default();
        let spec = tsundoku_like_spec();
        let exe = Path::new(r"C:\Apps\Tsundoku\Tsundoku.exe");

        reg.set_shell_association(
            AssociationKind::UrlScheme,
            "magnet",
            ShellAssociation::Handler {
                executable: Some(r"D:\Other\Tsundoku.exe".to_owned()),
                prog_id: Some("Tsundoku.Magnet".to_owned()),
                friendly_app_name: Some("Tsundoku".to_owned()),
            },
        );
        reg.set_shell_association(
            AssociationKind::FileExtension,
            ".torrent",
            ShellAssociation::Handler {
                executable: Some(r"C:\Windows\System32\OpenWith.exe".to_owned()),
                prog_id: Some("Undecided".to_owned()),
                friendly_app_name: None,
            },
        );

        let st = status(&reg, &spec, exe, Some(&[]), Some(false), true);
        let magnet = st.entries.iter().find(|e| e.id == "magnet").unwrap();
        assert_eq!(magnet.owner_kind, AssociationOwnerKind::OtherCopy);
        assert_eq!(
            magnet.holder_path.as_deref(),
            Some(r"D:\Other\Tsundoku.exe")
        );

        let torrent = st.entries.iter().find(|e| e.id == ".torrent").unwrap();
        assert_eq!(torrent.owner_kind, AssociationOwnerKind::WindowsAsks);
    }

    #[test]
    fn portable_default_is_empty_and_does_not_steal_foreign_url_scheme() {
        let reg = FakeRegistry::default();
        let spec = tsundoku_like_spec();
        let exe = Path::new(r"D:\Portable\Tsundoku\Tsundoku.exe");

        reg.set(
            r"Software\Classes\magnet\shell\open\command",
            "",
            r#""C:\Program Files\qBittorrent\qbittorrent.exe" "%1""#,
        )
        .unwrap();

        assert!(resolve_selected_ids(&reg, &spec, exe, None, None, true).is_empty());
        apply(&reg, &spec, exe, &["magnet".into()]).unwrap();
        assert_eq!(
            reg.get(r"Software\Classes\magnet\shell\open\command", "")
                .as_deref(),
            Some(r#""C:\Program Files\qBittorrent\qbittorrent.exe" "%1""#)
        );
    }
}
