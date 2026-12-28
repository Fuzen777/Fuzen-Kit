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
    EnumWindows, GW_OWNER, GetWindow, GetWindowThreadProcessId, IsWindowVisible, PostMessageW,
    WM_CLOSE,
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

unsafe extern "system" fn close_window(window: HWND, pids: LPARAM) -> BOOL {
    // SAFETY: `pids` points to the list `ask_to_close` holds during the enumeration.
    unsafe {
        let pids = &*(pids.0 as *const Vec<u32>);
        let mut pid = 0;
        GetWindowThreadProcessId(window, Some(&mut pid));
        let has_owner = GetWindow(window, GW_OWNER).is_ok_and(|owner| !owner.is_invalid());
        if pids.contains(&pid) && !has_owner && IsWindowVisible(window).as_bool() {
            let _ = PostMessageW(Some(window), WM_CLOSE, WPARAM(0), LPARAM(0));
        }
    }
    true.into()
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
    let pids: Vec<u32> = running(programs)
        .into_iter()
        .map(|process| process.pid)
        .collect();
    // SAFETY: `pids` outlives the enumeration, which ends before this returns.
    unsafe {
        let _ = EnumWindows(Some(close_window), LPARAM(&raw const pids as isize));
    }
}
