//! Per-user Windows Default Apps registration (`HKCU`) for file extensions and URL protocols.
//!
//! Supports multiple ProgIDs per app (for example `Hodoku.Archive` across 31 archive formats, or
//! `Tsundoku.Torrent` + `Tsundoku.Magnet` for `.torrent` files and `magnet:` URLs), never touches
//! Windows-protected `UserChoice` / `UserChoiceLatest`, and removes only keys owned by the current
//! executable path so installed and portable copies coexist safely alongside `--remove-handlers`.
//!
//! Entries that share a declared ProgID each get their own (`Hodoku.Archive.zip`), so that one can
//! be let go without the others: no app can clear a default chosen in Windows, but Windows drops it
//! once its ProgID is gone. A default an earlier version set to the shared ProgID keeps using it.
//!
//! - [`apply`] follows the user's ticks: it claims every ticked file extension without another app's
//!   default chosen in Windows (remembering the app it replaces, to give it back on untick) and URL
//!   schemes nobody else holds. Windows follows the claim unless another app is listed for the
//!   extension too: then it asks the user, and [`AssociationEntryStatus::can_direct_claim`] says so.
//!   Unticking lets go of the entry, also when it was chosen in Windows.
//! - [`refresh`] runs at startup: it repairs this copy's registration after a move or a reinstall,
//!   without taking anything from another app or from another copy that still exists.
//! - [`unregister`] is for uninstalling, and removes everything this copy registered.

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
    /// ProgID identifier matching one entry in [`AppAssociationsSpec::prog_ids`]. When several
    /// entries share it, each is registered under its own, named after it (`Hodoku.Archive.zip`).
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

    /// This entry's own ProgID where others share [`Self::prog_id`].
    fn split_prog_id(&self) -> String {
        format!("{}.{}", self.prog_id, self.target.trim_start_matches('.'))
    }

    /// The two ProgIDs this entry can be registered under.
    fn possible_prog_ids(&self) -> [String; 2] {
        [self.split_prog_id(), self.prog_id.clone()]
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

    /// Every ProgID the app can register.
    fn handler_ids(&self) -> BTreeSet<String> {
        self.entries
            .iter()
            .map(AssociationEntrySpec::split_prog_id)
            .chain(self.prog_ids.iter().map(|prog| prog.id.clone()))
            .collect()
    }

    fn is_handler_id(&self, prog_id: &str) -> bool {
        self.handler_ids()
            .iter()
            .any(|id| id.eq_ignore_ascii_case(prog_id.trim()))
    }

    fn is_own_prog_id(&self, prog_id: &str, exe: &Path) -> bool {
        let trimmed = prog_id.trim();
        if self.is_handler_id(trimmed) {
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
    /// Whether ticking the entry is enough. It isn't when another app was chosen in Windows, or when
    /// one is listed for the extension, because Windows then asks the user.
    pub can_direct_claim: bool,
    /// Windows opens these files as a drive (`.iso`, `.vhd`), which a claim would replace.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub mounted_by_windows: bool,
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
    /// Names of the keys directly under `key` (`HKCU`).
    fn subkeys(&self, _key: &str) -> Vec<String> {
        Vec::new()
    }
    /// Names of the values in `key`, for the user (`HKCU`) and the machine (`HKLM`) together.
    fn value_names(&self, _key: &str) -> Vec<String> {
        Vec::new()
    }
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

/// The ProgIDs Windows lists for the extension: those apps registered, and those Explorer remembers
/// from earlier use, which stay there after an app moves on to another ProgID.
fn listed_prog_ids(registry: &dyn Registry, ext: &str) -> Vec<String> {
    let mut prog_ids = registry.value_names(&open_with_progids_key(ext));
    prog_ids.extend(remembered_prog_ids(registry, ext));
    prog_ids
}

fn remembered_prog_ids(registry: &dyn Registry, ext: &str) -> Vec<String> {
    registry.value_names(&format!(r"{FILE_EXTS_KEY}\{ext}\OpenWithProgids"))
}

fn url_scheme_record_value(scheme: &str) -> String {
    format!("UrlSchemeCommand:{scheme}")
}

/// Under the app's key: the ProgID that opened `ext` before this app took it over.
fn previous_default_value(ext: &str) -> String {
    format!("PreviousDefault:{ext}")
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

fn user_choice_root(kind: AssociationKind) -> &'static str {
    match kind {
        AssociationKind::FileExtension => FILE_EXTS_KEY,
        AssociationKind::UrlScheme => URL_ASSOCS_KEY,
    }
}

fn user_choice_prog_id(
    registry: &dyn Registry,
    kind: AssociationKind,
    target: &str,
) -> Option<String> {
    let root = user_choice_root(kind);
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

/// Every default chosen in Windows: its type and its ProgID. It covers types outside the app's own
/// list too, because **Open With** can point any of them at `Applications\<exe>`.
fn windows_choices(registry: &dyn Registry) -> Vec<(AssociationKind, String, String)> {
    [AssociationKind::FileExtension, AssociationKind::UrlScheme]
        .into_iter()
        .flat_map(|kind| {
            registry
                .subkeys(user_choice_root(kind))
                .into_iter()
                .filter_map(move |target| {
                    let prog_id = user_choice_prog_id(registry, kind, &target)?;
                    Some((kind, target, prog_id.trim().to_owned()))
                })
        })
        .collect()
}

/// The ProgID this app would register for `entry` that a default chosen in Windows names.
fn chosen_handler_id(registry: &dyn Registry, entry: &AssociationEntrySpec) -> Option<String> {
    let choice = user_choice_prog_id(registry, entry.kind, &entry.target)?;
    entry
        .possible_prog_ids()
        .into_iter()
        .find(|id| id.eq_ignore_ascii_case(choice.trim()))
}

/// The ProgID to register for each of `selected_ids`: the one a default chosen in Windows already
/// names, so that it keeps working, or else one no other entry uses.
fn handler_ids_for(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    selected_ids: &[String],
) -> BTreeMap<String, String> {
    let entries: Vec<&AssociationEntrySpec> = selected_ids
        .iter()
        .filter_map(|id| spec.find_entry(id))
        .collect();
    let mut chosen_ids: Vec<String> = entries
        .iter()
        .filter_map(|entry| chosen_handler_id(registry, entry))
        .collect();
    chosen_ids.extend(prog_ids_chosen_elsewhere(registry, spec));
    entries
        .into_iter()
        .map(|entry| {
            let is_shared_id = |id: &String| id.eq_ignore_ascii_case(&entry.prog_id);
            let handler_id = chosen_handler_id(registry, entry).unwrap_or_else(|| {
                let is_shared = spec
                    .entries
                    .iter()
                    .filter(|other| other.prog_id.eq_ignore_ascii_case(&entry.prog_id))
                    .nth(1)
                    .is_some();
                // While the shared ProgID stays and Explorer remembers it for this extension,
                // Windows counts it as a second app beside the entry's own ProgID, and asks.
                let has_to_share = chosen_ids.iter().any(is_shared_id)
                    && remembered_prog_ids(registry, &entry.target)
                        .iter()
                        .any(is_shared_id);
                if is_shared && !has_to_share {
                    entry.split_prog_id()
                } else {
                    entry.prog_id.clone()
                }
            });
            (entry.id.clone(), handler_id)
        })
        .collect()
}

/// The app's registered ProgIDs that Windows uses for a type outside the app's list, which no tick
/// could let go.
fn prog_ids_chosen_elsewhere(registry: &dyn Registry, spec: &AppAssociationsSpec) -> Vec<String> {
    let chosen: Vec<String> = windows_choices(registry)
        .into_iter()
        .filter(|(kind, target, _)| {
            !spec
                .entries
                .iter()
                .any(|entry| entry.kind == *kind && entry.target.eq_ignore_ascii_case(target))
        })
        .map(|(_, _, prog_id)| prog_id)
        .collect();
    spec.handler_ids()
        .into_iter()
        .filter(|id| {
            chosen
                .iter()
                .any(|prog_id| prog_id.eq_ignore_ascii_case(id))
                && registry.key_exists(&prog_id_key(id))
        })
        .collect()
}

/// The app's ProgIDs that stay when only `selected` is ticked: those it needs, and any that Windows
/// uses for a type outside the app's list.
fn handler_ids_to_keep(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    selected: &BTreeMap<String, String>,
) -> BTreeSet<String> {
    selected
        .values()
        .cloned()
        .chain(prog_ids_chosen_elsewhere(registry, spec))
        .collect()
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

/// ProgIDs whose files Windows opens as a drive.
fn is_windows_mount_prog_id(prog_id: &str) -> bool {
    let trimmed = prog_id.trim();
    trimmed.eq_ignore_ascii_case("Windows.IsoFile")
        || trimmed.eq_ignore_ascii_case("Windows.VhdFile")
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

/// Whether a default chosen in Windows opens `entry` with an app other than this one.
fn has_foreign_user_choice(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    entry: &AssociationEntrySpec,
) -> bool {
    user_choice_prog_id(registry, entry.kind, &entry.target).is_some_and(|prog_id| {
        !spec.is_own_prog_id(&prog_id, exe) && prog_id_exists(registry, &prog_id)
    })
}

/// Whether another installed app is listed for the extension in `OpenWithProgids`, its own or the one
/// Explorer keeps. Measured on Windows 11 26H2: Windows then ignores plain defaults and asks which
/// app to use. An uninstalled app, `SupportedTypes`, `OpenWithList` and Default Apps entries don't
/// have that effect.
fn has_rival_handler(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    entry: &AssociationEntrySpec,
) -> bool {
    listed_prog_ids(registry, &entry.target)
        .iter()
        .filter(|prog_id| !prog_id.is_empty() && !spec.is_handler_id(prog_id))
        .any(|prog_id| {
            let shell_key = format!(r"{}\shell", prog_id_key(prog_id));
            registry.key_exists(&shell_key) || registry.key_exists_hklm(&shell_key)
        })
}

/// The other app's live ProgID set as the plain per-user default for `entry`, if any.
fn foreign_file_default(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    entry: &AssociationEntrySpec,
) -> Option<String> {
    registry
        .get(&target_class_key(&entry.target), "")
        .map(|value| value.trim().to_owned())
        .filter(|value| !spec.is_handler_id(value) && prog_id_exists(registry, value))
}

fn claim_file_ext(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    entry: &AssociationEntrySpec,
    handler_id: &str,
) -> io::Result<()> {
    if let Some(previous) = foreign_file_default(registry, spec, entry) {
        registry.set(
            &spec.software_key(),
            &previous_default_value(&entry.target),
            &previous,
        )?;
    }
    registry.set(&target_class_key(&entry.target), "", handler_id)
}

fn can_direct_claim_url_scheme(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    entry: &AssociationEntrySpec,
) -> bool {
    if has_foreign_user_choice(registry, spec, exe, entry) {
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
    exe: &Path,
    entry: &AssociationEntrySpec,
) -> bool {
    // Windows remembers a default chosen for this app, and follows it as soon as the ProgID is back.
    let is_chosen = user_choice_prog_id(registry, entry.kind, &entry.target)
        .is_some_and(|prog_id| spec.is_own_prog_id(&prog_id, exe));
    match entry.kind {
        AssociationKind::FileExtension => {
            is_chosen
                || !has_foreign_user_choice(registry, spec, exe, entry)
                    && !has_rival_handler(registry, spec, entry)
        }
        AssociationKind::UrlScheme => {
            is_chosen || can_direct_claim_url_scheme(registry, spec, exe, entry)
        }
    }
}

/// Whether this copy already holds everything a claim writes for `entry`.
fn is_claimed_by_this_copy(
    registry: &dyn Registry,
    exe: &Path,
    entry: &AssociationEntrySpec,
) -> bool {
    let command_exe = |key: &str| {
        registry
            .get(&format!(r"{key}\shell\open\command"), "")
            .and_then(|command| exe_in_command(&command))
    };
    let class_key = target_class_key(&entry.target);
    let holder = match entry.kind {
        AssociationKind::FileExtension => registry
            .get(&class_key, "")
            .filter(|value| {
                entry
                    .possible_prog_ids()
                    .iter()
                    .any(|id| id.eq_ignore_ascii_case(value.trim()))
            })
            .and_then(|prog_id| command_exe(&prog_id_key(&prog_id))),
        AssociationKind::UrlScheme => command_exe(&class_key),
    };
    holder.is_some_and(|path| same_path(&path, exe))
}

fn inspect_entry(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    entry: &AssociationEntrySpec,
) -> AssociationEntryStatus {
    let can_claim = can_direct_claim(registry, spec, exe, entry);
    // Registering this copy is enough to take over from another one, unless the default chosen in
    // Windows is neither the app's ProgID nor its `Applications\<exe>` entry.
    let can_replace_copy = user_choice_prog_id(registry, entry.kind, &entry.target)
        .filter(|prog_id| prog_id_exists(registry, prog_id))
        .is_none_or(|prog_id| spec.is_own_prog_id(&prog_id, exe));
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
        mounted_by_windows: false,
    };

    let association = registry.resolve_association(entry.kind, &entry.target);
    // When Windows ignores a claim that is in place, claiming again changes nothing.
    let can_claim = can_claim
        && (association == ShellAssociation::FallbackToRegistry
            || !is_claimed_by_this_copy(registry, exe, entry));

    match association {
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
                        can_replace_copy,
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
            return AssociationEntryStatus {
                mounted_by_windows: prog_id.as_deref().is_some_and(is_windows_mount_prog_id),
                ..make(
                    AssociationOwnerKind::Other,
                    Some(owner_label),
                    executable,
                    can_claim,
                )
            };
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
                is_other_copy,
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
                    true,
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
                true,
            );
        }
        return make(
            AssociationOwnerKind::Other,
            Some(friendly_owner_name(registry, spec, exe, &prog_id)),
            None,
            can_claim,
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
        return AssociationEntryStatus {
            mounted_by_windows: is_windows_mount_prog_id(&prog_id),
            ..make(
                AssociationOwnerKind::Other,
                Some(friendly_owner_name(registry, spec, exe, &prog_id)),
                None,
                can_claim,
            )
        };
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
    spec.handler_ids()
        .iter()
        .any(|id| registry.key_exists(&prog_id_key(id)))
        || registry.get(REGISTERED_APPS_KEY, &spec.app_name).is_some()
}

/// Gives a claimed file extension back to the app that had it, or to Windows when there was none.
fn release_file_ext(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    entry: &AssociationEntrySpec,
) -> io::Result<()> {
    let class_key = target_class_key(&entry.target);
    let record_name = previous_default_value(&entry.target);
    let previous = registry.get(&spec.software_key(), &record_name);
    if registry
        .get(&class_key, "")
        .is_some_and(|value| spec.is_handler_id(&value))
    {
        match previous
            .as_deref()
            .filter(|prog_id| prog_id_exists(registry, prog_id))
        {
            Some(prog_id) => registry.set(&class_key, "", prog_id)?,
            None => registry.remove_value(&class_key, "")?,
        }
    }
    if previous.is_some() {
        registry.remove_value(&spec.software_key(), &record_name)?;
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

/// Applies the user's ticks (`selected_ids`) to the current user's `HKCU` keys for `exe`.
///
/// A ticked file extension Windows doesn't protect is taken over at once, even from another app;
/// unticking gives it back. An unticked entry chosen in Windows is let go too: Windows opens it with
/// the previous app or asks, and follows its choice again once the entry is ticked. Two such choices
/// stay, for only Windows can change them: one made through **Open With**, which names the program
/// itself, and one an earlier version made for a ProgID that a ticked entry still uses.
///
/// Call it when the user changes the ticks. For startup there is [`refresh`].
pub fn apply(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    selected_ids: &[String],
) -> io::Result<()> {
    write_selection(registry, spec, exe, selected_ids, true)
}

/// Repairs this copy's registration at startup, after its folder moved or a reinstall removed it.
/// Returns whether anything had to be written.
///
/// Does nothing when no entry is selected or when another copy that still exists holds the
/// registration, and never takes a file extension from another app.
pub fn refresh(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    configured_ids: Option<&[String]>,
    enabled: Option<bool>,
    portable: bool,
) -> io::Result<bool> {
    let selected = resolve_selected_ids(registry, spec, exe, configured_ids, enabled, portable);
    if selected.is_empty() {
        return Ok(false);
    }
    let held_elsewhere = registration_holder(registry, spec)
        .is_some_and(|holder| !same_path(&holder, exe) && holder.is_file());
    if held_elsewhere || is_registration_current(registry, spec, exe, &selected) {
        return Ok(false);
    }
    write_selection(registry, spec, exe, &selected, false)?;
    Ok(true)
}

/// The executable that wrote the app's registration last.
fn registration_holder(registry: &dyn Registry, spec: &AppAssociationsSpec) -> Option<PathBuf> {
    let recorded = |key: &str, name: &str| {
        registry
            .get(key, name)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
    };
    recorded(&spec.capabilities_key(), &spec.owner_value_name)
        .or_else(|| {
            spec.handler_ids()
                .iter()
                .find_map(|id| owner_of_key(registry, &prog_id_key(id), &spec.owner_value_name))
        })
        .or_else(|| {
            recorded(
                &spec.software_key(),
                &owner_value_for_associations(&spec.app_name),
            )
        })
}

/// Whether everything [`refresh`] would write for `selected_ids` is already there.
fn is_registration_current(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    selected_ids: &[String],
) -> bool {
    let handler_ids = handler_ids_for(registry, spec, selected_ids);
    let is_listed = registry
        .get(REGISTERED_APPS_KEY, &spec.app_name)
        .is_some_and(|target| target.eq_ignore_ascii_case(&spec.capabilities_key()));
    is_listed
        && handler_ids
            .iter()
            .filter_map(|(id, handler_id)| Some((spec.find_entry(id)?, handler_id)))
            .all(|(entry, handler_id)| {
                let open_args = spec
                    .find_prog_id(&entry.prog_id)
                    .and_then(|prog| prog.open_args.as_deref());
                let command = Some(command_string_for(exe, open_args));
                let command_under =
                    |key: &str| registry.get(&format!(r"{key}\shell\open\command"), "");
                let class_key = target_class_key(&entry.target);
                let (caps_key, is_claimed) = match entry.kind {
                    AssociationKind::FileExtension => (
                        spec.file_caps_key(),
                        registry
                            .get(&open_with_progids_key(&entry.target), handler_id)
                            .is_some()
                            && (has_foreign_user_choice(registry, spec, exe, entry)
                                || foreign_file_default(registry, spec, entry).is_some()
                                || registry.get(&class_key, "").as_deref()
                                    == Some(handler_id.as_str())),
                    ),
                    AssociationKind::UrlScheme => (
                        spec.url_caps_key(),
                        !can_direct_claim_url_scheme(registry, spec, exe, entry)
                            || command_under(&class_key) == command,
                    ),
                };
                is_claimed
                    && command_under(&prog_id_key(handler_id)) == command
                    && registry.get(&caps_key, &entry.target).as_deref()
                        == Some(handler_id.as_str())
            })
}

/// Writes `selected_ids` for `exe`; `take_over` also claims file extensions another app holds.
fn write_selection(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    selected_ids: &[String],
    take_over: bool,
) -> io::Result<()> {
    // Each ticked entry's ID, with the ProgID to register for it.
    let selected = handler_ids_for(registry, spec, selected_ids);
    if selected.is_empty() {
        return release(registry, spec, exe, true);
    }
    let kept_ids = handler_ids_to_keep(registry, spec, &selected);

    let exe_str = exe.display().to_string();
    for entry in &spec.entries {
        let (Some(handler_id), Some(prog)) =
            (selected.get(&entry.id), spec.find_prog_id(&entry.prog_id))
        else {
            continue;
        };
        let key = prog_id_key(handler_id);
        let icon = icon_string_for(exe, prog.icon_path.as_deref());
        let open_cmd = command_string_for(exe, prog.open_args.as_deref());
        let needs_url_proto = spec.entries.iter().any(|other| {
            other.kind == AssociationKind::UrlScheme && selected.get(&other.id) == Some(handler_id)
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
    }
    for id in spec.handler_ids().difference(&kept_ids) {
        let key = prog_id_key(id);
        if owner_of_key(registry, &key, &spec.owner_value_name)
            .as_deref()
            .is_some_and(|holder| same_path(holder, exe))
        {
            registry.remove_key(&key)?;
        }
    }

    let has_selected_files = spec
        .entries
        .iter()
        .any(|e| e.kind == AssociationKind::FileExtension && selected.contains_key(&e.id));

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
        let handler_id = selected.get(&entry.id);
        // Unticked, but opened through a ProgID that has to stay.
        let kept_choice = chosen_handler_id(registry, entry)
            .filter(|id| handler_id.is_none() && kept_ids.contains(id));
        match entry.kind {
            AssociationKind::FileExtension => {
                let owp_key = open_with_progids_key(&entry.target);
                let class_key = target_class_key(&entry.target);
                for id in entry.possible_prog_ids() {
                    if handler_id.or(kept_choice.as_ref()) != Some(&id) {
                        registry.remove_value(&owp_key, &id)?;
                    }
                }
                if let Some(handler_id) = handler_id {
                    if let Some(ref types_key) = supported_types_key {
                        registry.set(types_key, &entry.target, "")?;
                    }
                    registry.set(&owp_key, handler_id, "")?;
                    registry.set(&file_caps_key, &entry.target, handler_id)?;
                    if !has_foreign_user_choice(registry, spec, exe, entry)
                        && (take_over || foreign_file_default(registry, spec, entry).is_none())
                    {
                        claim_file_ext(registry, spec, entry, handler_id)?;
                    }
                } else {
                    if let Some(ref types_key) = supported_types_key {
                        registry.remove_value(types_key, &entry.target)?;
                    }
                    if kept_choice.is_none() {
                        registry.remove_value(&file_caps_key, &entry.target)?;
                    }
                    prune_if_empty(registry, &owp_key)?;
                    release_file_ext(registry, spec, entry)?;
                    prune_if_empty(registry, &class_key)?;
                }
            }
            AssociationKind::UrlScheme => {
                let scheme_key = target_class_key(&entry.target);
                if let Some(handler_id) = handler_id {
                    registry.set(&url_caps_key, &entry.target, handler_id)?;
                    if can_direct_claim_url_scheme(registry, spec, exe, entry) {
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
                    if kept_choice.is_none() {
                        registry.remove_value(&url_caps_key, &entry.target)?;
                    }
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
        && !is_app_exec_chosen_in_windows(registry, exec_key)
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

/// Whether a default chosen in Windows opens with the app's `Applications\<exe>` entry.
fn is_app_exec_chosen_in_windows(registry: &dyn Registry, app_exec_key: &str) -> bool {
    let choices = windows_choices(registry);
    choices
        .iter()
        .any(|(_, _, prog_id)| prog_id_key(prog_id).eq_ignore_ascii_case(app_exec_key))
}

/// Removes only association keys owned by `exe`, preserving another copy's registration and
/// unrelated applications. Safe to run during `--remove-handlers` on uninstall.
///
/// Handlers go even when a default chosen in Windows uses them, since the app is leaving. To follow
/// an emptied selection, call [`apply`] instead.
pub fn unregister(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
) -> io::Result<()> {
    release(registry, spec, exe, false)
}

/// Lets go of every entry. An app that `is_staying` keeps what only Windows can change.
fn release(
    registry: &dyn Registry,
    spec: &AppAssociationsSpec,
    exe: &Path,
    is_staying: bool,
) -> io::Result<()> {
    let assoc_owner_value = owner_value_for_associations(&spec.app_name);
    let file_caps_key = spec.file_caps_key();
    let url_caps_key = spec.url_caps_key();
    let is_holder = |key: &str| {
        owner_of_key(registry, key, &spec.owner_value_name)
            .as_deref()
            .is_some_and(|holder| same_path(holder, exe))
    };
    let (held_ids, foreign_ids): (BTreeSet<String>, BTreeSet<String>) = spec
        .handler_ids()
        .into_iter()
        .filter(|id| registry.key_exists(&prog_id_key(id)))
        .partition(|id| is_holder(&prog_id_key(id)));
    let mut kept_ids = BTreeSet::new();
    if is_staying {
        kept_ids = handler_ids_to_keep(registry, spec, &BTreeMap::new());
        kept_ids.retain(|id| held_ids.contains(id));
    }

    for id in held_ids.difference(&kept_ids) {
        registry.remove_key(&prog_id_key(id))?;
    }
    for entry in &spec.entries {
        let possible_ids = entry.possible_prog_ids();
        if !possible_ids.iter().any(|id| held_ids.contains(id)) {
            continue;
        }
        let kept_choice = chosen_handler_id(registry, entry).filter(|id| kept_ids.contains(id));
        let caps_key = match entry.kind {
            AssociationKind::FileExtension => &file_caps_key,
            AssociationKind::UrlScheme => &url_caps_key,
        };
        if kept_choice.is_none()
            && registry
                .get(caps_key, &entry.target)
                .is_some_and(|id| !foreign_ids.contains(&id))
        {
            registry.remove_value(caps_key, &entry.target)?;
        }
        match entry.kind {
            AssociationKind::FileExtension => {
                let owp_key = open_with_progids_key(&entry.target);
                let class_key = target_class_key(&entry.target);
                for id in &possible_ids {
                    if !foreign_ids.contains(id) && kept_choice.as_ref() != Some(id) {
                        registry.remove_value(&owp_key, id)?;
                    }
                }
                if registry
                    .get(&class_key, "")
                    .is_none_or(|id| !foreign_ids.contains(&id))
                {
                    release_file_ext(registry, spec, entry)?;
                }
                prune_if_empty(registry, &owp_key)?;
                prune_if_empty(registry, &class_key)?;
            }
            AssociationKind::UrlScheme => remove_url_direct_claim_if_own(registry, spec, entry)?,
        }
    }
    prune_if_empty(registry, &file_caps_key)?;
    prune_if_empty(registry, &url_caps_key)?;

    if let Some(exec_key) = spec.app_exec_key(exe)
        && is_holder(&exec_key)
    {
        if is_staying && is_app_exec_chosen_in_windows(registry, &exec_key) {
            registry.remove_key(&format!(r"{exec_key}\SupportedTypes"))?;
        } else {
            registry.remove_key(&exec_key)?;
        }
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

    if foreign_ids.is_empty()
        && kept_ids.is_empty()
        && (!held_ids.is_empty()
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

    if kept_ids.is_empty()
        && let Some(holder) = registry.get(&spec.software_key(), &assoc_owner_value)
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
    let holder_path = registered
        .then(|| registration_holder(registry, spec))
        .flatten()
        .map(|holder| holder.display().to_string());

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
        REG_SZ, RRF_RT_REG_SZ, RegCloseKey, RegCreateKeyExW, RegDeleteKeyValueW, RegEnumKeyExW,
        RegEnumValueW, RegGetValueW, RegOpenKeyExW, RegQueryInfoKeyW, RegSetValueExW,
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
        default_apps_uri, is_windows_builtin_prog_id,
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
            let (_, prog_id) = query_assoc(flags, ASSOCSTR_PROGID, target);
            if hr == HRESULT_NO_ASSOC {
                // Windows opens some types itself, without a program: it mounts an .iso as a drive.
                return match prog_id.filter(|id| is_windows_builtin_prog_id(id)) {
                    Some(id) => ShellAssociation::Handler {
                        executable: None,
                        prog_id: Some(id),
                        friendly_app_name: None,
                    },
                    None => ShellAssociation::None,
                };
            }
            if hr != 0 {
                return ShellAssociation::FallbackToRegistry;
            }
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

        fn subkeys(&self, key: &str) -> Vec<String> {
            let Some(open) = OpenKey::read(HKEY_CURRENT_USER, key) else {
                return Vec::new();
            };
            let mut names = Vec::new();
            // Key names have at most 255 characters.
            let mut buf = [0u16; 256];
            loop {
                let mut len = buf.len() as u32;
                // SAFETY: `open.0` is valid, and `len` holds the size of the output buffer.
                let status = unsafe {
                    RegEnumKeyExW(
                        open.0,
                        names.len() as u32,
                        Some(PWSTR(buf.as_mut_ptr())),
                        &mut len,
                        None,
                        None,
                        None,
                        None,
                    )
                };
                if status != ERROR_SUCCESS {
                    return names;
                }
                names.push(String::from_utf16_lossy(&buf[..len as usize]));
            }
        }

        fn value_names(&self, key: &str) -> Vec<String> {
            // Value names have at most 16,383 characters.
            let mut buf = vec![0u16; 16_384];
            let mut names = Vec::new();
            for root in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
                let Some(open) = OpenKey::read(root, key) else {
                    continue;
                };
                for index in 0.. {
                    let mut len = buf.len() as u32;
                    // SAFETY: `open.0` is valid, and `len` holds the size of the output buffer.
                    let status = unsafe {
                        RegEnumValueW(
                            open.0,
                            index,
                            Some(PWSTR(buf.as_mut_ptr())),
                            &mut len,
                            None,
                            None,
                            None,
                            None,
                        )
                    };
                    if status != ERROR_SUCCESS {
                        break;
                    }
                    names.push(String::from_utf16_lossy(&buf[..len as usize]));
                }
            }
            names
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

    fn subkeys(&self, key: &str) -> Vec<String> {
        let prefix = format!(r"{}\", key.to_ascii_lowercase());
        self.keys
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .keys()
            .filter_map(|name| name.strip_prefix(&prefix))
            .filter(|name| !name.contains('\\'))
            .map(str::to_owned)
            .collect()
    }

    fn value_names(&self, key: &str) -> Vec<String> {
        let lower = key.to_ascii_lowercase();
        [&self.keys, &self.hklm]
            .into_iter()
            .flat_map(|root| {
                let guard = root.lock().unwrap_or_else(PoisonError::into_inner);
                guard
                    .get(&lower)
                    .map(|values| values.keys().cloned().collect::<Vec<_>>())
                    .unwrap_or_default()
            })
            .collect()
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
            reg.get(
                r"Software\Classes\.zip\OpenWithProgids",
                "Hodoku.Archive.zip"
            )
            .as_deref(),
            Some("")
        );
        assert_eq!(
            reg.get(r"Software\Classes\.7z", "").as_deref(),
            Some("Hodoku.Archive.7z")
        );
        assert_eq!(
            reg.get(r"Software\Hodoku\Capabilities\FileAssociations", ".zip")
                .as_deref(),
            Some("Hodoku.Archive.zip")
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

    const EDITOR_EXE: &str = r"C:\Apps\Editor\Editor.exe";
    const EDITOR_APP_KEY: &str = r"Software\Classes\Applications\Editor.exe";

    fn editor_spec() -> AppAssociationsSpec {
        let mut spec = AppAssociationsSpec::new("Editor", "Text editor.");
        spec.exe_name = Some("Editor.exe".to_owned());
        spec.prog_ids = vec![
            ProgIdSpec::new("Editor.Markdown", "Markdown Document"),
            ProgIdSpec::new("Editor.Text", "Plain Text Document"),
        ];
        spec.entries = vec![
            AssociationEntrySpec::file_ext(".md", "Editor.Markdown"),
            AssociationEntrySpec::file_ext(".txt", "Editor.Text"),
        ];
        spec
    }

    fn choose_in_windows(reg: &FakeRegistry, ext: &str, prog_id: &str) {
        reg.set(
            &format!(r"{FILE_EXTS_KEY}\{ext}\UserChoiceLatest\ProgId"),
            "ProgId",
            prog_id,
        )
        .unwrap();
    }

    fn entry_status(reg: &FakeRegistry, exe: &Path, id: &str) -> AssociationEntryStatus {
        status(reg, &editor_spec(), exe, Some(&[]), None, true)
            .entries
            .into_iter()
            .find(|entry| entry.id == id)
            .unwrap()
    }

    #[test]
    fn unticking_everything_keeps_defaults_chosen_through_open_with() {
        let reg = FakeRegistry::default();
        let (spec, exe) = (editor_spec(), Path::new(EDITOR_EXE));
        // Open With registers the app by its file name, here for a type the app doesn't even list.
        reg.set(
            &format!(r"{EDITOR_APP_KEY}\shell\open\command"),
            "",
            &command_string_for(exe, None),
        )
        .unwrap();
        choose_in_windows(&reg, ".log", r"Applications\Editor.exe");

        apply(&reg, &spec, exe, &[".md".into()]).unwrap();
        apply(&reg, &spec, exe, &[]).unwrap();

        assert!(reg.key_exists(&format!(r"{EDITOR_APP_KEY}\shell\open\command")));
        assert!(!reg.key_exists(&format!(r"{EDITOR_APP_KEY}\SupportedTypes")));
        assert!(!is_registered(&reg, &spec));

        // Uninstalling does remove it.
        unregister(&reg, &spec, exe).unwrap();
        assert!(!reg.key_exists(EDITOR_APP_KEY));
    }

    const HODOKU_EXE: &str = r"C:\Apps\Hodoku\Hodoku.exe";
    const ARCHIVE_KEY: &str = r"Software\Classes\Hodoku.Archive";

    /// What versions before 0.10.12 wrote: one ProgID for every format.
    fn shared_registration(exe: &Path) -> FakeRegistry {
        let reg = FakeRegistry::default();
        reg.set(
            &format!(r"{ARCHIVE_KEY}\shell\open\command"),
            "",
            &command_string_for(exe, None),
        )
        .unwrap();
        for ext in [".zip", ".7z", ".tar"] {
            reg.set(&target_class_key(ext), "", "Hodoku.Archive")
                .unwrap();
            reg.set(&open_with_progids_key(ext), "Hodoku.Archive", "")
                .unwrap();
            reg.set(
                r"Software\Hodoku\Capabilities\FileAssociations",
                ext,
                "Hodoku.Archive",
            )
            .unwrap();
        }
        reg
    }

    fn archive_status(reg: &FakeRegistry, id: &str) -> AssociationEntryStatus {
        let exe = Path::new(HODOKU_EXE);
        status(reg, &hodoku_like_spec(), exe, Some(&[]), None, true)
            .entries
            .into_iter()
            .find(|entry| entry.id == id)
            .unwrap()
    }

    #[test]
    fn unticking_lets_go_of_a_default_chosen_in_windows() {
        for remaining in [vec![], vec![".7z".to_owned()]] {
            let reg = FakeRegistry::default();
            let (spec, exe) = (hodoku_like_spec(), Path::new(HODOKU_EXE));
            reg.set(r"Software\Classes\Other.zip", "", "Other").unwrap();
            reg.set(r"Software\Classes\.zip", "", "Other.zip").unwrap();
            let both = [".zip".to_owned(), ".7z".to_owned()];
            apply(&reg, &spec, exe, &both).unwrap();
            choose_in_windows(&reg, ".zip", "Hodoku.Archive.zip");
            choose_in_windows(&reg, ".7z", "Hodoku.Archive.7z");
            assert_eq!(
                archive_status(&reg, ".zip").owner_kind,
                AssociationOwnerKind::ThisApp
            );

            apply(&reg, &spec, exe, &remaining).unwrap();

            let released = archive_status(&reg, ".zip");
            assert_eq!(released.owner_kind, AssociationOwnerKind::Other);
            assert!(
                released.can_direct_claim,
                "Windows follows its choice again"
            );
            assert!(!reg.key_exists(r"Software\Classes\Hodoku.Archive.zip"));
            assert_eq!(
                reg.get(r"Software\Hodoku\Capabilities\FileAssociations", ".zip"),
                None
            );
            assert_eq!(
                reg.get(r"Software\Classes\.zip", "").as_deref(),
                Some("Other.zip")
            );
            assert_eq!(
                archive_status(&reg, ".7z").owner_kind == AssociationOwnerKind::ThisApp,
                !remaining.is_empty()
            );
            assert_eq!(is_registered(&reg, &spec), !remaining.is_empty());

            apply(&reg, &spec, exe, &both).unwrap();
            assert_eq!(
                archive_status(&reg, ".zip").owner_kind,
                AssociationOwnerKind::ThisApp
            );
            unregister(&reg, &spec, exe).unwrap();
            assert!(!is_registered(&reg, &spec));
            assert!(!reg.key_exists(r"Software\Hodoku"));
        }
    }

    #[test]
    fn keeps_a_shared_prog_id_while_a_ticked_format_was_chosen_with_it() {
        let (spec, exe) = (hodoku_like_spec(), Path::new(HODOKU_EXE));
        let reg = shared_registration(exe);
        choose_in_windows(&reg, ".zip", "Hodoku.Archive");
        choose_in_windows(&reg, ".7z", "Hodoku.Archive");
        let kind = |id: &str| archive_status(&reg, id).owner_kind;

        apply(&reg, &spec, exe, &[".7z".into(), ".tar".into()]).unwrap();
        assert_eq!(
            kind(".zip"),
            AssociationOwnerKind::ThisApp,
            "not splittable"
        );
        assert_eq!(kind(".7z"), AssociationOwnerKind::ThisApp);
        assert_eq!(
            reg.get(r"Software\Classes\.tar", "").as_deref(),
            Some("Hodoku.Archive.tar")
        );

        apply(&reg, &spec, exe, &[".tar".into()]).unwrap();
        assert!(!reg.key_exists(ARCHIVE_KEY));
        assert_eq!(kind(".zip"), AssociationOwnerKind::Unclaimed);
        assert_eq!(kind(".7z"), AssociationOwnerKind::Unclaimed);
        assert_eq!(kind(".tar"), AssociationOwnerKind::ThisAppDirect);
    }

    #[test]
    fn a_format_explorer_remembers_moves_only_once_the_shared_prog_id_can_go() {
        let (spec, exe) = (hodoku_like_spec(), Path::new(HODOKU_EXE));
        let reg = shared_registration(exe);
        choose_in_windows(&reg, ".zip", "Hodoku.Archive");
        reg.set(
            &format!(r"{FILE_EXTS_KEY}\.tar\OpenWithProgids"),
            "Hodoku.Archive",
            "",
        )
        .unwrap();
        let handler_of = |ext: &str| reg.get(&target_class_key(ext), "").unwrap_or_default();
        let ids = [".zip", ".7z", ".tar"].map(str::to_owned);

        // What 0.10.12 left behind, with Windows asking for .tar.
        let own_key = r"Software\Classes\Hodoku.Archive.tar";
        reg.set(own_key, &spec.owner_value_name, HODOKU_EXE)
            .unwrap();
        reg.set(&target_class_key(".tar"), "", "Hodoku.Archive.tar")
            .unwrap();
        reg.set(&open_with_progids_key(".tar"), "Hodoku.Archive.tar", "")
            .unwrap();

        assert!(refresh(&reg, &spec, exe, Some(&ids), None, false).unwrap());
        assert_eq!(handler_of(".tar"), "Hodoku.Archive");
        assert_eq!(handler_of(".7z"), "Hodoku.Archive.7z", "not remembered");
        assert!(!reg.key_exists(own_key));
        assert_eq!(
            reg.value_names(&open_with_progids_key(".tar")),
            ["hodoku.archive"]
        );
        assert!(!refresh(&reg, &spec, exe, Some(&ids), None, false).unwrap());

        apply(&reg, &spec, exe, &ids[1..]).unwrap();
        assert!(!reg.key_exists(ARCHIVE_KEY), ".zip is let go");
        assert_eq!(handler_of(".tar"), "Hodoku.Archive.tar");
    }

    #[test]
    fn refresh_moves_a_shared_registration_to_one_prog_id_per_format() {
        let (spec, exe) = (hodoku_like_spec(), Path::new(HODOKU_EXE));
        let reg = shared_registration(exe);
        let ids = [".zip".to_owned(), ".tar".to_owned()];
        let run = || refresh(&reg, &spec, exe, Some(&ids), None, false).unwrap();

        assert!(run());
        assert!(!reg.key_exists(ARCHIVE_KEY));
        for ext in [".zip", ".tar"] {
            let own_id = format!("Hodoku.Archive{ext}");
            assert_eq!(
                reg.get(&target_class_key(ext), "").as_deref(),
                Some(own_id.as_str())
            );
            assert_eq!(
                reg.value_names(&open_with_progids_key(ext)),
                [own_id.to_ascii_lowercase()]
            );
            assert_eq!(
                archive_status(&reg, ext).owner_kind,
                AssociationOwnerKind::ThisAppDirect
            );
        }
        assert!(!reg.key_exists(r"Software\Classes\.7z"));
        assert!(!run(), "already current");
    }

    #[test]
    fn unregistering_leaves_another_copys_shared_registration() {
        let folder = tempfile::tempdir().unwrap();
        let older_copy = folder.path().join("Hodoku.exe");
        let (spec, exe) = (hodoku_like_spec(), Path::new(HODOKU_EXE));
        let reg = shared_registration(&older_copy);

        apply(&reg, &spec, exe, &[".zip".into()]).unwrap();
        unregister(&reg, &spec, exe).unwrap();

        assert!(reg.key_exists(ARCHIVE_KEY));
        assert!(!reg.key_exists(r"Software\Classes\Hodoku.Archive.zip"));
        assert_eq!(reg.get(r"Software\Classes\.zip", ""), None);
        assert_eq!(
            reg.get(REGISTERED_APPS_KEY, "Hodoku").as_deref(),
            Some(r"Software\Hodoku\Capabilities")
        );
    }

    #[test]
    fn takes_over_unprotected_defaults_and_gives_them_back() {
        let reg = FakeRegistry::default();
        let (spec, exe) = (editor_spec(), Path::new(EDITOR_EXE));
        reg.set(r"Software\Classes\Other.md", "", "Other").unwrap();
        reg.set(r"Software\Classes\.md", "", "Other.md").unwrap();
        assert!(entry_status(&reg, exe, ".md").can_direct_claim);

        apply(&reg, &spec, exe, &[".md".into()]).unwrap();
        assert_eq!(
            reg.get(r"Software\Classes\.md", "").as_deref(),
            Some("Editor.Markdown")
        );
        // Applying again must not mistake this app for the previous one.
        apply(&reg, &spec, exe, &[".md".into(), ".txt".into()]).unwrap();

        apply(&reg, &spec, exe, &[".txt".into()]).unwrap();
        assert_eq!(
            reg.get(r"Software\Classes\.md", "").as_deref(),
            Some("Other.md")
        );

        apply(&reg, &spec, exe, &[".md".into()]).unwrap();
        unregister(&reg, &spec, exe).unwrap();
        assert_eq!(
            reg.get(r"Software\Classes\.md", "").as_deref(),
            Some("Other.md")
        );
        assert!(!reg.key_exists(r"Software\Editor"));
    }

    #[test]
    fn does_not_give_back_to_an_uninstalled_app_or_over_a_newer_default() {
        let (spec, exe) = (editor_spec(), Path::new(EDITOR_EXE));
        let taken_over = || {
            let reg = FakeRegistry::default();
            reg.set(r"Software\Classes\Other.md", "", "Other").unwrap();
            reg.set(r"Software\Classes\.md", "", "Other.md").unwrap();
            apply(&reg, &spec, exe, &[".md".into()]).unwrap();
            reg
        };

        let reg = taken_over();
        reg.remove_key(r"Software\Classes\Other.md").unwrap();
        apply(&reg, &spec, exe, &[]).unwrap();
        assert_eq!(reg.get(r"Software\Classes\.md", ""), None);

        let reg = taken_over();
        reg.set(r"Software\Classes\Newer.md", "", "Newer").unwrap();
        reg.set(r"Software\Classes\.md", "", "Newer.md").unwrap();
        apply(&reg, &spec, exe, &[]).unwrap();
        assert_eq!(
            reg.get(r"Software\Classes\.md", "").as_deref(),
            Some("Newer.md")
        );
        assert!(!reg.key_exists(r"Software\Editor"));
    }

    #[test]
    fn refresh_repairs_a_moved_or_removed_registration_only() {
        let folder = tempfile::tempdir().unwrap();
        let old_exe = folder.path().join("Old").join("Editor.exe");
        let new_exe = folder.path().join("New").join("Editor.exe");
        let spec = editor_spec();
        let ids = [".md".to_owned()];
        let run = |reg: &FakeRegistry, ids: &[String]| {
            refresh(reg, &spec, &new_exe, Some(ids), None, true).unwrap()
        };
        let reg = FakeRegistry::default();
        assert!(!run(&reg, &[]), "nothing ticked");

        // Moved: the registered file is gone.
        apply(&reg, &spec, &old_exe, &ids).unwrap();
        assert!(run(&reg, &ids));
        assert_eq!(
            entry_status(&reg, &new_exe, ".md").owner_kind,
            AssociationOwnerKind::ThisAppDirect
        );
        let changes = reg.change_count();
        assert!(!run(&reg, &ids), "already current");
        assert_eq!(reg.change_count(), changes);

        // Removed by a reinstall.
        unregister(&reg, &spec, &new_exe).unwrap();
        assert!(run(&reg, &ids));

        // Another app took the type over meanwhile: repairing leaves it alone.
        reg.set(r"Software\Classes\Other.md", "", "Other").unwrap();
        reg.set(r"Software\Classes\.md", "", "Other.md").unwrap();
        assert!(!run(&reg, &ids));
        unregister(&reg, &spec, &new_exe).unwrap();
        assert!(run(&reg, &ids));
        assert_eq!(
            reg.get(r"Software\Classes\.md", "").as_deref(),
            Some("Other.md")
        );

        // Another copy that still exists keeps the registration.
        std::fs::create_dir_all(old_exe.parent().unwrap()).unwrap();
        std::fs::write(&old_exe, "").unwrap();
        apply(&reg, &spec, &old_exe, &ids).unwrap();
        assert!(!run(&reg, &ids));
        assert_eq!(
            entry_status(&reg, &new_exe, ".md").owner_kind,
            AssociationOwnerKind::OtherCopy
        );
    }

    #[test]
    fn reports_files_windows_mounts_as_its_own() {
        let reg = FakeRegistry::default();
        reg.set_shell_association(
            AssociationKind::FileExtension,
            ".md",
            ShellAssociation::Handler {
                executable: None,
                prog_id: Some("Windows.IsoFile".to_owned()),
                friendly_app_name: None,
            },
        );
        let mounted = entry_status(&reg, Path::new(EDITOR_EXE), ".md");
        assert_eq!(mounted.owner_kind, AssociationOwnerKind::Other);
        assert_eq!(mounted.owner_label.as_deref(), Some("Windows"));
        assert!(mounted.mounted_by_windows && mounted.can_direct_claim);

        let json = serde_json::to_string(&mounted).unwrap();
        assert!(json.contains(r#""mountedByWindows":true"#));
        let other = serde_json::to_string(&entry_status(&reg, Path::new(EDITOR_EXE), ".txt"));
        assert!(!other.unwrap().contains("mountedByWindows"));
    }

    #[test]
    fn needs_windows_while_another_installed_app_is_listed_for_the_extension() {
        let exe = Path::new(EDITOR_EXE);
        let list_key = r"Software\Classes\.md\OpenWithProgids";
        let can_claim = |reg: &FakeRegistry| entry_status(reg, exe, ".md").can_direct_claim;

        let reg = FakeRegistry::default();
        reg.set(list_key, "Other.md", "").unwrap();
        assert!(can_claim(&reg), "listed, but uninstalled");
        reg.set(r"Software\Classes\Other.md\shell\open\command", "", "Other")
            .unwrap();
        assert!(!can_claim(&reg));

        let reg = FakeRegistry::default();
        reg.set(r"Software\Classes\Other.md\shell\open\command", "", "Other")
            .unwrap();
        reg.set(
            &format!(r"{FILE_EXTS_KEY}\.md\OpenWithProgids"),
            "Other.md",
            "",
        )
        .unwrap();
        assert!(!can_claim(&reg), "remembered by Explorer");

        let reg = FakeRegistry::default();
        reg.set_hklm(list_key, "ArchiveFolder", "");
        reg.set_hklm(r"Software\Classes\ArchiveFolder\shell\open", "", "");
        assert!(!can_claim(&reg), "listed for the whole PC");

        let reg = FakeRegistry::default();
        apply(&reg, &editor_spec(), exe, &[".md".into()]).unwrap();
        assert!(can_claim(&reg), "this app's own entry");
    }

    #[test]
    fn offers_a_claim_only_where_it_would_change_the_default() {
        let folder = tempfile::tempdir().unwrap();
        let other_copy = folder.path().join("Editor.exe");
        let (spec, exe) = (editor_spec(), Path::new(EDITOR_EXE));

        // Another copy holds a default chosen in Windows: registering this one is enough.
        let reg = FakeRegistry::default();
        apply(&reg, &spec, &other_copy, &[".md".into()]).unwrap();
        choose_in_windows(&reg, ".md", "Editor.Markdown");
        let held = entry_status(&reg, exe, ".md");
        assert_eq!(held.owner_kind, AssociationOwnerKind::OtherCopy);
        assert!(held.can_direct_claim);
        apply(&reg, &spec, exe, &[".md".into()]).unwrap();
        assert_eq!(
            entry_status(&reg, exe, ".md").owner_kind,
            AssociationOwnerKind::ThisApp
        );

        // Windows opens another app although this one's claim is in place.
        let reg = FakeRegistry::default();
        let foreign = ShellAssociation::Handler {
            executable: Some(r"C:\Apps\Other\Other.exe".to_owned()),
            prog_id: Some("Other.md".to_owned()),
            friendly_app_name: Some("Other".to_owned()),
        };
        reg.set_shell_association(AssociationKind::FileExtension, ".md", foreign);
        assert!(entry_status(&reg, exe, ".md").can_direct_claim);
        apply(&reg, &spec, exe, &[".md".into()]).unwrap();
        assert!(!entry_status(&reg, exe, ".md").can_direct_claim);
    }
}
