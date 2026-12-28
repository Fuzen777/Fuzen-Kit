//! Finding, closing and waiting for running copies of an app.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread::sleep;
use std::time::{Duration, Instant};

use fuzen_launch::normalize_comparable_path;
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, WAIT_OBJECT_0, WPARAM};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
    QueryFullProcessImageNameW, WaitForSingleObject,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GW_OWNER, GWL_EXSTYLE, GetWindow, GetWindowLongPtrW, GetWindowThreadProcessId,
    IsWindowVisible, PostMessageW, WINDOW_EX_STYLE, WM_CLOSE, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
};
use windows::core::{BOOL, PWSTR};

const POLL: Duration = Duration::from_millis(150);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Running {
    pub pid: u32,
    pub program: PathBuf,
}

/// The program a process runs, when Windows lets us see it.
pub fn program_of(pid: u32) -> Option<PathBuf> {
    // SAFETY: the handle is closed before returning, and the buffer outlives the call.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buffer = vec![0u16; 32_768];
        let mut length = buffer.len() as u32;
        let result = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut length,
        );
        let _ = CloseHandle(handle);
        result.ok()?;
        Some(PathBuf::from(String::from_utf16_lossy(
            &buffer[..length as usize],
        )))
    }
}

fn all_pids() -> Vec<u32> {
    let mut pids = Vec::new();
    // SAFETY: the snapshot is closed before returning, and the entry has its size set as Windows asks.
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return pids;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        while more {
            pids.push(entry.th32ProcessID);
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    pids
}

/// Every running copy of `programs`, leaving out this process.
pub fn running(programs: &[PathBuf]) -> Vec<Running> {
    let wanted: Vec<String> = programs
        .iter()
        .map(|program| normalize_comparable_path(program))
        .collect();
    all_pids()
        .into_iter()
        .filter(|pid| *pid != std::process::id())
        .filter_map(|pid| program_of(pid).map(|program| Running { pid, program }))
        .filter(|process| wanted.contains(&normalize_comparable_path(&process.program)))
        .collect()
}

/// Waits for a process to end. `true` if it did, or was already gone.
pub fn wait_for_exit(pid: u32, timeout: Duration) -> bool {
    // SAFETY: the handle is closed before returning.
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) else {
            return true;
        };
        let result = WaitForSingleObject(handle, timeout.as_millis() as u32);
        let _ = CloseHandle(handle);
        result == WAIT_OBJECT_0
    }
}

pub fn wait_until_closed(programs: &[PathBuf], timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    loop {
        if running(programs).is_empty() {
            return true;
        }
        if Instant::now() >= deadline {
            return false;
        }
        sleep(POLL);
    }
}

/// Whether a visible window is one the user could close from the taskbar.
///
/// Tauri apps also have a helper window that counts as visible but is never seen. Closing it stops the app from receiving
/// events, so it never finishes quitting. Like the taskbar, this leaves such tool windows out.
fn is_app_window(has_owner: bool, style: WINDOW_EX_STYLE) -> bool {
    !has_owner && (!style.contains(WS_EX_TOOLWINDOW) || style.contains(WS_EX_APPWINDOW))
}

struct WindowSearch {
    pids: Vec<u32>,
    found: Vec<HWND>,
}

unsafe extern "system" fn find_window(window: HWND, search: LPARAM) -> BOOL {
    // SAFETY: `search` points to what `app_windows` holds during the enumeration, and nothing else uses it meanwhile.
    unsafe {
        let search = &mut *(search.0 as *mut WindowSearch);
        let mut pid = 0;
        GetWindowThreadProcessId(window, Some(&mut pid));
        if search.pids.contains(&pid) && IsWindowVisible(window).as_bool() {
            let has_owner = GetWindow(window, GW_OWNER).is_ok_and(|owner| !owner.is_invalid());
            let style = WINDOW_EX_STYLE(GetWindowLongPtrW(window, GWL_EXSTYLE) as u32);
            if is_app_window(has_owner, style) {
                search.found.push(window);
            }
        }
    }
    true.into()
}

/// The windows of running copies of `programs` that the user could close.
fn app_windows(programs: &[PathBuf]) -> Vec<HWND> {
    let mut search = WindowSearch {
        pids: running(programs)
            .into_iter()
            .map(|process| process.pid)
            .collect(),
        found: Vec::new(),
    };
    // SAFETY: `search` outlives the enumeration, which ends before this returns.
    unsafe {
        let _ = EnumWindows(Some(find_window), LPARAM(&raw mut search as isize));
    }
    search.found
}

/// Whether running copies of `programs` show a window the user could close.
pub fn has_window(programs: &[PathBuf]) -> bool {
    !app_windows(programs).is_empty()
}

/// Asks running copies to close, the way the user would: never by force, so nothing unsaved is lost. An app that hides to
/// the tray instead gets its own `close_commands`.
pub fn ask_to_close(main_program: &Path, programs: &[PathBuf], close_commands: &[Vec<String>]) {
    if !close_commands.is_empty() && !running(&[main_program.to_path_buf()]).is_empty() {
        for arguments in close_commands {
            let _ = Command::new(main_program).args(arguments).spawn();
        }
        return;
    }
    for window in app_windows(programs) {
        // SAFETY: posts a message without pointers. A window closed meanwhile only makes it fail.
        unsafe {
            let _ = PostMessageW(Some(window), WM_CLOSE, WPARAM(0), LPARAM(0));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_windows_the_user_could_close_are_closed() {
        // The styles of a Tauri app's own window, then of its hidden helper window.
        assert!(is_app_window(false, WINDOW_EX_STYLE(0x0004_0110)));
        assert!(!is_app_window(false, WINDOW_EX_STYLE(0x0808_00a0)));
        assert!(!is_app_window(true, WINDOW_EX_STYLE(0)));
        assert!(is_app_window(false, WS_EX_TOOLWINDOW | WS_EX_APPWINDOW));
    }
}
