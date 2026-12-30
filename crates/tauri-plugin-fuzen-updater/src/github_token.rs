//! Local GitHub token persistence for private-repository update checks.
//!
//! Stored in `app_local_data_dir()` outside the movable `data/` folder and roaming backups.
//! Raw token values are never returned to the WebView or included in error messages.

use std::fs;
use std::path::Path;

pub const TOKEN_FILE_NAME: &str = "updater-token";

/// Returns the trimmed token if present and non-empty.
pub fn read_token_file(path: &Path) -> Option<String> {
    let raw = fs::read_to_string(path).ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_owned())
    }
}

/// Returns `true` when a non-empty token file exists on disk.
pub fn has_token_file(path: &Path) -> bool {
    read_token_file(path).is_some()
}

/// Validates and atomically persists a trimmed GitHub token.
pub fn write_token_file(path: &Path, token: &str) -> Result<(), String> {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Err("Enter a non-empty GitHub token.".to_owned());
    }
    if trimmed.chars().any(char::is_whitespace) {
        return Err("GitHub tokens cannot contain spaces or newlines.".to_owned());
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("Couldn't prepare token folder: {err}"))?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, trimmed).map_err(|err| format!("Couldn't save GitHub token: {err}"))?;
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path).map_err(|err| {
        let _ = fs::remove_file(&tmp);
        format!("Couldn't finalize GitHub token file: {err}")
    })?;
    Ok(())
}

/// Deletes the saved token file if it exists.
pub fn clear_token_file(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("Couldn't remove GitHub token: {err}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_file_round_trips_and_clears_safely() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested").join(TOKEN_FILE_NAME);

        assert!(!has_token_file(&path));
        assert_eq!(read_token_file(&path), None);

        assert!(write_token_file(&path, "   ").is_err());
        assert!(write_token_file(&path, "tok with space").is_err());

        write_token_file(&path, "  ghp_exampleToken123 \n").unwrap();
        assert!(has_token_file(&path));
        assert_eq!(
            read_token_file(&path).as_deref(),
            Some("ghp_exampleToken123")
        );

        clear_token_file(&path).unwrap();
        assert!(!has_token_file(&path));
        clear_token_file(&path).unwrap();
    }
}
