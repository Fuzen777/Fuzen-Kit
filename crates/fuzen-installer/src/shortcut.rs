//! Start Menu and desktop shortcuts.

use std::io;
use std::path::{Path, PathBuf};

use windows::Win32::Foundation::{PROPERTYKEY, S_FALSE, S_OK};
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoCreateInstance,
    CoInitializeEx, CoUninitialize, IPersistFile, STGM_READ,
};
use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
use windows::core::{GUID, HSTRING, Interface};

/// `System.AppUserModel.ID`. Windows shows an app's notifications only when its Start Menu shortcut carries it.
const APP_USER_MODEL_ID: PROPERTYKEY = PROPERTYKEY {
    fmtid: GUID::from_u128(0x9f4c2855_9f79_4b39_a8d0_e1d42de1d5f3),
    pid: 5,
};

/// COM on this thread, for as long as the value lives.
pub struct Com {
    started: bool,
}

impl Com {
    pub fn start() -> Self {
        // SAFETY: a successful start is balanced by `Drop` on the same thread. A thread that already uses COM another
        // way answers with an error, and COM still works there.
        let result =
            unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
        Self {
            started: result == S_OK || result == S_FALSE,
        }
    }
}

impl Drop for Com {
    fn drop(&mut self) {
        if self.started {
            // SAFETY: balances the successful start in `Com::start`.
            unsafe { CoUninitialize() };
        }
    }
}

/// Creates or replaces a shortcut to `target`.
pub fn write(shortcut: &Path, target: &Path, app_id: &str) -> io::Result<()> {
    let _com = Com::start();
    if let Some(folder) = shortcut.parent() {
        std::fs::create_dir_all(folder)?;
    }
    // SAFETY: COM is running and every string outlives its call.
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        link.SetPath(&HSTRING::from(target.as_os_str()))?;
        if let Some(folder) = target.parent() {
            link.SetWorkingDirectory(&HSTRING::from(folder.as_os_str()))?;
        }
        link.SetIconLocation(&HSTRING::from(target.as_os_str()), 0)?;
        let store: IPropertyStore = link.cast()?;
        store.SetValue(&APP_USER_MODEL_ID, &PROPVARIANT::from(app_id))?;
        store.Commit()?;
        let file: IPersistFile = link.cast()?;
        file.Save(&HSTRING::from(shortcut.as_os_str()), true)?;
    }
    Ok(())
}

/// The program a shortcut opens.
pub fn read_target(shortcut: &Path) -> Option<PathBuf> {
    if !shortcut.is_file() {
        return None;
    }
    let _com = Com::start();
    let mut buffer = [0u16; 4096];
    // SAFETY: COM is running and the buffer outlives the call.
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
        let file: IPersistFile = link.cast().ok()?;
        file.Load(&HSTRING::from(shortcut.as_os_str()), STGM_READ)
            .ok()?;
        link.GetPath(&mut buffer, std::ptr::null_mut(), 0).ok()?;
    }
    let length = buffer.iter().position(|unit| *unit == 0)?;
    (length > 0).then(|| PathBuf::from(String::from_utf16_lossy(&buffer[..length])))
}
