//! Makes an app's setup program. See `fuzen_installer::pack`.

fn main() {
    #[cfg(windows)]
    std::process::exit(fuzen_installer::pack::main());
}
