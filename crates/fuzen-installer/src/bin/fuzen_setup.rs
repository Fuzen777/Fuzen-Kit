#![windows_subsystem = "windows"]
//! The setup program and uninstaller of an app. See the crate's documentation.

fn main() {
    #[cfg(windows)]
    std::process::exit(fuzen_installer::run::main());
}
