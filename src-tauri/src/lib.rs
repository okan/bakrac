mod commands;
mod error;
mod http;
mod keychain;
mod menu;

use http::HttpState;
use keychain::PasswordStore;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(HttpState::new())
        .manage(PasswordStore::new())
        .setup(|app| {
            menu::install(app.handle());
            Ok(())
        })
        .on_menu_event(|app, event| menu::handle_event(app, &event))
        .invoke_handler(tauri::generate_handler![
            commands::es_request,
            commands::es_cancel,
            commands::keychain_set,
            commands::keychain_delete,
            commands::quit_now,
            commands::restart_now,
            commands::open_release_notes,
            commands::save_response
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
