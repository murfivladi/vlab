// Embeds the built VLab app (vlab.exe) into the installer.
// CI sets VLAB_PAYLOAD=<path to vlab.exe>. Without it an empty placeholder is used (dev builds).
fn main() {
    println!("cargo:rerun-if-env-changed=VLAB_PAYLOAD");
    let out = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("payload.bin");
    match std::env::var("VLAB_PAYLOAD") {
        Ok(p) if !p.is_empty() => {
            println!("cargo:rerun-if-changed={p}");
            std::fs::copy(&p, &out).expect("VLAB_PAYLOAD not found");
        }
        _ => { std::fs::write(&out, b"").unwrap(); }
    }
    tauri_build::build()
}
