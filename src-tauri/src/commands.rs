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

/// Suggested names come from the frontend; keep them to a single file name.
fn safe_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('-');
    if trimmed.is_empty() {
        "response.json".into()
    } else {
        trimmed.into()
    }
}

/// Asks where to save the response, then writes it. `false` means the dialog was cancelled.
#[tauri::command]
pub(crate) async fn save_response(suggested_name: String, body: String) -> Result<bool, AppError> {
    let name = safe_file_name(&suggested_name);
    let path = tauri::async_runtime::spawn_blocking(move || {
        let dialog = rfd::FileDialog::new().set_file_name(&name);
        if name.ends_with(".txt") {
            dialog.add_filter("Text", &["txt"])
        } else {
            dialog.add_filter("JSON", &["json"])
        }
        .save_file()
    })
    .await
    .map_err(|e| AppError::Save(e.to_string()))?;
    let Some(path) = path else {
        return Ok(false);
    };
    tauri::async_runtime::spawn_blocking(move || std::fs::write(&path, body))
        .await
        .map_err(|e| AppError::Save(e.to_string()))?
        .map_err(|e| AppError::Save(e.to_string()))?;
    Ok(true)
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
    fn keeps_a_suggested_file_name_to_one_path_segment() {
        assert_eq!(
            safe_file_name("orders-_search-20270101-210607.json"),
            "orders-_search-20270101-210607.json"
        );
        assert_eq!(safe_file_name("../etc/passwd"), "..-etc-passwd");
        assert_eq!(safe_file_name(""), "response.json");
        assert_eq!(safe_file_name("///"), "response.json");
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
