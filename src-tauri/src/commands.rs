use crate::error::AppError;
use crate::http::{self, EsRequest, EsResponse, HttpState};
use crate::keychain::PasswordStore;
use tauri::{AppHandle, Runtime, State};

#[tauri::command]
pub(crate) async fn es_request(
    state: State<'_, HttpState>,
    passwords: State<'_, PasswordStore>,
    request: EsRequest,
) -> Result<EsResponse, AppError> {
    http::send_request(&state, &passwords, request).await
}

#[tauri::command]
pub(crate) fn es_cancel(state: State<'_, HttpState>, request_id: String) -> bool {
    http::stop_request(&state, &request_id)
}

#[tauri::command]
pub(crate) fn keychain_set(
    passwords: State<'_, PasswordStore>,
    id: String,
    password: String,
) -> Result<(), AppError> {
    passwords.set(&id, &password)
}

#[tauri::command]
pub(crate) fn keychain_delete(
    passwords: State<'_, PasswordStore>,
    id: String,
) -> Result<(), AppError> {
    passwords.delete(&id)
}

#[tauri::command]
pub(crate) fn quit_now<R: Runtime>(app: AppHandle<R>) {
    app.exit(0);
}

/// Starts the app again after an update was installed. `request_restart` and not `restart`:
/// only on this path does the store plugin get its exit event and write `state.json`.
#[tauri::command]
pub(crate) fn restart_now<R: Runtime>(app: AppHandle<R>) {
    app.request_restart();
}

/// Opens the page of a release in the browser.
#[tauri::command]
pub(crate) fn open_release_notes(version: String) {
    if let Some(url) = release_notes_url(&version) {
        // A browser that does not open leaves nothing to undo, and the notice stays where it is.
        let _ = std::process::Command::new("open").arg(url).status();
    }
}

/// The address is put together here, from the repository in Cargo.toml, and only for text that
/// can be a version: it is handed to `open`, so the web view must not be able to name anything else.
fn release_notes_url(version: &str) -> Option<String> {
    let plain = !version.is_empty()
        && version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-');
    plain.then(|| format!("{}/releases/tag/v{version}", env!("CARGO_PKG_REPOSITORY")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_the_release_page_of_a_version() {
        assert_eq!(
            release_notes_url("0.2.0").as_deref(),
            Some(concat!(
                env!("CARGO_PKG_REPOSITORY"),
                "/releases/tag/v0.2.0"
            ))
        );
        assert_eq!(
            release_notes_url("1.0.0-beta.1").as_deref(),
            Some(concat!(
                env!("CARGO_PKG_REPOSITORY"),
                "/releases/tag/v1.0.0-beta.1"
            ))
        );
    }

    #[test]
    fn builds_no_address_from_anything_else() {
        for text in [
            "",
            "0.2.0/../../..",
            "0.2.0?tab=readme",
            "0.2.0#top",
            "0.2.0 --args",
            "0.2.0%2F",
            "0.2.0@evil.example",
        ] {
            assert_eq!(release_notes_url(text), None, "{text:?}");
        }
    }
}
