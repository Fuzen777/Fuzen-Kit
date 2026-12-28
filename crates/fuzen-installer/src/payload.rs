//! The app's files inside the setup program: `[program][zip][manifest][footer]`. The footer holds both lengths, a
//! SHA-256 of the zip and manifest, and a marker. `uninstall.exe` has the same shape with an empty zip.

use std::fs::{self, File};
use std::io::{self, Cursor, Read, Seek, SeekFrom, Write};
use std::path::Path;

use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::manifest::{Manifest, check_relative_path};
use crate::{SetupError, SetupResult};

const MARKER: &[u8; 16] = b"FUZEN-SETUP-0001";
const FOOTER_LENGTH: usize = 8 + 8 + 32 + MARKER.len();

/// Folders the installer works in, beside the app's files.
pub const STAGING_PREFIX: &str = ".fuzen-setup-";

const DAMAGED: &str = "This setup file is damaged. Download it again.";

/// What a setup program carries.
#[derive(Debug, Clone)]
pub struct Payload {
    pub manifest: Manifest,
    zip: Vec<u8>,
    /// Length of the program itself, before the zip.
    program_length: u64,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
}

/// Zips `files` as `(path in the app's folder, contents)`.
pub fn build_zip(files: &[(String, Vec<u8>)]) -> io::Result<Vec<u8>> {
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .compression_level(Some(9))
        .large_file(false);
    for (path, contents) in files {
        writer
            .start_file(path.replace('\\', "/"), options)
            .map_err(io::Error::other)?;
        writer.write_all(contents)?;
    }
    Ok(writer.finish().map_err(io::Error::other)?.into_inner())
}

/// Puts a zip and manifest after `program`, which must not hold any yet.
pub fn attach(program: &[u8], zip: &[u8], manifest: &Manifest) -> io::Result<Vec<u8>> {
    let manifest_json = serde_json::to_vec(manifest)?;
    let mut hasher = Sha256::new();
    hasher.update(zip);
    hasher.update(&manifest_json);
    let mut output =
        Vec::with_capacity(program.len() + zip.len() + manifest_json.len() + FOOTER_LENGTH);
    output.extend_from_slice(program);
    output.extend_from_slice(zip);
    output.extend_from_slice(&manifest_json);
    output.extend_from_slice(&(zip.len() as u64).to_le_bytes());
    output.extend_from_slice(&(manifest_json.len() as u64).to_le_bytes());
    output.extend_from_slice(&hasher.finalize());
    output.extend_from_slice(MARKER);
    Ok(output)
}

impl Payload {
    /// Reads and checks what `program` carries. `Ok(None)` means it carries nothing.
    pub fn read(program: &Path) -> SetupResult<Option<Self>> {
        let damaged = |detail: &dyn ToString| SetupError::with_detail(DAMAGED, detail.to_string());
        let mut file = File::open(program).map_err(|error| damaged(&error))?;
        let length = file.metadata().map_err(|error| damaged(&error))?.len();
        if length < FOOTER_LENGTH as u64 {
            return Ok(None);
        }
        let mut footer = [0u8; FOOTER_LENGTH];
        file.seek(SeekFrom::End(-(FOOTER_LENGTH as i64)))
            .and_then(|_| file.read_exact(&mut footer))
            .map_err(|error| damaged(&error))?;
        if &footer[48..] != MARKER {
            return Ok(None);
        }
        let number = |range: std::ops::Range<usize>| {
            u64::from_le_bytes(footer[range].try_into().expect("eight bytes"))
        };
        let (zip_length, manifest_length) = (number(0..8), number(8..16));
        let program_length = zip_length
            .checked_add(manifest_length)
            .and_then(|sum| sum.checked_add(FOOTER_LENGTH as u64))
            .and_then(|sum| length.checked_sub(sum))
            .ok_or_else(|| damaged(&"wrong lengths"))?;
        let mut zip = vec![0u8; zip_length as usize];
        let mut manifest_json = vec![0u8; manifest_length as usize];
        file.seek(SeekFrom::Start(program_length))
            .and_then(|_| file.read_exact(&mut zip))
            .and_then(|()| file.read_exact(&mut manifest_json))
            .map_err(|error| damaged(&error))?;
        let mut hasher = Sha256::new();
        hasher.update(&zip);
        hasher.update(&manifest_json);
        if hasher.finalize().as_slice() != &footer[16..48] {
            return Err(damaged(&"checksum mismatch"));
        }
        let manifest: Manifest =
            serde_json::from_slice(&manifest_json).map_err(|error| damaged(&error))?;
        manifest.check()?;
        Ok(Some(Self {
            manifest,
            zip,
            program_length,
        }))
    }

    /// True for a setup program, false for an `uninstall.exe`.
    pub fn has_files(&self) -> bool {
        !self.zip.is_empty()
    }

    /// Writes `program` without the app's files, to be its `uninstall.exe`.
    pub fn write_uninstaller(&self, program: &Path, target: &Path) -> io::Result<()> {
        let mut own = Vec::new();
        File::open(program)?
            .take(self.program_length)
            .read_to_end(&mut own)?;
        let mut file = File::create(target)?;
        file.write_all(&attach(&own, &[], &self.manifest)?)?;
        file.sync_all()
    }

    /// Extracts every file into `folder`, checking each against the manifest. `progress` gets the bytes done so far and
    /// the file being written, and stops the extraction by returning `false`.
    pub fn extract(
        &self,
        folder: &Path,
        progress: &mut dyn FnMut(u64, &str) -> bool,
    ) -> SetupResult<bool> {
        let failed = |path: &str, error: &dyn ToString| {
            SetupError::with_detail(format!("Couldn't write {path}."), error.to_string())
        };
        let mut archive = ZipArchive::new(Cursor::new(self.zip.as_slice()))
            .map_err(|error| SetupError::with_detail(DAMAGED, error))?;
        let mut done = 0u64;
        for file in &self.manifest.files {
            check_relative_path(&file.path)?;
            let mut entry = archive
                .by_name(&file.path.replace('\\', "/"))
                .map_err(|error| SetupError::with_detail(DAMAGED, error))?;
            let target = folder.join(&file.path);
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|error| failed(&file.path, &error))?;
            }
            let mut output = File::create(&target).map_err(|error| failed(&file.path, &error))?;
            let mut hasher = Sha256::new();
            let mut buffer = vec![0u8; 256 * 1024];
            loop {
                if !progress(done, &file.path) {
                    return Ok(false);
                }
                let count = entry
                    .read(&mut buffer)
                    .map_err(|error| SetupError::with_detail(DAMAGED, error))?;
                if count == 0 {
                    break;
                }
                hasher.update(&buffer[..count]);
                output
                    .write_all(&buffer[..count])
                    .map_err(|error| failed(&file.path, &error))?;
                done += count as u64;
            }
            output
                .sync_all()
                .map_err(|error| failed(&file.path, &error))?;
            if hex(&hasher.finalize()) != file.sha256 {
                return Err(SetupError::with_detail(DAMAGED, &file.path));
            }
        }
        Ok(progress(done, ""))
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::manifest::PayloadFile;
    use crate::manifest::tests::sample_manifest;

    const PROGRAM: &[u8] = b"MZ pretend program";

    /// A setup program holding `files`, written to `target`.
    pub(crate) fn write_setup(target: &Path, version: &str, files: &[(&str, &[u8])]) -> Payload {
        let mut manifest = sample_manifest();
        manifest.version = version.to_owned();
        manifest.files = files
            .iter()
            .map(|(path, contents)| PayloadFile {
                path: (*path).to_owned(),
                size: contents.len() as u64,
                sha256: sha256_hex(contents),
            })
            .collect();
        let owned: Vec<(String, Vec<u8>)> = files
            .iter()
            .map(|(path, contents)| ((*path).to_owned(), contents.to_vec()))
            .collect();
        let zip = build_zip(&owned).unwrap();
        fs::write(target, attach(PROGRAM, &zip, &manifest).unwrap()).unwrap();
        Payload::read(target).unwrap().unwrap()
    }

    #[test]
    fn files_come_out_as_they_went_in() {
        let dir = tempfile::tempdir().unwrap();
        let payload = write_setup(
            &dir.path().join("setup.exe"),
            "1.0.0",
            &[("SetupTest.exe", b"app"), (r"cli\tool.exe", b"tool")],
        );
        assert!(payload.has_files());
        let out = dir.path().join("out");
        assert_eq!(payload.extract(&out, &mut |_, _| true), Ok(true));
        assert_eq!(fs::read(out.join("SetupTest.exe")).unwrap(), b"app");
        assert_eq!(fs::read(out.join("cli").join("tool.exe")).unwrap(), b"tool");
        assert_eq!(payload.extract(&out, &mut |_, _| false), Ok(false));
    }

    #[test]
    fn the_uninstaller_keeps_the_manifest_without_the_files() {
        let dir = tempfile::tempdir().unwrap();
        let setup = dir.path().join("setup.exe");
        let payload = write_setup(&setup, "1.0.0", &[("SetupTest.exe", &[7u8; 90_000])]);
        let uninstaller = dir.path().join("uninstall.exe");
        payload.write_uninstaller(&setup, &uninstaller).unwrap();
        let read = Payload::read(&uninstaller).unwrap().unwrap();
        assert!(!read.has_files());
        assert_eq!(read.manifest, payload.manifest);
        assert!(fs::read(&uninstaller).unwrap().starts_with(PROGRAM));
    }

    #[test]
    fn a_damaged_or_plain_program_is_told_apart() {
        let dir = tempfile::tempdir().unwrap();
        let setup = dir.path().join("setup.exe");
        write_setup(&setup, "1.0.0", &[("SetupTest.exe", b"app")]);
        let mut bytes = fs::read(&setup).unwrap();
        bytes[PROGRAM.len() + 4] ^= 0xff;
        fs::write(&setup, &bytes).unwrap();
        assert_eq!(Payload::read(&setup).unwrap_err().message, DAMAGED);

        fs::write(&setup, PROGRAM.repeat(10)).unwrap();
        assert!(Payload::read(&setup).unwrap().is_none());
    }
}
