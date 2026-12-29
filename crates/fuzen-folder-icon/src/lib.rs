//! The icon Windows shows for a folder, for apps that list folders:
//! - [`folder_icon`] reads the folder's hidden `desktop.ini` and says which file holds its icon.
//! - [`extract_icon_png`] turns an icon inside an `.exe`, `.dll`, `.ico` or `.lnk` into a PNG.
//!
//! Nothing is written or cached here: each app decides what to keep.

mod desktop_ini;
mod extract;

pub use desktop_ini::{FolderIcon, decode_text, expand_env_vars, folder_icon, parse_desktop_ini};
pub use extract::extract_icon_png;

#[derive(Debug, thiserror::Error)]
pub enum FolderIconError {
    #[error("Icon file not found")]
    NotFound,
    #[error("The file holds no icon at that position")]
    NoIcon,
    #[error("Icons can only be extracted on Windows")]
    Unsupported,
    #[error("Could not encode the icon: {0}")]
    Encode(String),
}
