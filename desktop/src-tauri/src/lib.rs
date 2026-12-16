//! Tauri host for the Windows/Linux window app.
//!
//! The Rust layer stays thin: it spawns the Python engine (`engine.rs`), sends the claude.ai
//! live usage request (`live_usage.rs`), owns the tray icon and close-to-tray behavior, and
//! registers the notification, global shortcut, autostart and opener plugins the UI uses.

pub mod engine;
pub mod live_usage;

use engine::EngineResult;
use live_usage::LiveAccountUsage;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Manager, WindowEvent};

/// Keep the app (tick, notifications) running when the window is closed. Default on.
static KEEP_RUNNING: AtomicBool = AtomicBool::new(true);
/// False when the tray icon could not be created: then nothing could reopen a hidden window,
/// so closing it quits the app whatever the preference says.
static TRAY_AVAILABLE: AtomicBool = AtomicBool::new(false);

/// Run one engine command. `input` goes to the engine's stdin, never into its arguments.
#[tauri::command]
async fn engine_run(
    app: tauri::AppHandle,
    args: Vec<String>,
    input: Option<String>,
) -> EngineResult {
    if let Some(message) = denied_engine_command(&args) {
        return EngineResult::fail(message);
    }
    let resource_dir = app.path().resource_dir().ok();
    tauri::async_runtime::spawn_blocking(move || {
        let launch = engine::resolve_engine(resource_dir.as_deref());
        engine::run_engine(launch, &args, input.as_deref())
    })
    .await
    .unwrap_or_else(|error| EngineResult::fail(error.to_string()))
}

/// `usage-cookies` returns cookies, so the webview must never be able to ask for it through the
/// generic command. Only `live_usage_fetch` runs it, inside Rust.
fn denied_engine_command(args: &[String]) -> Option<&'static str> {
    if args.first().map(String::as_str) == Some("usage-cookies") {
        Some("usage-cookies runs only inside live_usage_fetch.")
    } else {
        None
    }
}

/// Live usage of every account: the engine decrypts the cookies (`usage-cookies`) and Rust
/// sends the request. The cookies never reach the webview.
#[cfg(not(target_os = "macos"))]
#[tauri::command]
async fn live_usage_fetch(app: tauri::AppHandle) -> HashMap<String, LiveAccountUsage> {
    let resource_dir = app.path().resource_dir().ok();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let launch = engine::resolve_engine(resource_dir.as_deref());
        engine::run_engine(launch, &["usage-cookies".to_string()], None)
    })
    .await;
    let Ok(result) = result else {
        return HashMap::new();
    };
    if !result.ok {
        return HashMap::new();
    }
    let cookies = live_usage::parse_cookies(&result.output);
    live_usage::fetch_all(cookies).await
}

/// The Tauri app targets Windows and Linux only this pass. On macOS every account reports
/// `unsupported-platform`.
#[cfg(target_os = "macos")]
#[tauri::command]
async fn live_usage_fetch(app: tauri::AppHandle) -> HashMap<String, LiveAccountUsage> {
    let resource_dir = app.path().resource_dir().ok();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let launch = engine::resolve_engine(resource_dir.as_deref());
        engine::run_engine(launch, &["status".to_string()], None)
    })
    .await;
    let Ok(result) = result else {
        return HashMap::new();
    };
    if !result.ok {
        return HashMap::new();
    }
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&result.output) else {
        return HashMap::new();
    };
    let mut out = HashMap::new();
    if let Some(accounts) = json.get("accounts").and_then(|value| value.as_array()) {
        for account in accounts {
            if let Some(id) = account.get("id").and_then(|value| value.as_str()) {
                out.insert(
                    id.to_string(),
                    LiveAccountUsage::failed("unsupported-platform"),
                );
            }
        }
    }
    out
}

#[tauri::command]
fn platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(windows) {
        "windows"
    } else {
        "linux"
    }
}

#[tauri::command]
fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

/// What `engine_run` will spawn, for Settings and diagnostics.
#[tauri::command]
fn engine_path(app: tauri::AppHandle) -> String {
    let resource_dir = app.path().resource_dir().ok();
    engine::engine_path(resource_dir.as_deref())
}

/// Open a file (the engine's `switch.log`) with the OS default application.
#[tauri::command]
fn open_path(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn set_keep_running(value: bool) {
    let value = value && TRAY_AVAILABLE.load(Ordering::SeqCst);
    KEEP_RUNNING.store(value, Ordering::SeqCst);
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Single instance first: a second launch focuses this window and exits.
        .plugin(
            tauri_plugin_single_instance::Builder::new()
                .dbus_id("com.himkit.claudeaccounts")
                .callback(|app, _args, _cwd| show_main(app))
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .setup(|app| {
            use tauri::menu::{Menu, MenuItem};
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

            let tray = || -> tauri::Result<()> {
                let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/32x32.png"))?;
                let show_item =
                    MenuItem::with_id(app, "show", "Show Claude Accounts", true, None::<&str>)?;
                let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&show_item, &quit_item])?;
                TrayIconBuilder::with_id("main-tray")
                    .icon(icon)
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app, event| match event.id().as_ref() {
                        "show" => show_main(app),
                        "quit" => app.exit(0),
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            show_main(tray.app_handle());
                        }
                    })
                    .build(app)?;
                Ok(())
            };
            // A desktop without a tray host (GNOME without the extension, no D-Bus session) must
            // still get the window: then closing it quits, since nothing could bring it back.
            match tray() {
                Ok(()) => TRAY_AVAILABLE.store(true, Ordering::SeqCst),
                Err(error) => {
                    KEEP_RUNNING.store(false, Ordering::SeqCst);
                    eprintln!("tray icon unavailable, closing the window quits: {error}");
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && window.label() == "main"
                && KEEP_RUNNING.load(Ordering::SeqCst)
            {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            engine_run,
            live_usage_fetch,
            platform,
            app_version,
            engine_path,
            open_path,
            set_keep_running
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn usage_cookies_is_denied_in_engine_run() {
        assert_eq!(
            denied_engine_command(&["usage-cookies".to_string()]),
            Some("usage-cookies runs only inside live_usage_fetch.")
        );
        assert_eq!(denied_engine_command(&["status".to_string()]), None);
        assert_eq!(denied_engine_command(&[]), None);
    }
}
