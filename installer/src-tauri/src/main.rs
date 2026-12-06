#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! VLab Setup — animated installer, updater target and uninstaller in one exe.
//!   VLab-Setup.exe            → install wizard
//!   VLab-Setup.exe --update   → silent-ish update into the existing folder, then relaunch
//!   uninstall.exe --uninstall → removal

use serde::Serialize;
use std::{io::Write, path::{Path, PathBuf}, process::Command, thread, time::Duration};
use tauri::{Emitter, Manager};

static PAYLOAD: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/payload.bin"));
const APP_EXE: &str = "vlab.exe";
const REG_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\VLab";

#[derive(Serialize)]
struct Info { mode: String, dir: String, version: String, size_mb: f64 }

#[derive(Serialize, Clone)]
struct Progress { pct: f64, msg: String }

fn hidden(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000); }
    cmd
}
fn run(prog: &str, args: &[&str]) { let _ = hidden(&mut Command::new(prog)).args(args).status(); }
fn ps(script: &str) { run("powershell", &["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script]); }

fn default_dir() -> PathBuf {
    std::env::var("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir()).join("Programs").join("VLab")
}

fn installed_dir() -> Option<PathBuf> {
    let out = hidden(&mut Command::new("reg")).args(["query", REG_KEY, "/v", "InstallLocation"]).output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let line = text.lines().find(|l| l.contains("InstallLocation"))?;
    let dir = line.split("REG_SZ").nth(1)?.trim();
    (!dir.is_empty()).then(|| PathBuf::from(dir))
}

fn mode() -> String {
    let a: Vec<String> = std::env::args().collect();
    if a.iter().any(|x| x == "--uninstall") { "uninstall".into() }
    else if a.iter().any(|x| x == "--update") { "update".into() }
    else { "install".into() }
}

#[tauri::command]
fn info() -> Info {
    let m = mode();
    let dir = if m == "install" { installed_dir().unwrap_or_else(default_dir) }
              else if m == "uninstall" { std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)).unwrap_or_else(default_dir) }
              else { installed_dir().unwrap_or_else(default_dir) };
    Info { mode: m, dir: dir.to_string_lossy().into(), version: env!("CARGO_PKG_VERSION").into(), size_mb: PAYLOAD.len() as f64 / 1048576.0 }
}

fn shortcut(lnk: &str, target: &Path, dir: &Path) {
    ps(&format!(
        "$s=(New-Object -ComObject WScript.Shell).CreateShortcut({lnk});$s.TargetPath='{}';$s.WorkingDirectory='{}';$s.IconLocation='{},0';$s.Save()",
        target.display(), dir.display(), target.display()
    ));
}

#[tauri::command]
async fn install(app: tauri::AppHandle, dir: String, desktop: bool) -> Result<(), String> {
    let send = |pct: f64, msg: &str| { let _ = app.emit("progress", Progress { pct, msg: msg.into() }); };
    let dir = PathBuf::from(dir);
    send(2.0, "Закрываем запущенную VLab…");
    run("taskkill", &["/IM", APP_EXE, "/F"]);
    thread::sleep(Duration::from_millis(600));

    send(6.0, "Создаём папку…");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Не удалось создать папку: {e}"))?;

    // copy payload in chunks to show real progress (retry: old exe may still be locked)
    let target = dir.join(APP_EXE);
    let mut file = None;
    for _ in 0..20 {
        match std::fs::File::create(&target) { Ok(f) => { file = Some(f); break; } Err(_) => thread::sleep(Duration::from_millis(300)) }
    }
    let mut f = file.ok_or("Файл vlab.exe занят — закройте программу и повторите")?;
    let chunk = (PAYLOAD.len() / 60).max(64 * 1024);
    for (i, part) in PAYLOAD.chunks(chunk).enumerate() {
        f.write_all(part).map_err(|e| e.to_string())?;
        let done = ((i + 1) * chunk).min(PAYLOAD.len()) as f64 / PAYLOAD.len().max(1) as f64;
        send(8.0 + done * 72.0, "Распаковка файлов…");
        thread::sleep(Duration::from_millis(12)); // let the animation breathe
    }
    drop(f);

    send(82.0, "Устанавливаем деинсталлятор…");
    if let Ok(me) = std::env::current_exe() {
        let un = dir.join("uninstall.exe");
        if me != un { let _ = std::fs::copy(&me, &un); }
    }

    send(88.0, "Создаём ярлыки…");
    shortcut("[Environment]::GetFolderPath('Programs')+'\\VLab.lnk'", &target, &dir);
    if desktop { shortcut("[Environment]::GetFolderPath('Desktop')+'\\VLab.lnk'", &target, &dir); }

    send(94.0, "Регистрируем в «Приложениях Windows»…");
    let un = dir.join("uninstall.exe");
    let entries: [(&str, &str, String); 7] = [
        ("DisplayName", "REG_SZ", "VLab".into()),
        ("DisplayVersion", "REG_SZ", env!("CARGO_PKG_VERSION").into()),
        ("Publisher", "REG_SZ", "VLab".into()),
        ("InstallLocation", "REG_SZ", dir.to_string_lossy().into()),
        ("DisplayIcon", "REG_SZ", target.to_string_lossy().into()),
        ("UninstallString", "REG_SZ", format!("\"{}\" --uninstall", un.display())),
        ("NoModify", "REG_DWORD", "1".into()),
    ];
    for (k, t, v) in entries { run("reg", &["add", REG_KEY, "/v", k, "/t", t, "/d", &v, "/f"]); }
    run("reg", &["add", REG_KEY, "/v", "EstimatedSize", "/t", "REG_DWORD", "/d", &(PAYLOAD.len() / 1024).to_string(), "/f"]);

    send(100.0, "Готово!");
    Ok(())
}

#[tauri::command]
fn launch(app: tauri::AppHandle, dir: String) {
    let _ = Command::new(PathBuf::from(&dir).join(APP_EXE)).current_dir(&dir).spawn();
    app.exit(0);
}

#[tauri::command]
async fn uninstall(app: tauri::AppHandle) -> Result<(), String> {
    let send = |pct: f64, msg: &str| { let _ = app.emit("progress", Progress { pct, msg: msg.into() }); };
    let dir = std::env::current_exe().map_err(|e| e.to_string())?.parent().ok_or("нет папки")?.to_path_buf();
    send(10.0, "Закрываем VLab…");
    run("taskkill", &["/IM", APP_EXE, "/F"]);
    thread::sleep(Duration::from_millis(500));
    send(40.0, "Удаляем ярлыки…");
    ps("Remove-Item -ErrorAction SilentlyContinue ([Environment]::GetFolderPath('Programs')+'\\VLab.lnk'),([Environment]::GetFolderPath('Desktop')+'\\VLab.lnk')");
    send(70.0, "Удаляем файлы…");
    let _ = std::fs::remove_file(dir.join(APP_EXE));
    run("reg", &["delete", REG_KEY, "/f"]);
    send(100.0, "VLab удалена");
    Ok(())
}

#[tauri::command]
fn finish_uninstall(app: tauri::AppHandle) {
    // uninstall.exe can't delete itself while running: let cmd remove the folder after we exit.
    if let Ok(me) = std::env::current_exe() {
        if let Some(dir) = me.parent() {
            let _ = hidden(&mut Command::new("cmd"))
                .args(["/C", &format!("ping 127.0.0.1 -n 3 > nul & rmdir /S /Q \"{}\"", dir.display())])
                .spawn();
        }
    }
    app.exit(0);
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if let Some(w) = app.get_webview_window("main") { let _ = w.set_title(if mode() == "uninstall" { "Удаление VLab" } else { "Установка VLab" }); }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![info, install, launch, uninstall, finish_uninstall])
        .run(tauri::generate_context!())
        .expect("error while running VLab Setup");
}
