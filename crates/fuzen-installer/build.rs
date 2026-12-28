//! Embeds the setup program's Windows manifest. Without one, Windows takes any "setup" program for an old installer and
//! asks for administrator permission at once.

fn main() {
    println!("cargo:rerun-if-changed=setup.manifest");
    // A PC with nothing else on it has no C++ runtime for the setup program to load.
    static_vcruntime::metabuild();
    let is_msvc = std::env::var("CARGO_CFG_TARGET_ENV").is_ok_and(|env| env == "msvc");
    if is_msvc {
        let folder = std::env::var("CARGO_MANIFEST_DIR").expect("Cargo sets CARGO_MANIFEST_DIR");
        println!("cargo:rustc-link-arg-bin=fuzen-setup=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg-bin=fuzen-setup=/MANIFESTINPUT:{folder}\\setup.manifest");
    }
}
