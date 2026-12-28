//! The few registry reads and writes an installer needs.

use std::io;

use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS, WIN32_ERROR};
use windows::Win32::System::Registry::{
    HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, REG_DWORD, REG_SZ, RRF_RT_REG_SZ, RegDeleteTreeW,
    RegGetValueW, RegSetKeyValueW,
};
use windows::core::HSTRING;

use crate::places::Scope;

fn root(scope: Scope) -> HKEY {
    match scope {
        Scope::User => HKEY_CURRENT_USER,
        Scope::Machine => HKEY_LOCAL_MACHINE,
    }
}

fn checked(status: WIN32_ERROR) -> io::Result<()> {
    if status == ERROR_SUCCESS {
        Ok(())
    } else {
        Err(io::Error::from_raw_os_error(status.0 as i32))
    }
}

pub fn read_text(scope: Scope, key: &str, name: &str) -> Option<String> {
    let (key, name) = (HSTRING::from(key), HSTRING::from(name));
    let mut byte_length = 0u32;
    // SAFETY: the first call only asks for the length, the second fills a buffer of that length.
    unsafe {
        let status = RegGetValueW(
            root(scope),
            &key,
            &name,
            RRF_RT_REG_SZ,
            None,
            None,
            Some(&mut byte_length),
        );
        if status != ERROR_SUCCESS {
            return None;
        }
        let mut buffer = vec![0u16; (byte_length as usize).div_ceil(2)];
        let status = RegGetValueW(
            root(scope),
            &key,
            &name,
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut byte_length),
        );
        if status != ERROR_SUCCESS {
            return None;
        }
        let length = buffer
            .iter()
            .position(|unit| *unit == 0)
            .unwrap_or(buffer.len());
        Some(String::from_utf16_lossy(&buffer[..length]))
    }
}

pub fn write_text(scope: Scope, key: &str, name: &str, value: &str) -> io::Result<()> {
    let units: Vec<u16> = value.encode_utf16().chain([0]).collect();
    // SAFETY: the data pointer and byte length describe `units`, which outlives the call.
    checked(unsafe {
        RegSetKeyValueW(
            root(scope),
            &HSTRING::from(key),
            &HSTRING::from(name),
            REG_SZ.0,
            Some(units.as_ptr().cast()),
            (units.len() * 2) as u32,
        )
    })
}

pub fn write_number(scope: Scope, key: &str, name: &str, value: u32) -> io::Result<()> {
    // SAFETY: the data pointer and byte length describe `value`, which outlives the call.
    checked(unsafe {
        RegSetKeyValueW(
            root(scope),
            &HSTRING::from(key),
            &HSTRING::from(name),
            REG_DWORD.0,
            Some((&raw const value).cast()),
            4,
        )
    })
}

/// Deletes a key and everything in it. A missing key counts as deleted.
pub fn delete_key(scope: Scope, key: &str) -> io::Result<()> {
    // Deleting the tree of an empty name would clear the whole root.
    if key.trim_matches('\\').is_empty() {
        return Err(io::Error::from(io::ErrorKind::InvalidInput));
    }
    // SAFETY: the key name outlives the call.
    match unsafe { RegDeleteTreeW(root(scope), &HSTRING::from(key)) } {
        ERROR_FILE_NOT_FOUND => Ok(()),
        status => checked(status),
    }
}
