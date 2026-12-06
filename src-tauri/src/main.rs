#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::io::Read;

/// "owner/repo" of the GitHub repository with releases. Set by CI from github.repository.
const REPO: &str = match option_env!("VLAB_REPO") { Some(r) => r, None => "murfivladi/vlab" };
const SETUP_ASSET: &str = "VLab-Setup.exe";

#[derive(Serialize)]
struct UpdateInfo { available: bool, version: String, notes: String, url: String }

fn parse_ver(v: &str) -> Vec<u64> {
    v.trim_start_matches('v').split(['.', '-']).take(3).map(|p| p.parse().unwrap_or(0)).collect()
}

#[tauri::command]
fn check_update() -> Result<UpdateInfo, String> {
    let api = format!("https://api.github.com/repos/{REPO}/releases/latest");
    let rel: serde_json::Value = ureq::get(&api)
        .set("User-Agent", "VLab-Updater")
        .set("Accept", "application/vnd.github+json")
        .call().map_err(|e| e.to_string())?
        .into_json().map_err(|e| e.to_string())?;
    let tag = rel["tag_name"].as_str().unwrap_or("0.0.0").to_string();
    let url = rel["assets"].as_array().into_iter().flatten()
        .find(|a| a["name"].as_str() == Some(SETUP_ASSET))
        .and_then(|a| a["browser_download_url"].as_str()).unwrap_or("").to_string();
    let available = !url.is_empty() && parse_ver(&tag) > parse_ver(env!("CARGO_PKG_VERSION"));
    Ok(UpdateInfo { available, version: tag, notes: rel["body"].as_str().unwrap_or("").chars().take(600).collect(), url })
}

#[tauri::command]
async fn install_update(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with(&format!("https://github.com/{REPO}/releases/download/")) {
        return Err("неожиданный адрес обновления".into());
    }
    let resp = ureq::get(&url).set("User-Agent", "VLab-Updater").call().map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    resp.into_reader().take(500 * 1024 * 1024).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    let path = std::env::temp_dir().join(SETUP_ASSET);
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    // The installer runs in update mode: waits for us to exit, replaces files, relaunches.
    std::process::Command::new(&path).arg("--update").spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn write_text(path: String, text: String) -> Result<(), String> { std::fs::write(path, text).map_err(|e| e.to_string()) }

#[tauri::command]
fn read_text(path: String) -> Result<String, String> { std::fs::read_to_string(path).map_err(|e| e.to_string()) }

#[tauri::command]
fn app_version() -> String { env!("CARGO_PKG_VERSION").into() }

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![check_update, install_update, write_text, read_text, app_version])
        .run(tauri::generate_context!())
        .expect("error while running VLab");
}
