fn main() {
    println!("cargo:rerun-if-env-changed=VLAB_REPO");
    tauri_build::build()
}
