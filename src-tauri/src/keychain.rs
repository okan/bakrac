use crate::error::AppError;
use std::collections::HashMap;
use std::sync::Mutex;

const KEYRING_SERVICE: &str = "com.okanvurdu.bakrac";

/// An in-memory password cache in front of the OS keychain, so the keychain is
/// read once per connection, not per request.
pub(crate) struct PasswordStore {
    cache: Mutex<HashMap<String, String>>,
}

fn keyring_entry(id: &str) -> Result<keyring::Entry, AppError> {
    keyring::Entry::new(KEYRING_SERVICE, id).map_err(keychain_error)
}

fn keychain_error(e: keyring::Error) -> AppError {
    AppError::Keychain(e.to_string())
}

impl PasswordStore {
    pub(crate) fn new() -> Self {
        Self {
            cache: Mutex::new(HashMap::new()),
        }
    }

    pub(crate) fn set(&self, id: &str, password: &str) -> Result<(), AppError> {
        keyring_entry(id)?
            .set_password(password)
            .map_err(keychain_error)?;
        self.cache
            .lock()
            .unwrap()
            .insert(id.to_string(), password.to_string());
        Ok(())
    }

    pub(crate) fn delete(&self, id: &str) -> Result<(), AppError> {
        self.cache.lock().unwrap().remove(id);
        match keyring_entry(id)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(keychain_error(e)),
        }
    }

    /// An inline password wins, then the cache, then the keychain.
    pub(crate) fn resolve(&self, id: &str, inline: Option<&str>) -> Result<String, AppError> {
        if let Some(p) = inline {
            return Ok(p.to_string());
        }
        if let Some(p) = self.cache.lock().unwrap().get(id) {
            return Ok(p.clone());
        }
        let password = match keyring_entry(id)?.get_password() {
            Ok(p) => p,
            // Never fall back to an empty password; tell the user what to do instead.
            Err(keyring::Error::NoEntry) => {
                return Err(AppError::NoPassword);
            }
            Err(e) => return Err(keychain_error(e)),
        };
        self.cache
            .lock()
            .unwrap()
            .insert(id.to_string(), password.clone());
        Ok(password)
    }
}
