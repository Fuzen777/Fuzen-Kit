//! Makes one change as administrator, in a hidden copy of the program that Windows asks the user about. The window that
//! asked stays unelevated, and keeps doing everything that belongs to the user: the app's own steps, its data, opening it.

use std::fs::{File, OpenOptions};
use std::hash::{BuildHasher, Hasher, RandomState};
use std::io::{BufRead, BufReader, Read, Write};
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::path::Path;

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};
use windows::Win32::Foundation::{ERROR_CANCELLED, ERROR_PIPE_CONNECTED, HANDLE};
use windows::Win32::Storage::FileSystem::{
    FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_INBOUND, SECURITY_IDENTIFICATION,
};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS,
    PIPE_TYPE_BYTE, PIPE_WAIT,
};
use windows::Win32::System::Threading::{INFINITE, WaitForSingleObject};
use windows::Win32::UI::Shell::{
    IsUserAnAdmin, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW,
};
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{HSTRING, PCWSTR, w};

use crate::cli::APPLY_PREFIX;
use crate::engine::{Change, Outcome, Progress};
use crate::payload::Payload;
use crate::places::Places;
use crate::{SetupError, SetupResult};

/// Longest message read from the administrator side.
const MESSAGE_LIMIT: u64 = 64 * 1024;

#[derive(Debug, Serialize, Deserialize)]
struct Order {
    pipe: String,
    change: Change,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
enum Message {
    Progress {
        done: u64,
        file: String,
    },
    Done {
        notes: Vec<String>,
    },
    Failed {
        message: String,
        detail: Option<String>,
    },
}

pub fn is_admin() -> bool {
    // SAFETY: takes nothing and only reads this process's token.
    unsafe { IsUserAnAdmin().as_bool() }
}

fn failed(error: impl ToString) -> SetupError {
    SetupError::with_detail("Setup couldn't run as administrator.", error)
}

fn new_pipe() -> SetupResult<(String, File)> {
    let random = RandomState::new().build_hasher().finish();
    let name = format!(r"\\.\pipe\fuzen-setup-{}-{random:016x}", std::process::id());
    // SAFETY: the name outlives the call. The returned handle is owned by the file made from it.
    let handle = unsafe {
        CreateNamedPipeW(
            &HSTRING::from(&name),
            PIPE_ACCESS_INBOUND | FILE_FLAG_FIRST_PIPE_INSTANCE,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
            1,
            0,
            64 * 1024,
            0,
            None,
        )
    };
    if handle.is_invalid() {
        return Err(failed(std::io::Error::last_os_error()));
    }
    // SAFETY: the handle was just created and nothing else owns it.
    Ok((name, unsafe { File::from_raw_handle(handle.0) }))
}

/// Starts `program` as administrator. `Ok(None)` when the user declines.
fn start_as_admin(program: &Path, argument: &str) -> SetupResult<Option<OwnedHandle>> {
    let file = HSTRING::from(program.as_os_str());
    let parameters = HSTRING::from(argument);
    let mut info = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
        lpVerb: w!("runas"),
        lpFile: PCWSTR(file.as_ptr()),
        lpParameters: PCWSTR(parameters.as_ptr()),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };
    let _com = crate::shortcut::Com::start();
    // SAFETY: every string outlives the call, and the process handle is owned from here on.
    unsafe {
        if let Err(error) = ShellExecuteExW(&mut info) {
            if error.code() == ERROR_CANCELLED.to_hresult() {
                return Ok(None);
            }
            return Err(failed(error));
        }
        if info.hProcess.is_invalid() {
            return Err(failed("no process"));
        }
        Ok(Some(OwnedHandle::from_raw_handle(info.hProcess.0)))
    }
}

/// Makes `change` as administrator, through a copy of `program`. Declining Windows' question cancels.
pub fn run(program: &Path, change: &Change, progress: Progress) -> SetupResult<Outcome> {
    run_through(
        |argument| start_as_admin(program, argument),
        change,
        progress,
    )
}

fn run_through(
    start: impl FnOnce(&str) -> SetupResult<Option<OwnedHandle>>,
    change: &Change,
    progress: Progress,
) -> SetupResult<Outcome> {
    let (name, pipe) = new_pipe()?;
    let order = serde_json::to_vec(&Order {
        pipe: name.clone(),
        change: change.clone(),
    })
    .map_err(failed)?;
    let argument = format!("{APPLY_PREFIX}{}", URL_SAFE_NO_PAD.encode(order));
    let Some(process) = start(&argument)? else {
        return Ok(Outcome::Cancelled);
    };
    // If the program ends without ever connecting, this connects in its place, so the wait below always ends.
    std::thread::spawn(move || {
        // SAFETY: the process handle is owned by this thread for the whole wait.
        unsafe { WaitForSingleObject(HANDLE(process.as_raw_handle()), INFINITE) };
        let _ = OpenOptions::new().write(true).open(name);
    });
    // SAFETY: the pipe handle is owned by `pipe`, which outlives the call.
    if let Err(error) = unsafe { ConnectNamedPipe(HANDLE(pipe.as_raw_handle()), None) }
        && error.code() != ERROR_PIPE_CONNECTED.to_hresult()
    {
        return Err(failed(error));
    }
    let mut reader = BufReader::new(pipe);
    loop {
        let mut line = String::new();
        let length = reader
            .by_ref()
            .take(MESSAGE_LIMIT)
            .read_line(&mut line)
            .unwrap_or(0);
        if length == 0 {
            return Err(failed("it stopped before finishing"));
        }
        match serde_json::from_str(&line).map_err(failed)? {
            Message::Progress { done, file } => {
                progress(done, &file);
            }
            Message::Done { notes } => return Ok(Outcome::Done(notes)),
            Message::Failed { message, detail } => return Err(SetupError { message, detail }),
        }
    }
}

/// The administrator side: makes the change it was started for and reports to the window that asked.
pub fn apply(payload: &Payload, program: &Path, places: &Places, order: &str) -> SetupResult<()> {
    let order: Order = URL_SAFE_NO_PAD
        .decode(order)
        .map_err(failed)
        .and_then(|bytes| serde_json::from_slice(&bytes).map_err(failed))?;
    if !order.pipe.starts_with(r"\\.\pipe\fuzen-setup-") {
        return Err(failed("wrong pipe"));
    }
    // Whoever owns the other end may identify this process, never act as it.
    let mut pipe = OpenOptions::new()
        .write(true)
        .security_qos_flags(SECURITY_IDENTIFICATION.0)
        .open(&order.pipe)
        .map_err(failed)?;
    let mut send = move |message: &Message| {
        let mut line = serde_json::to_vec(message).unwrap_or_default();
        line.push(b'\n');
        let _ = pipe.write_all(&line);
    };
    let mut last_percent = u64::MAX;
    let total = payload.manifest.total_size().max(1);
    let result = crate::run::apply_here(
        payload,
        program,
        places,
        &order.change,
        &mut |done, file| {
            let percent = done * 100 / total;
            if percent != last_percent {
                last_percent = percent;
                send(&Message::Progress {
                    done,
                    file: file.to_owned(),
                });
            }
            true
        },
    );
    send(&match &result {
        Ok(Outcome::Done(notes)) => Message::Done {
            notes: notes.clone(),
        },
        Ok(Outcome::Cancelled) => Message::Failed {
            message: "Setup was cancelled.".to_owned(),
            detail: None,
        },
        Err(error) => Message::Failed {
            message: error.message.clone(),
            detail: error.detail.clone(),
        },
    });
    result.map(drop)
}

#[cfg(test)]
mod tests {
    use std::process::Command;

    use super::*;
    use crate::engine::tests::Sandbox;

    fn a_process(command: &str) -> OwnedHandle {
        Command::new("cmd.exe")
            .args(["/d", "/c", command])
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap()
            .into()
    }

    #[test]
    fn the_other_process_makes_the_change_and_reports() {
        let sandbox = Sandbox::new();
        let request = sandbox.request();
        let (payload, program) = sandbox.setup("1.0.0", &[("SetupTest.exe", b"one")]);
        let places = sandbox.places.clone();
        let mut last = 0;
        let outcome = run_through(
            |argument| {
                let order = argument.strip_prefix(APPLY_PREFIX).unwrap().to_owned();
                std::thread::spawn(move || apply(&payload, &program, &places, &order));
                Ok(Some(a_process("ping -n 4 127.0.0.1")))
            },
            &Change::Install(request.clone()),
            &mut |done, _| {
                last = done;
                true
            },
        );
        assert_eq!(outcome, Ok(Outcome::Done(Vec::new())));
        assert_eq!(last, 3);
        assert!(request.folder.join("SetupTest.exe").is_file());
    }

    #[test]
    fn a_declined_question_or_a_crash_ends_the_wait() {
        let sandbox = Sandbox::new();
        let change = Change::Install(sandbox.request());
        assert_eq!(
            run_through(|_| Ok(None), &change, &mut |_, _| true),
            Ok(Outcome::Cancelled)
        );
        let crashed = run_through(|_| Ok(Some(a_process("exit 1"))), &change, &mut |_, _| true);
        assert_eq!(
            crashed.unwrap_err().detail.as_deref(),
            Some("it stopped before finishing")
        );
    }
}
