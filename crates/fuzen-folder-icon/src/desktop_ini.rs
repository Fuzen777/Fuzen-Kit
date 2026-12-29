//! Reads a folder's icon from its `desktop.ini`.

use std::fs;
use std::path::{Path, PathBuf};

/// Where a folder's icon is: a file, and the icon's position in it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FolderIcon {
    pub path: PathBuf,
    /// Position from 0, or a negative Windows resource ID. Always 0 for a plain image.
    pub index: i32,
}

/// The icon set in `folder`'s `desktop.ini`, when there is one and its file exists.
pub fn folder_icon(folder: &Path) -> Option<FolderIcon> {
    let contents = decode_text(&fs::read(folder.join("desktop.ini")).ok()?);
    let (target, index) = parse_desktop_ini(&contents)?;
    // An absolute target replaces the folder; a relative one is inside it.
    let path = folder.join(expand_env_vars(&target));
    path.is_file().then_some(FolderIcon { path, index })
}

/// The icon of `[.ShellClassInfo]`: `IconResource`, or the older `IconFile` with `IconIndex`.
pub fn parse_desktop_ini(contents: &str) -> Option<(String, i32)> {
    let mut in_shell_section = false;
    let mut icon_resource = None;
    let mut icon_file = None;
    let mut icon_index = 0;

    for line in contents.lines().map(str::trim) {
        if line.starts_with(';') || line.starts_with('#') {
            continue;
        }
        if let Some(section) = line.strip_prefix('[').and_then(|l| l.strip_suffix(']')) {
            in_shell_section = section.trim().eq_ignore_ascii_case(".ShellClassInfo");
            continue;
        }
        let Some((key, value)) = line.split_once('=').filter(|_| in_shell_section) else {
            continue;
        };
        let (key, value) = (key.trim(), value.trim());
        if value.is_empty() {
            continue;
        }
        if key.eq_ignore_ascii_case("IconResource") {
            let (path, index) = split_icon_resource(value);
            if !path.is_empty() {
                icon_resource = Some((path, index));
            }
        } else if key.eq_ignore_ascii_case("IconFile") {
            icon_file = Some(strip_quotes(value).to_owned());
        } else if key.eq_ignore_ascii_case("IconIndex")
            && let Ok(index) = value.parse()
        {
            icon_index = index;
        }
    }
    icon_resource.or_else(|| icon_file.map(|path| (path, icon_index)))
}

fn split_icon_resource(value: &str) -> (String, i32) {
    if let Some((path, index)) = value.rsplit_once(',')
        && let Ok(index) = index.trim().parse()
    {
        return (strip_quotes(path.trim()).to_owned(), index);
    }
    (strip_quotes(value).to_owned(), 0)
}

fn strip_quotes(text: &str) -> &str {
    text.strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'))
        .unwrap_or(text)
}

/// Replaces each `%NAME%` that is set in the environment, leaving the others as they are.
pub fn expand_env_vars(raw: &str) -> String {
    let mut expanded = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(start) = rest.find('%') {
        let (before, after) = (&rest[..start], &rest[start + 1..]);
        expanded.push_str(before);
        let value = after
            .find('%')
            .filter(|end| *end > 0)
            .and_then(|end| Some((std::env::var(&after[..end]).ok()?, end)));
        match value {
            Some((value, end)) => {
                expanded.push_str(&value);
                rest = &after[end + 1..];
            }
            None => {
                expanded.push('%');
                rest = after;
            }
        }
    }
    expanded + rest
}

/// Decodes a Windows text file: UTF-16 or UTF-8 by its byte order mark, then UTF-8, then the PC's
/// own code page, which is what Explorer writes `desktop.ini` in unless it needs UTF-16.
pub fn decode_text(bytes: &[u8]) -> String {
    let utf16 = |bytes: &[u8], unit: fn([u8; 2]) -> u16| {
        let units: Vec<u16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| unit(*pair))
            .collect();
        String::from_utf16_lossy(&units)
    };
    match bytes {
        [0xFF, 0xFE, rest @ ..] => utf16(rest, u16::from_le_bytes),
        [0xFE, 0xFF, rest @ ..] => utf16(rest, u16::from_be_bytes),
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        _ => match std::str::from_utf8(bytes) {
            Ok(text) => text.to_owned(),
            Err(_) => decode_ansi(bytes),
        },
    }
}

#[cfg(windows)]
fn decode_ansi(bytes: &[u8]) -> String {
    use windows_sys::Win32::Globalization::{CP_ACP, MultiByteToWideChar};

    let Ok(length) = i32::try_from(bytes.len()) else {
        return String::from_utf8_lossy(bytes).into_owned();
    };
    // One byte never becomes more than one UTF-16 unit in a Windows code page.
    let mut wide = vec![0u16; bytes.len()];
    // SAFETY: both buffers are valid for the lengths given.
    let written = unsafe {
        MultiByteToWideChar(CP_ACP, 0, bytes.as_ptr(), length, wide.as_mut_ptr(), length)
    };
    wide.truncate(usize::try_from(written).unwrap_or(0));
    String::from_utf16_lossy(&wide)
}

#[cfg(not(windows))]
fn decode_ansi(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_desktop_ini_variants() {
        for (contents, expected) in [
            (
                "[.ShellClassInfo]\r\nIconResource=C:\\Icons\\app.dll,-101\r\n",
                Some((r"C:\Icons\app.dll", -101)),
            ),
            (
                "[.shellclassinfo]\nIconResource=\"folder-icon.ico\",0\n",
                Some(("folder-icon.ico", 0)),
            ),
            (
                "[.ShellClassInfo]\nIconFile=%SystemRoot%\\shell32.dll\nIconIndex=3\n",
                Some((r"%SystemRoot%\shell32.dll", 3)),
            ),
            (
                "[.ShellClassInfo]\nIconResource=a,b.ico\n",
                Some(("a,b.ico", 0)),
            ),
            ("[Other]\nIconResource=a.ico,0\n", None),
            ("", None),
        ] {
            let expected = expected.map(|(path, index)| (path.to_owned(), index));
            assert_eq!(parse_desktop_ini(contents), expected, "{contents}");
        }
    }

    #[test]
    fn finds_icons_inside_and_outside_the_folder() {
        let temp = tempfile::tempdir().unwrap();
        let folder = temp.path().join("App");
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("mine.ico"), b"ico").unwrap();
        fs::write(temp.path().join("shared.ico"), b"ico").unwrap();
        let ini = folder.join("desktop.ini");
        assert_eq!(folder_icon(&folder), None);

        // Explorer writes UTF-16 when the text needs it.
        let utf16: Vec<u8> = [0xFF, 0xFE]
            .into_iter()
            .chain(
                "[.ShellClassInfo]\r\nIconResource=mine.ico,0\r\n"
                    .encode_utf16()
                    .flat_map(u16::to_le_bytes),
            )
            .collect();
        fs::write(&ini, utf16).unwrap();
        let expected = |path: PathBuf| Some(FolderIcon { path, index: 0 });
        assert_eq!(folder_icon(&folder), expected(folder.join("mine.ico")));

        let outside = temp.path().join("shared.ico");
        fs::write(
            &ini,
            format!("[.ShellClassInfo]\nIconResource={}\n", outside.display()),
        )
        .unwrap();
        assert_eq!(folder_icon(&folder), expected(outside));

        fs::write(&ini, "[.ShellClassInfo]\nIconResource=gone.ico,0\n").unwrap();
        assert_eq!(folder_icon(&folder), None);
    }

    #[test]
    fn expands_only_known_variables() {
        let path = std::env::var("PATH").unwrap();
        assert_eq!(expand_env_vars("a%PATH%b"), format!("a{path}b"));
        for unchanged in ["%FUZEN_NOT_SET%/x", "100%", "%%", "a%b"] {
            assert_eq!(expand_env_vars(unchanged), unchanged);
        }
    }

    #[test]
    fn decodes_marked_and_unmarked_text() {
        assert_eq!(decode_text(b"\xEF\xBB\xBFic\xC3\xB4ne"), "icône");
        assert_eq!(decode_text("icône".as_bytes()), "icône");
        assert_eq!(decode_text(&[0xFE, 0xFF, 0, b'a']), "a");
        // Not UTF-8: read with the PC's code page rather than failing.
        assert!(decode_text(b"ic\xF4ne").starts_with("ic"));
    }
}
