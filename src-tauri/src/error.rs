use serde::{Serialize, Serializer};
use std::time::Duration;

/// Why a command failed. The `Display` text is what the user sees; the kind
/// lets the frontend react without matching on that text.
#[derive(Debug, thiserror::Error)]
pub(crate) enum AppError {
    #[error("Request stopped")]
    Stopped,
    #[error("{}", timeout_message(.0))]
    Timeout(Option<Duration>),
    #[error("Could not connect: {0}")]
    Connect(String),
    #[error("No password is saved for this connection. Open Connections and enter it.")]
    NoPassword,
    #[error("{0}")]
    Keychain(String),
    #[error("Invalid HTTP method: {0}")]
    InvalidRequest(String),
    #[error("{0}")]
    Network(String),
    #[error("Could not save the file: {0}")]
    Save(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub(crate) enum ErrorKind {
    Stopped,
    Timeout,
    Connect,
    NoPassword,
    Keychain,
    InvalidRequest,
    Network,
    Save,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub(crate) struct ErrorPayload {
    kind: ErrorKind,
    message: String,
}

impl AppError {
    pub(crate) fn kind(&self) -> ErrorKind {
        match self {
            Self::Stopped => ErrorKind::Stopped,
            Self::Timeout(_) => ErrorKind::Timeout,
            Self::Connect(_) => ErrorKind::Connect,
            Self::NoPassword => ErrorKind::NoPassword,
            Self::Keychain(_) => ErrorKind::Keychain,
            Self::InvalidRequest(_) => ErrorKind::InvalidRequest,
            Self::Network(_) => ErrorKind::Network,
            Self::Save(_) => ErrorKind::Save,
        }
    }
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        ErrorPayload {
            kind: self.kind(),
            message: self.to_string(),
        }
        .serialize(serializer)
    }
}

fn timeout_message(limit: &Option<Duration>) -> String {
    match limit {
        Some(t) => format!("Request timed out after {}", describe_duration(*t)),
        None => "Request timed out".to_string(),
    }
}

fn describe_duration(d: Duration) -> String {
    let secs = d.as_secs();
    if secs >= 60 && secs.is_multiple_of(60) {
        format!("{} min", secs / 60)
    } else if secs > 0 {
        format!("{secs} s")
    } else {
        format!("{} ms", d.as_millis())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn serializes_kind_and_message() {
        assert_eq!(
            serde_json::to_value(AppError::Stopped).unwrap(),
            serde_json::json!({"kind": "stopped", "message": "Request stopped"})
        );
        assert_eq!(
            serde_json::to_value(AppError::NoPassword).unwrap()["kind"],
            "noPassword"
        );
        assert_eq!(
            serde_json::to_value(AppError::InvalidRequest("FOO BAR".into())).unwrap()["message"],
            "Invalid HTTP method: FOO BAR"
        );
    }

    #[test]
    fn describes_timeouts() {
        assert_eq!(
            AppError::Timeout(Some(Duration::from_millis(200))).to_string(),
            "Request timed out after 200 ms"
        );
        assert_eq!(
            AppError::Timeout(Some(Duration::from_secs(120))).to_string(),
            "Request timed out after 2 min"
        );
        assert_eq!(AppError::Timeout(None).to_string(), "Request timed out");
    }

    #[test]
    fn describes_durations() {
        assert_eq!(describe_duration(Duration::from_secs(120)), "2 min");
        assert_eq!(describe_duration(Duration::from_secs(30)), "30 s");
        assert_eq!(describe_duration(Duration::from_secs(90)), "90 s");
    }
}
