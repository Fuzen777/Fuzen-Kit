//! Command-line arguments. The slash flags are the ones Tauri's NSIS installer takes, since updaters already shipped in
//! apps start this installer the way they started that one.

use std::path::PathBuf;

pub const WAIT_PID_PREFIX: &str = "--fuzen-wait-pid=";
/// The folder of the copy asking for the update, for when there is one for this user and one for everybody.
pub const UPDATE_FOLDER_PREFIX: &str = "--fuzen-folder=";
/// Runs one approved change as administrator, for the window that asked.
pub const APPLY_PREFIX: &str = "--fuzen-apply=";
/// Set on the copy of `uninstall.exe` running from the temporary folder, to say which app it removes.
pub const UNINSTALL_FROM_PREFIX: &str = "--fuzen-uninstall-from=";

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Arguments {
    /// `/S`: no window at all.
    pub silent: bool,
    /// `/P`: a progress window that asks nothing.
    pub passive: bool,
    /// `/UPDATE`: started by the app's updater.
    pub update: bool,
    /// `/R`: open the app when done.
    pub relaunch: bool,
    /// `/ALLUSERS`: install for all users.
    pub all_users: bool,
    /// `/PORTABLE`: extract a portable copy.
    pub portable: bool,
    /// `/D=<folder>`, always last and unquoted, as in NSIS.
    pub folder: Option<PathBuf>,
    /// Everything after `/ARGS`, passed to the app.
    pub app_arguments: Vec<String>,
    pub wait_pid: Option<u32>,
    pub update_folder: Option<PathBuf>,
    pub apply: Option<String>,
    pub uninstall_from: Option<PathBuf>,
}

impl Arguments {
    pub fn parse(arguments: impl IntoIterator<Item = String>) -> Self {
        let mut parsed = Self::default();
        let mut arguments = arguments.into_iter();
        while let Some(argument) = arguments.next() {
            if let Some(pid) = argument.strip_prefix(WAIT_PID_PREFIX) {
                parsed.wait_pid = pid.trim().parse().ok().filter(|pid| *pid > 0);
            } else if let Some(request) = argument.strip_prefix(APPLY_PREFIX) {
                parsed.apply = Some(request.to_owned());
            } else if let Some(folder) = argument.strip_prefix(UPDATE_FOLDER_PREFIX) {
                parsed.update_folder = Some(PathBuf::from(folder));
            } else if let Some(folder) = argument.strip_prefix(UNINSTALL_FROM_PREFIX) {
                parsed.uninstall_from = Some(PathBuf::from(folder));
            } else if argument
                .get(..3)
                .is_some_and(|start| start.eq_ignore_ascii_case("/D="))
            {
                let rest: Vec<String> = std::iter::once(argument[3..].to_owned())
                    .chain(arguments.by_ref())
                    .collect();
                let folder = rest.join(" ");
                let folder = folder.trim().trim_matches('"');
                parsed.folder = (!folder.is_empty()).then(|| PathBuf::from(folder));
            } else {
                match argument.to_ascii_uppercase().as_str() {
                    "/S" => parsed.silent = true,
                    "/P" => parsed.passive = true,
                    "/UPDATE" => parsed.update = true,
                    "/R" => parsed.relaunch = true,
                    "/ALLUSERS" => parsed.all_users = true,
                    "/PORTABLE" => parsed.portable = true,
                    "/ARGS" => parsed.app_arguments = arguments.by_ref().collect(),
                    _ => {}
                }
            }
        }
        parsed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(arguments: &[&str]) -> Arguments {
        Arguments::parse(arguments.iter().map(|argument| (*argument).to_owned()))
    }

    #[test]
    fn reads_what_the_updater_sends() {
        let silent = parse(&[
            "/S",
            "/UPDATE",
            "/R",
            "/ARGS",
            "--fuzen-updated=hidden",
            "/P",
        ]);
        assert!(silent.silent && silent.update && silent.relaunch && !silent.passive);
        assert_eq!(silent.app_arguments, ["--fuzen-updated=hidden", "/P"]);

        let passive = parse(&["/P", "/UPDATE", "/R", "--fuzen-wait-pid=42"]);
        assert!(passive.passive && passive.app_arguments.is_empty());
        assert_eq!(passive.wait_pid, Some(42));
    }

    #[test]
    fn a_folder_with_spaces_comes_last() {
        let parsed = parse(&["/s", "/D=D:\\My", "Apps\\Kagen"]);
        assert!(parsed.silent);
        assert_eq!(parsed.folder, Some(PathBuf::from(r"D:\My Apps\Kagen")));
        assert_eq!(parse(&["/D="]).folder, None);
    }

    #[test]
    fn unknown_arguments_are_ignored() {
        assert_eq!(parse(&["--whatever", "é", "/"]), Arguments::default());
    }
}
