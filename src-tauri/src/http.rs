use crate::error::AppError;
use crate::keychain::PasswordStore;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tokio::sync::oneshot;

const DEFAULT_TIMEOUT: Duration = Duration::from_secs(120);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "lowercase")]
pub(crate) enum AuthType {
    None,
    Basic,
}

#[derive(Debug, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ConnectionInfo {
    id: String,
    url: String,
    auth_type: AuthType,
    #[cfg_attr(test, ts(optional))]
    username: Option<String>,
    /// Set only when the connection dialog tests a connection, so a typed
    /// password is tried before it is saved to the keychain.
    #[cfg_attr(test, ts(optional))]
    password: Option<String>,
}

#[derive(Debug, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub(crate) struct EsRequest {
    connection: ConnectionInfo,
    method: String,
    path: String,
    #[cfg_attr(test, ts(optional))]
    body: Option<String>,
    /// Set by the frontend (see `isNdjsonPath`) for `_bulk` / `_msearch` style bodies.
    #[serde(default)]
    ndjson: bool,
    /// Lets `es_cancel` stop the request; also sent to Elasticsearch as
    /// `X-Opaque-Id` so the request's tasks can be found and cancelled there.
    #[cfg_attr(test, ts(optional))]
    request_id: Option<String>,
    /// Milliseconds; 0 waits without limit, absent uses the backend default of 2 minutes.
    #[cfg_attr(test, ts(optional, type = "number"))]
    timeout_ms: Option<u64>,
}

/// Shared HTTP client (connection pooling, TLS session reuse) and the stop
/// signals of running requests.
pub(crate) struct HttpState {
    client: reqwest::Client,
    running: Mutex<HashMap<String, oneshot::Sender<()>>>,
}

impl HttpState {
    pub(crate) fn new() -> Self {
        let client = reqwest::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .build()
            .expect("failed to build HTTP client");
        Self {
            client,
            running: Mutex::new(HashMap::new()),
        }
    }
}

/// Removes a request's stop signal when the request ends, however it ends.
struct RunningGuard<'a> {
    state: &'a HttpState,
    id: String,
}

impl Drop for RunningGuard<'_> {
    fn drop(&mut self) {
        self.state.running.lock().unwrap().remove(&self.id);
    }
}

#[derive(Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub(crate) struct EsResponse {
    status: u16,
    status_text: String,
    content_type: String,
    body: String,
    #[cfg_attr(test, ts(type = "number"))]
    duration_ms: u64,
    size_bytes: usize,
}

fn join_url(base: &str, path: &str) -> String {
    let base = base.trim_end_matches('/');
    let path = path.trim();
    if path.is_empty() {
        return base.to_string();
    }
    if path.starts_with('/') {
        format!("{base}{path}")
    } else {
        format!("{base}/{path}")
    }
}

fn apply_auth(
    passwords: &PasswordStore,
    req: reqwest::RequestBuilder,
    conn: &ConnectionInfo,
) -> Result<reqwest::RequestBuilder, AppError> {
    if conn.auth_type == AuthType::Basic {
        let user = conn.username.clone().unwrap_or_default();
        let pass = passwords.resolve(&conn.id, conn.password.as_deref())?;
        Ok(req.basic_auth(user, Some(pass)))
    } else {
        Ok(req)
    }
}

/// False when the request already finished.
pub(crate) fn stop_request(state: &HttpState, id: &str) -> bool {
    match state.running.lock().unwrap().remove(id) {
        Some(stop) => stop.send(()).is_ok(),
        None => false,
    }
}

pub(crate) async fn send_request(
    state: &HttpState,
    passwords: &PasswordStore,
    request: EsRequest,
) -> Result<EsResponse, AppError> {
    let method = reqwest::Method::from_bytes(request.method.to_uppercase().as_bytes())
        .map_err(|_| AppError::InvalidRequest(request.method.clone()))?;
    let url = join_url(&request.connection.url, &request.path);

    let mut req = state.client.request(method, &url);
    req = apply_auth(passwords, req, &request.connection)?;
    let timeout = match request.timeout_ms {
        None => Some(DEFAULT_TIMEOUT),
        Some(0) => None,
        Some(ms) => Some(Duration::from_millis(ms)),
    };
    if let Some(t) = timeout {
        req = req.timeout(t);
    }

    if let Some(body) = request.body.filter(|b| !b.trim().is_empty()) {
        let is_ndjson = request.ndjson;
        let ct = if is_ndjson {
            "application/x-ndjson"
        } else {
            "application/json"
        };
        let body = if is_ndjson && !body.ends_with('\n') {
            format!("{body}\n")
        } else {
            body
        };
        req = req.header("Content-Type", ct).body(body);
    }

    let Some(id) = request.request_id else {
        return execute(req, timeout).await;
    };
    let req = req.header("X-Opaque-Id", id.as_str());
    let (stop, stopped) = oneshot::channel();
    state.running.lock().unwrap().insert(id.clone(), stop);
    let _guard = RunningGuard { state, id };
    tokio::select! {
        result = execute(req, timeout) => result,
        _ = stopped => Err(AppError::Stopped),
    }
}

/// Dropping this future aborts the request.
async fn execute(
    req: reqwest::RequestBuilder,
    timeout: Option<Duration>,
) -> Result<EsResponse, AppError> {
    let started = Instant::now();
    let resp = req
        .send()
        .await
        .map_err(|e| describe_reqwest_error(&e, timeout))?;
    let status = resp.status();
    let content_type = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let body = resp
        .text()
        .await
        .map_err(|e| describe_reqwest_error(&e, timeout))?;
    let duration_ms = started.elapsed().as_millis() as u64;

    Ok(EsResponse {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("").to_string(),
        content_type,
        size_bytes: body.len(),
        body,
        duration_ms,
    })
}

fn describe_reqwest_error(e: &reqwest::Error, timeout: Option<Duration>) -> AppError {
    if e.is_timeout() {
        AppError::Timeout(timeout)
    } else if e.is_connect() {
        AppError::Connect(root_cause(e))
    } else {
        AppError::Network(root_cause(e))
    }
}

fn root_cause(e: &dyn std::error::Error) -> String {
    let mut cur: &dyn std::error::Error = e;
    let mut last = e.to_string();
    while let Some(src) = cur.source() {
        last = src.to_string();
        cur = src;
    }
    last
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    /// A server that accepts connections (through the listen backlog) and never answers.
    fn silent_server() -> (TcpListener, String) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        (listener, url)
    }

    fn request(url: &str, request_id: Option<&str>, timeout_ms: Option<u64>) -> EsRequest {
        EsRequest {
            connection: ConnectionInfo {
                id: "c1".into(),
                url: url.into(),
                auth_type: AuthType::None,
                username: None,
                password: None,
            },
            method: "GET".into(),
            path: "/_search".into(),
            body: None,
            ndjson: false,
            request_id: request_id.map(String::from),
            timeout_ms,
        }
    }

    #[tokio::test]
    async fn stop_ends_a_request_that_waits_without_limit() {
        let (_server, url) = silent_server();
        let state = HttpState::new();
        let passwords = PasswordStore::new();
        let run = send_request(&state, &passwords, request(&url, Some("r1"), Some(0)));
        let stop = async {
            while !stop_request(&state, "r1") {
                tokio::task::yield_now().await;
            }
        };
        let (result, ()) = tokio::join!(run, stop);
        assert!(matches!(result.unwrap_err(), AppError::Stopped));
        assert!(state.running.lock().unwrap().is_empty());
        assert!(!stop_request(&state, "r1"));
    }

    #[tokio::test]
    async fn times_out_after_the_chosen_limit() {
        let (_server, url) = silent_server();
        let state = HttpState::new();
        let passwords = PasswordStore::new();
        let err = send_request(&state, &passwords, request(&url, None, Some(200)))
            .await
            .unwrap_err();
        assert!(matches!(err, AppError::Timeout(_)));
        assert_eq!(err.to_string(), "Request timed out after 200 ms");
    }

    #[test]
    fn auth_type_uses_lowercase_names() {
        assert_eq!(
            serde_json::from_str::<AuthType>("\"basic\"").unwrap(),
            AuthType::Basic
        );
        assert_eq!(
            serde_json::from_str::<AuthType>("\"none\"").unwrap(),
            AuthType::None
        );
    }

    #[test]
    fn joins_urls() {
        assert_eq!(
            join_url("http://h:9200/", "/_search"),
            "http://h:9200/_search"
        );
        assert_eq!(
            join_url("http://h:9200", "_search"),
            "http://h:9200/_search"
        );
        assert_eq!(join_url("http://h:9200/", "  "), "http://h:9200");
    }
}
