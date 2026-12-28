//! Turns `fuzen-setup.exe`, an app's `installer.json` and its files into one signed-ready setup program.

use std::fs;
use std::path::{Path, PathBuf};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use windows::Win32::System::LibraryLoader::{
    BeginUpdateResourceW, EndUpdateResourceW, UpdateResourceW,
};
use windows::core::{HSTRING, PCWSTR};

use crate::manifest::{
    MANIFEST_SCHEMA_VERSION, Manifest, PayloadFile, SourceManifest, check_relative_path,
    parse_version,
};
use crate::payload::{Payload, attach, build_zip, sha256_hex};
use crate::{SetupError, SetupResult};

const USAGE: &str = "Usage: fuzen-pack --manifest <installer.json> --version <x.y.z> --out <setup.exe> [--files-from <folder>] [--stub <fuzen-setup.exe>] [--dev]";

#[derive(Debug, Clone)]
pub struct PackOptions {
    pub manifest: PathBuf,
    pub version: String,
    pub out: PathBuf,
    /// Folder the files to pack are relative to. The manifest's own by default.
    pub files_from: Option<PathBuf>,
    /// The program to add the files to. The one beside `fuzen-pack.exe` by default.
    pub stub: Option<PathBuf>,
    /// Packs the app's Dev version.
    pub dev: bool,
}

pub fn main() -> i32 {
    let result = parse_options(std::env::args().skip(1)).and_then(|options| {
        let size = pack(&options)?;
        println!("{} ({:.1} MB)", options.out.display(), size as f64 / 1e6);
        Ok(())
    });
    match result {
        Ok(()) => 0,
        Err(error) => {
            eprintln!("fuzen-pack: {}", error.full_text());
            1
        }
    }
}

fn parse_options(mut arguments: impl Iterator<Item = String>) -> SetupResult<PackOptions> {
    let (mut manifest, mut version, mut out, mut files_from, mut stub) =
        (None, None, None, None, None);
    let mut dev = false;
    while let Some(name) = arguments.next() {
        if name == "--dev" {
            dev = true;
            continue;
        }
        let target = match name.as_str() {
            "--manifest" => &mut manifest,
            "--version" => &mut version,
            "--out" => &mut out,
            "--files-from" => &mut files_from,
            "--stub" => &mut stub,
            _ => return Err(SetupError::with_detail(USAGE, name)),
        };
        *target = Some(
            arguments
                .next()
                .ok_or_else(|| SetupError::with_detail(USAGE, name))?,
        );
    }
    let missing = || SetupError::new(USAGE);
    Ok(PackOptions {
        manifest: manifest.ok_or_else(missing)?.into(),
        version: version.ok_or_else(missing)?,
        out: out.ok_or_else(missing)?.into(),
        files_from: files_from.map(PathBuf::from),
        stub: stub.map(PathBuf::from),
        dev,
    })
}

fn read(path: &Path) -> SetupResult<Vec<u8>> {
    fs::read(path)
        .map_err(|error| SetupError::with_detail(format!("Can't read {}", path.display()), error))
}

fn collect(from: &Path, to: &str, files: &mut Vec<(String, Vec<u8>)>) -> SetupResult<()> {
    if from.is_dir() {
        let mut entries: Vec<PathBuf> = fs::read_dir(from)
            .map_err(|error| {
                SetupError::with_detail(format!("Can't read {}", from.display()), error)
            })?
            .flatten()
            .map(|entry| entry.path())
            .collect();
        entries.sort();
        for entry in entries {
            let name = entry
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();
            collect(&entry, &format!("{to}\\{name}"), files)?;
        }
        return Ok(());
    }
    let to = to.replace('/', "\\");
    check_relative_path(&to)?;
    if files.iter().any(|(path, _)| path.eq_ignore_ascii_case(&to)) {
        return Err(SetupError::new(format!("{to} is packed twice")));
    }
    files.push((to, read(from)?));
    Ok(())
}

/// Writes the setup program and gives its size.
pub fn pack(options: &PackOptions) -> SetupResult<u64> {
    let mut source: SourceManifest = serde_json::from_slice(&read(&options.manifest)?)
        .map_err(|error| SetupError::with_detail("The manifest isn't valid", error))?;
    if options.dev {
        source = source.into_dev()?;
    }
    let folder = options.manifest.parent().unwrap_or(Path::new("."));
    let files_from = options.files_from.as_deref().unwrap_or(folder);
    let mut files = Vec::new();
    for file in &source.files {
        collect(&files_from.join(&file.from), &file.to, &mut files)?;
    }
    if !files.iter().any(|(path, _)| *path == source.main_exe) {
        return Err(SetupError::new(format!(
            "{} isn't among the packed files",
            source.main_exe
        )));
    }
    let manifest = Manifest {
        schema_version: MANIFEST_SCHEMA_VERSION,
        registry_key: source.registry_key.unwrap_or_else(|| source.name.clone()),
        id: source.id,
        name: source.name,
        version: options.version.clone(),
        publisher: source.publisher,
        main_exe: source.main_exe,
        homepage: source.homepage,
        signature: source.signature,
        data_folders: source.data_folders,
        data_description: source.data_description,
        integrations: source.integrations,
        hooks: source.hooks,
        image: format!(
            "data:image/png;base64,{}",
            STANDARD.encode(read(&folder.join(&source.image))?)
        ),
        files: files
            .iter()
            .map(|(path, contents)| PayloadFile {
                path: path.clone(),
                size: contents.len() as u64,
                sha256: sha256_hex(contents),
            })
            .collect(),
    };
    manifest.check()?;

    let stub = match &options.stub {
        Some(stub) => stub.clone(),
        None => std::env::current_exe()
            .map_err(|error| SetupError::with_detail("Can't find fuzen-setup.exe", error))?
            .with_file_name("fuzen-setup.exe"),
    };
    if Payload::read(&stub)?.is_some() {
        return Err(SetupError::new("The stub already has an app in it"));
    }
    if let Some(parent) = options.out.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let write_error =
        |error: std::io::Error| SetupError::with_detail("Can't write the setup program", error);
    fs::write(&options.out, read(&stub)?).map_err(write_error)?;
    write_resources(&options.out, &manifest, &read(&folder.join(&source.icon))?)?;
    let zip = build_zip(&files).map_err(write_error)?;
    let setup = attach(&read(&options.out)?, &zip, &manifest).map_err(write_error)?;
    fs::write(&options.out, &setup).map_err(write_error)?;
    if Payload::read(&options.out)?.is_none_or(|read| read.manifest != manifest) {
        return Err(SetupError::new("The setup program didn't read back"));
    }
    Ok(setup.len() as u64)
}

const RT_ICON: u16 = 3;
const RT_GROUP_ICON: u16 = 14;
const RT_VERSION: u16 = 16;
const ENGLISH_US: u16 = 0x0409;

/// Splits an `.ico` into its pictures, and the directory Windows keeps beside them.
fn split_icon(ico: &[u8]) -> Option<(Vec<u8>, Vec<&[u8]>)> {
    let count = u16::from_le_bytes(ico.get(4..6)?.try_into().ok()?);
    if ico.get(..4)? != [0, 0, 1, 0] || count == 0 {
        return None;
    }
    let mut group = ico[..6].to_vec();
    let mut images = Vec::new();
    for index in 0..count {
        let start = 6 + usize::from(index) * 16;
        let entry = ico.get(start..start + 16)?;
        let size = u32::from_le_bytes(entry[8..12].try_into().ok()?) as usize;
        let offset = u32::from_le_bytes(entry[12..16].try_into().ok()?) as usize;
        images.push(ico.get(offset..offset.checked_add(size)?)?);
        group.extend_from_slice(&entry[..12]);
        group.extend_from_slice(&(index + 1).to_le_bytes());
    }
    Some((group, images))
}

/// One block of a version resource: length, value length, type, name, value, then `children`.
fn version_block(
    name: &str,
    value: &[u8],
    value_length: u16,
    text: bool,
    children: &[Vec<u8>],
) -> Vec<u8> {
    let pad = |block: &mut Vec<u8>| {
        while !block.len().is_multiple_of(4) {
            block.push(0);
        }
    };
    let mut block = vec![0, 0];
    block.extend_from_slice(&value_length.to_le_bytes());
    block.extend_from_slice(&u16::from(text).to_le_bytes());
    for unit in name.encode_utf16().chain([0]) {
        block.extend_from_slice(&unit.to_le_bytes());
    }
    pad(&mut block);
    block.extend_from_slice(value);
    for child in children {
        pad(&mut block);
        block.extend_from_slice(child);
    }
    let length = block.len() as u16;
    block[..2].copy_from_slice(&length.to_le_bytes());
    block
}

fn version_resource(manifest: &Manifest, file_name: &str) -> Vec<u8> {
    let [major, minor, patch] = parse_version(&manifest.version).unwrap_or_default();
    let high = ((major as u32) << 16) | (minor as u32 & 0xffff);
    let low = (patch as u32) << 16;
    let fixed: Vec<u8> = [
        0xfeef_04bd,
        0x0001_0000,
        high,
        low,
        high,
        low,
        0x3f,
        0,
        0x0004_0004,
        1,
        0,
        0,
        0,
    ]
    .iter()
    .flat_map(|number: &u32| number.to_le_bytes())
    .collect();
    let description = format!("{} Setup", manifest.name);
    let texts: Vec<Vec<u8>> = [
        ("CompanyName", manifest.publisher.as_str()),
        ("FileDescription", &description),
        ("FileVersion", &manifest.version),
        ("OriginalFilename", file_name),
        ("ProductName", &manifest.name),
        ("ProductVersion", &manifest.version),
    ]
    .iter()
    .map(|(name, text)| {
        let units: Vec<u16> = text.encode_utf16().chain([0]).collect();
        let bytes: Vec<u8> = units.iter().flat_map(|unit| unit.to_le_bytes()).collect();
        version_block(name, &bytes, units.len() as u16, true, &[])
    })
    .collect();
    let table = version_block("040904b0", &[], 0, true, &texts);
    let string_info = version_block("StringFileInfo", &[], 0, true, &[table]);
    let translation = version_block("Translation", &[0x09, 0x04, 0xb0, 0x04], 4, false, &[]);
    let variables = version_block("VarFileInfo", &[], 0, true, &[translation]);
    version_block(
        "VS_VERSION_INFO",
        &fixed,
        fixed.len() as u16,
        false,
        &[string_info, variables],
    )
}

/// Gives the program the app's icon, name and version, as Explorer and Windows' permission question show them.
fn write_resources(program: &Path, manifest: &Manifest, ico: &[u8]) -> SetupResult<()> {
    let failed = |error: windows::core::Error| {
        SetupError::with_detail("Can't write the setup program's icon and version", error)
    };
    let (group, images) =
        split_icon(ico).ok_or_else(|| SetupError::new("The icon isn't a valid .ico file"))?;
    let file_name = program
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    let version = version_resource(manifest, &file_name);
    let number = |id: u16| PCWSTR(usize::from(id) as *const u16);
    // SAFETY: every slice and string outlives its call. Small numbers are how Windows takes numeric names and types.
    unsafe {
        let update =
            BeginUpdateResourceW(&HSTRING::from(program.as_os_str()), false).map_err(failed)?;
        let write = |kind: u16, id: u16, data: &[u8]| {
            UpdateResourceW(
                update,
                number(kind),
                number(id),
                ENGLISH_US,
                Some(data.as_ptr().cast()),
                data.len() as u32,
            )
        };
        let result = images
            .iter()
            .zip(1u16..)
            .try_for_each(|(image, id)| write(RT_ICON, id, image))
            .and_then(|()| write(RT_GROUP_ICON, 1, &group))
            .and_then(|()| write(RT_VERSION, 1, &version));
        let finished = EndUpdateResourceW(update, result.is_err());
        result.and(finished).map_err(failed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_icon_splits_into_its_pictures() {
        let mut ico = vec![0, 0, 1, 0, 2, 0];
        for (size, offset) in [(3u32, 38u32), (2, 41)] {
            ico.extend_from_slice(&[16, 16, 0, 0, 1, 0, 32, 0]);
            ico.extend_from_slice(&size.to_le_bytes());
            ico.extend_from_slice(&offset.to_le_bytes());
        }
        ico.extend_from_slice(&[1, 2, 3, 8, 9]);
        let (group, images) = split_icon(&ico).unwrap();
        assert_eq!(images, [&[1u8, 2, 3][..], &[8, 9]]);
        assert_eq!(group.len(), 6 + 2 * 14);
        assert_eq!(group[18..20], [1, 0]);
        assert_eq!(group[32..34], [2, 0]);
        assert!(split_icon(b"not an icon").is_none());
    }

    #[test]
    fn a_dev_version_shares_nothing_with_the_daily_app() {
        let source: SourceManifest = serde_json::from_value(serde_json::json!({
            "schemaVersion": 1,
            "id": "com.fuzen.app",
            "name": "App",
            "publisher": "Fuzen",
            "mainExe": "App.exe",
            "signature": { "fill": "#111111", "fillHover": "#222222", "text": "#333333" },
            "dataFolders": ["%APPDATA%\\com.fuzen.app", "%LOCALAPPDATA%\\App"],
            "dataDescription": "notes",
            "integrations": [{ "id": "menu", "label": "Menu", "args": ["--menu"] }],
            "icon": "icon.ico",
            "image": "icon.png",
            "devIcon": "dev.ico",
            "devImage": "dev.png",
            "files": [{ "from": "App.exe", "to": "App.exe" }, { "from": "LICENSE", "to": "LICENSE" }]
        }))
        .unwrap();
        let dev = source.clone().into_dev().unwrap();
        assert_eq!(
            (dev.id.as_str(), dev.name.as_str()),
            ("com.fuzen.app.dev", "App Dev")
        );
        assert_eq!(dev.main_exe, "App Dev.exe");
        assert_eq!(
            dev.data_folders,
            [r"%APPDATA%\com.fuzen.app.dev", r"%LOCALAPPDATA%\App Dev"]
        );
        assert!(dev.integrations.is_empty());
        assert_eq!(
            (dev.icon.as_str(), dev.image.as_str()),
            ("dev.ico", "dev.png")
        );
        assert_eq!(
            (dev.files[0].from.as_str(), dev.files[0].to.as_str()),
            ("App Dev.exe", "App Dev.exe")
        );
        assert_eq!(dev.files[1].to, "LICENSE");

        let without_icon = SourceManifest {
            dev_icon: None,
            ..source
        };
        assert!(without_icon.into_dev().is_err());
    }

    #[test]
    fn a_missing_option_shows_how_to_use_it() {
        let options = parse_options(["--manifest".to_owned(), "a.json".to_owned()].into_iter());
        assert_eq!(options.unwrap_err().message, USAGE);
    }
}
