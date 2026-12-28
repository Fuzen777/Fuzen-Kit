//! Makes sure Microsoft's WebView2 is there: the setup window and the apps themselves are drawn with it.

use std::path::Path;
use std::process::Command;

use windows::Win32::System::Com::Urlmon::URLDownloadToFileW;
use windows::Win32::UI::WindowsAndMessaging::{IDYES, MB_ICONINFORMATION, MB_YESNO, MessageBoxW};
use windows::core::HSTRING;

use crate::run::Session;
use crate::{SetupError, SetupResult};

/// Microsoft's own small installer, which fetches the current version.
const BOOTSTRAPPER: &str = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";

pub fn is_installed() -> bool {
    wry::webview_version().is_ok_and(|version| !version.is_empty())
}

/// Offers to install WebView2 when it is missing. Windows 11 always has it.
pub fn ensure(session: &Session) -> SetupResult<()> {
    if is_installed() {
        return Ok(());
    }
    let name = &session.manifest().name;
    let question = format!(
        "{name} needs Microsoft WebView2, which isn't on this PC.\n\nDownload it from Microsoft and install it now?"
    );
    // SAFETY: both strings outlive the call.
    let answer = unsafe {
        MessageBoxW(
            None,
            &HSTRING::from(question),
            &HSTRING::from(format!("{name} Setup")),
            MB_YESNO | MB_ICONINFORMATION,
        )
    };
    if answer != IDYES {
        return Err(SetupError::new(format!(
            "{name} wasn't changed. It needs Microsoft WebView2 to run."
        )));
    }
    install(&session.work_folder)
}

fn install(folder: &Path) -> SetupResult<()> {
    let failed = |detail: &dyn ToString| {
        SetupError::with_detail(
            "Couldn't install Microsoft WebView2. Check your connection, then try again.",
            detail.to_string(),
        )
    };
    let program = folder.join("MicrosoftEdgeWebview2Setup.exe");
    let _com = crate::shortcut::Com::start();
    // SAFETY: both strings outlive the call, which returns once the file is complete.
    unsafe {
        URLDownloadToFileW(
            None,
            &HSTRING::from(BOOTSTRAPPER),
            &HSTRING::from(program.as_os_str()),
            0,
            None,
        )
    }
    .map_err(|error| failed(&error))?;
    if !is_signed(&program) {
        return Err(failed(&"the downloaded file has no valid signature"));
    }
    let status = Command::new(&program)
        .arg("/install")
        .status()
        .map_err(|error| failed(&error))?;
    if is_installed() {
        Ok(())
    } else {
        Err(failed(&status))
    }
}

/// Windows trusts the file's signature. The address already is Microsoft's, over HTTPS.
fn is_signed(program: &Path) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Security::WinTrust::{
        WINTRUST_ACTION_GENERIC_VERIFY_V2, WINTRUST_DATA, WINTRUST_DATA_0, WINTRUST_FILE_INFO,
        WTD_CHOICE_FILE, WTD_REVOKE_NONE, WTD_UI_NONE, WinVerifyTrust,
    };
    let path = HSTRING::from(program.as_os_str());
    let mut file = WINTRUST_FILE_INFO {
        cbStruct: size_of::<WINTRUST_FILE_INFO>() as u32,
        pcwszFilePath: windows::core::PCWSTR(path.as_ptr()),
        ..Default::default()
    };
    let mut trust = WINTRUST_DATA {
        cbStruct: size_of::<WINTRUST_DATA>() as u32,
        dwUIChoice: WTD_UI_NONE,
        fdwRevocationChecks: WTD_REVOKE_NONE,
        dwUnionChoice: WTD_CHOICE_FILE,
        Anonymous: WINTRUST_DATA_0 { pFile: &mut file },
        ..Default::default()
    };
    let mut action = WINTRUST_ACTION_GENERIC_VERIFY_V2;
    // SAFETY: every structure outlives the call and has its size set.
    unsafe { WinVerifyTrust(HWND::default(), &mut action, (&raw mut trust).cast()) == 0 }
}
