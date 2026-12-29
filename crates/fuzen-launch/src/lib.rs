//! Shared pure-Rust launch helpers for Fuzen Windows desktop and CLI apps:
//! - Automatic Explorer-token de-elevation (`deelevate`, `APPS-021`)
//! - Unified `.meta.json` install metadata, legacy marker migration, and Windows Uninstall
//!   registry verification (`meta`, `APPS-019`)
//! - Safe restart-to-move data folder switcher (`data_mover`, `APPS-019`)
//! - Per-user Windows file extension and URL protocol associations (`file_associations`, `APPS-033`)
//! - Global keyboard shortcut model and validation (`shortcut`, `APPS-042`)

pub mod data_mover;
pub mod deelevate;
pub mod file_associations;
pub mod meta;
pub mod shortcut;
mod win32;

pub use data_mover::{
    DEFAULT_MOVE_TIMEOUT, DataMoveError, DataMoveOptions, DataMoveRequest, MOVE_DATA_FLAG,
    delete_folder, delete_webview_folders, migrate_legacy_data_folder, move_data_for_restart,
    move_folder_contents, restart_to_move, wait_for_process_exit,
};
pub use deelevate::{
    DEFAULT_OPT_OUT_FLAGS, DeelevateOptions, DeelevateOutcome, NO_DEELEVATE_ENV, NO_DEELEVATE_FLAG,
    build_deelevate_command_line, matches_opt_out_flag, quote_windows_arg,
    should_attempt_deelevate, try_deelevate_current_process, try_deelevate_on_launch,
};
pub use file_associations::{
    AppAssociationsSpec, AssociationEntrySpec, AssociationEntryStatus, AssociationKind,
    AssociationOwnerKind, FakeRegistry, FileAssociationsStatus, ProgIdSpec, REMOVE_HANDLERS_ARG,
    Registry, ShellAssociation, WindowsRegistry, apply as apply_file_associations,
    default_apps_uri, is_registered as is_associations_registered, open_default_apps_settings,
    refresh as refresh_file_associations, resolve_selected_ids, status as file_associations_status,
    unregister as unregister_file_associations,
};
pub use meta::{
    AppMeta, AppRootOptions, DATA_FOLDER_NAME, DataLocationKind, InstallKind, InstallStatus,
    LEGACY_PORTABLE_MARKERS, META_DEFAULT_NOTE, META_FILE_NAME, META_SCHEMA_VERSION,
    ResolvedLocation, UNINSTALLER_NAME, WRITE_CHECK_PREFIX, detect_install_status,
    detect_install_status_with_registry, extract_exe_from_uninstall_string, find_app_root,
    is_installed_for_all_users, is_registered_windows_install, local_app_data_dir,
    migrate_legacy_portable_markers, migrate_legacy_portable_markers_with_registry,
    normalize_comparable_path, probe_writable, read_meta, resolve_data_location,
    resolve_data_location_with_registry, roaming_app_data_dir, switch_orphaned_to_portable,
    uninstall_entry_matches_root, write_meta_atomic,
};
pub use shortcut::{
    Shortcut, ShortcutError, ShortcutKey, VK_0, VK_9, VK_A, VK_F1, VK_F12, VK_SPACE, VK_Z,
};
