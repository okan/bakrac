use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::menu::{Menu, MenuEvent, MenuItem, MenuItemKind};
use tauri::{AppHandle, Emitter, Runtime};

const QUIT_MENU_ID: &str = "bakrac-quit";
const QUIT_EVENT: &str = "bakrac://quit-requested";
const CLOSE_MENU_ID: &str = "bakrac-close";
const CLOSE_EVENT: &str = "bakrac://close-requested";
/// Upper bound for the frontend to persist unsaved state before the app quits
/// anyway. A healthy frontend answers in milliseconds; the long bound covers a
/// webview busy with synchronous work (e.g. rendering a huge response). A
/// second Quit always exits immediately.
const QUIT_GRACE: Duration = Duration::from_secs(10);
static QUIT_REQUESTED: AtomicBool = AtomicBool::new(false);

/// The predefined Quit item sends `terminate:` straight to NSApp, which ends
/// the process without any window or exit-request event, so the frontend never
/// gets to flush. Swap it for a custom item with the same label and shortcut.
fn install_quit_item<R: Runtime>(app: &AppHandle<R>, menu: &Menu<R>) -> tauri::Result<()> {
    let items = menu.items()?;
    let quit_parent = if cfg!(target_os = "macos") {
        items.first().cloned()
    } else {
        items
            .iter()
            .find(|i| matches!(i, MenuItemKind::Submenu(s) if s.text().map(|t| t == "File").unwrap_or(false)))
            .cloned()
    };
    let Some(MenuItemKind::Submenu(submenu)) = quit_parent else {
        return Ok(());
    };
    let sub_items = submenu.items()?;
    let Some(last) = sub_items.last() else {
        return Ok(());
    };
    let label = match last {
        MenuItemKind::Predefined(p) => p.text()?,
        _ => return Ok(()),
    };
    if !label.starts_with("Quit") {
        return Ok(());
    }
    submenu.remove_at(sub_items.len() - 1)?;
    submenu.append(&MenuItem::with_id(
        app,
        QUIT_MENU_ID,
        label,
        true,
        Some("CmdOrCtrl+Q"),
    )?)?;
    Ok(())
}

/// ⌘W normally closes the window. With several console tabs the frontend closes
/// the active tab instead, and only the last tab closes the window.
fn install_close_item<R: Runtime>(app: &AppHandle<R>, menu: &Menu<R>) -> tauri::Result<()> {
    // Both File and Window can contain Close. Only one needs the accelerator.
    let mut shortcut = Some("CmdOrCtrl+W");
    for item in menu.items()? {
        if let MenuItemKind::Submenu(submenu) = item {
            replace_close_in_submenu(app, &submenu, &mut shortcut)?;
        }
    }
    Ok(())
}

fn replace_close_in_submenu<R: Runtime>(
    app: &AppHandle<R>,
    submenu: &tauri::menu::Submenu<R>,
    shortcut: &mut Option<&str>,
) -> tauri::Result<()> {
    let items = submenu.items()?;
    for (index, item) in items.iter().enumerate() {
        match item {
            MenuItemKind::Submenu(child) => replace_close_in_submenu(app, child, shortcut)?,
            MenuItemKind::Predefined(predefined) => {
                let label = predefined.text()?;
                // Some platforms retain the mnemonic in "C&lose Window".
                if label.replace('&', "").starts_with("Close") {
                    let close =
                        MenuItem::with_id(app, CLOSE_MENU_ID, label, true, shortcut.take())?;
                    submenu.remove_at(index)?;
                    submenu.insert(&close, index)?;
                }
            }
            _ => {}
        }
    }
    Ok(())
}

fn request_quit<R: Runtime>(app: &AppHandle<R>) {
    if QUIT_REQUESTED.swap(true, Ordering::SeqCst) || app.emit(QUIT_EVENT, ()).is_err() {
        app.exit(0);
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(QUIT_GRACE);
        handle.exit(0);
    });
}

pub(crate) fn install<R: Runtime>(app: &AppHandle<R>) {
    // The custom Quit item is a nicety; never let it stop the app from starting.
    match Menu::default(app) {
        Ok(menu) => {
            if let Err(e) = install_quit_item(app, &menu) {
                eprintln!("bakrac: keeping the default Quit menu item: {e}");
            }
            if let Err(e) = install_close_item(app, &menu) {
                eprintln!("bakrac: keeping the default Close menu item: {e}");
            }
            if let Err(e) = app.set_menu(menu) {
                eprintln!("bakrac: could not set the app menu: {e}");
            }
        }
        Err(e) => eprintln!("bakrac: could not build the app menu: {e}"),
    }
}

pub(crate) fn handle_event<R: Runtime>(app: &AppHandle<R>, event: &MenuEvent) {
    if event.id().as_ref() == QUIT_MENU_ID {
        request_quit(app);
    }
    if event.id().as_ref() == CLOSE_MENU_ID {
        let _ = app.emit(CLOSE_EVENT, ());
    }
}
