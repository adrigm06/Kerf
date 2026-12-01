fn main() {
    // Tauri does not track the icon files, so a new mark would keep the old
    // Windows resource until the build script runs again.
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/icon.png");
    tauri_build::build()
}
