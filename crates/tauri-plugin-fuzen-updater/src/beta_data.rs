//! What a beta may change for good: copied before the first beta, and put back when the user goes back to Stable.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

const BACKUP_FOLDER: &str = "before-beta";
const BACKUP_PART_FOLDER: &str = "before-beta.part";
/// What the beta had written, moved here when the older data is put back.
const ASIDE_FOLDER: &str = "from-beta";
const LIST_FILE: &str = "saved.json";
const PUT_BACK_FILE: &str = "put-back";

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedItem {
    name: String,
    /// False when it didn't exist, so that putting back removes what the beta made.
    existed: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedList {
    version: String,
    items: Vec<SavedItem>,
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Copies a file or a folder. `skip` is the updates folder, which may sit inside the data it copies.
fn copy_all(from: &Path, to: &Path, skip: &Path) -> io::Result<()> {
    if from == skip {
        return Ok(());
    }
    if !from.is_dir() {
        if let Some(parent) = to.parent() {
            fs::create_dir_all(parent)?;
        }
        return fs::copy(from, to).map(|_| ());
    }
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        copy_all(&entry.path(), &to.join(entry.file_name()), skip)?;
    }
    Ok(())
}

fn move_all(from: &Path, to: &Path, skip: &Path) -> io::Result<()> {
    if from == skip || !from.exists() {
        return Ok(());
    }
    if !from.is_dir() || !skip.starts_with(from) {
        if let Some(parent) = to.parent() {
            fs::create_dir_all(parent)?;
        }
        return fs::rename(from, to);
    }
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        move_all(&entry.path(), &to.join(entry.file_name()), skip)?;
    }
    Ok(())
}

fn remove_folder(folder: &Path) -> io::Result<()> {
    match fs::remove_dir_all(folder) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// Copies `paths` as they are under `version`, the last stable version before the first beta. Replaces an older copy.
pub fn save_before_beta(updates_dir: &Path, paths: &[PathBuf], version: &str) -> io::Result<()> {
    let part = updates_dir.join(BACKUP_PART_FOLDER);
    remove_folder(&part)?;
    fs::create_dir_all(&part)?;
    let mut items = Vec::new();
    for path in paths {
        let item = SavedItem {
            name: name_of(path),
            existed: path.exists(),
        };
        if item.existed {
            copy_all(path, &part.join("data").join(&item.name), updates_dir)?;
        }
        items.push(item);
    }
    let list = SavedList {
        version: version.to_owned(),
        items,
    };
    fs::write(part.join(LIST_FILE), serde_json::to_vec_pretty(&list)?)?;
    forget_saved_data(updates_dir)?;
    fs::rename(&part, updates_dir.join(BACKUP_FOLDER))
}

pub fn forget_saved_data(updates_dir: &Path) -> io::Result<()> {
    remove_folder(&updates_dir.join(BACKUP_FOLDER))
}

pub fn has_saved_data(updates_dir: &Path) -> bool {
    updates_dir.join(BACKUP_FOLDER).join(LIST_FILE).is_file()
}

/// Asks the stable version to put the saved data back when it starts, before the app opens any of it.
pub fn ask_to_put_back(updates_dir: &Path, asked: bool) -> io::Result<()> {
    let marker = updates_dir.join(BACKUP_FOLDER).join(PUT_BACK_FILE);
    if asked {
        return fs::write(marker, []);
    }
    match fs::remove_file(marker) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// Puts the saved data back if that was asked. What the beta had written is moved aside, not deleted.
/// Returns whether something was put back.
pub fn put_back_if_asked(updates_dir: &Path, paths: &[PathBuf]) -> io::Result<bool> {
    let backup = updates_dir.join(BACKUP_FOLDER);
    if !backup.join(PUT_BACK_FILE).is_file() {
        return Ok(false);
    }
    let list: SavedList = serde_json::from_slice(&fs::read(backup.join(LIST_FILE))?)?;
    let aside = updates_dir.join(ASIDE_FOLDER);
    remove_folder(&aside)?;
    for path in paths {
        let name = name_of(path);
        let Some(item) = list.items.iter().find(|item| item.name == name) else {
            continue;
        };
        move_all(path, &aside.join(&name), updates_dir)?;
        if item.existed {
            copy_all(&backup.join("data").join(&name), path, updates_dir)?;
        }
    }
    ask_to_put_back(updates_dir, false)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn puts_back_what_was_there_before_the_beta() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("data");
        let updates = data.join("updates");
        let (settings, log) = (dir.path().join("settings.json"), dir.path().join("app.log"));
        fs::create_dir_all(&updates).unwrap();
        fs::create_dir_all(data.join("lists")).unwrap();
        fs::write(updates.join("staged.json"), "updates").unwrap();
        fs::write(data.join("lists").join("a.txt"), "old").unwrap();
        fs::write(&settings, "old settings").unwrap();
        let paths = [data.clone(), settings.clone(), log.clone()];

        assert!(!has_saved_data(&updates));
        save_before_beta(&updates, &paths, "0.4.0").unwrap();
        assert!(has_saved_data(&updates));
        assert!(!put_back_if_asked(&updates, &paths).unwrap());

        fs::write(data.join("lists").join("a.txt"), "new").unwrap();
        fs::write(data.join("lists").join("b.txt"), "added").unwrap();
        fs::write(&settings, "new settings").unwrap();
        fs::write(&log, "made by the beta").unwrap();
        ask_to_put_back(&updates, true).unwrap();
        assert!(put_back_if_asked(&updates, &paths).unwrap());

        let read = |path: &Path| fs::read_to_string(path).unwrap();
        assert_eq!(read(&data.join("lists").join("a.txt")), "old");
        assert!(!data.join("lists").join("b.txt").exists());
        assert_eq!(read(&settings), "old settings");
        assert!(!log.exists());
        assert_eq!(read(&updates.join("staged.json")), "updates");
        let aside = updates.join(ASIDE_FOLDER);
        assert_eq!(
            read(&aside.join("data").join("lists").join("b.txt")),
            "added"
        );
        assert_eq!(read(&aside.join("settings.json")), "new settings");
        assert!(!put_back_if_asked(&updates, &paths).unwrap());
    }

    #[test]
    fn an_app_with_nothing_to_save_can_still_go_back() {
        let dir = tempfile::tempdir().unwrap();
        save_before_beta(dir.path(), &[], "0.4.0").unwrap();
        assert!(has_saved_data(dir.path()));
        ask_to_put_back(dir.path(), true).unwrap();
        assert!(put_back_if_asked(dir.path(), &[]).unwrap());
    }
}
