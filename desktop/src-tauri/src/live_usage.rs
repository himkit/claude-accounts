//! Live usage from claude.ai, mirroring `Sources/ClaudeAccountsCore/LiveUsage.swift`.
//!
//! The engine only decrypts the cookies (`usage-cookies`). The request itself is sent from Rust
//! (not from the webview): the cookies never cross into JS. The result per account is
//! `{ok, limits, error}` with `LiveLimit { kind, percent, resetsAt, label }`.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;

const USAGE_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LiveLimit {
    pub kind: String,
    pub percent: f64,
    #[serde(rename = "resetsAt")]
    pub resets_at: Option<f64>,
    pub label: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LiveAccountUsage {
    pub ok: bool,
    pub limits: Vec<LiveLimit>,
    pub error: Option<String>,
}

impl LiveAccountUsage {
    pub fn failed(error: &str) -> Self {
        Self {
            ok: false,
            limits: Vec::new(),
            error: Some(error.to_string()),
        }
    }
}

/// One account from `claude-switch usage-cookies`. Secret: kept in memory only.
#[derive(Debug, Clone, Deserialize)]
pub struct LiveCookies {
    #[serde(default)]
    pub ok: bool,
    #[serde(default)]
    pub org: Option<String>,
    #[serde(default)]
    pub cookie: Option<String>,
    #[serde(default)]
    pub error: Option<String>,
}

#[derive(Deserialize)]
struct CookiesOutput {
    #[serde(default)]
    accounts: HashMap<String, LiveCookies>,
}

/// Parse the JSON of `claude-switch usage-cookies`.
pub fn parse_cookies(output: &str) -> HashMap<String, LiveCookies> {
    serde_json::from_str::<CookiesOutput>(output)
        .map(|parsed| parsed.accounts)
        .unwrap_or_default()
}

/// "2026-11-16T15:00:00.054311+00:00" as epoch seconds. claude.ai sends 6 digits of a second
/// fraction, which strict ISO 8601 parsers reject, so the fraction is dropped first.
pub fn epoch(text: &str) -> Option<f64> {
    let plain = strip_fraction(text);
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(&plain) {
        return Some(dt.timestamp() as f64);
    }
    chrono::NaiveDateTime::parse_from_str(&plain, "%Y-%m-%dT%H:%M:%S")
        .ok()
        .map(|naive| naive.and_utc().timestamp() as f64)
}

fn strip_fraction(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '.' {
            while matches!(chars.peek(), Some(d) if d.is_ascii_digit()) {
                chars.next();
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// The claude.ai answer as usage: the `limits` list, one entry per bar of the Usage page.
pub fn parse_usage(body: &str, status: u16) -> LiveAccountUsage {
    if status != 200 {
        return LiveAccountUsage::failed(&format!("http-{status}"));
    }
    let Ok(json) = serde_json::from_str::<serde_json::Value>(body) else {
        return LiveAccountUsage::failed("not-json");
    };
    let Some(object) = json.as_object() else {
        return LiveAccountUsage::failed("not-json");
    };
    let limits = object
        .get("limits")
        .and_then(|value| value.as_array())
        .map(|entries| entries.iter().filter_map(parse_limit).collect())
        .unwrap_or_default();
    LiveAccountUsage {
        ok: true,
        limits,
        error: None,
    }
}

fn parse_limit(entry: &serde_json::Value) -> Option<LiveLimit> {
    let kind = entry.get("kind")?.as_str()?.to_string();
    let percent = entry.get("percent")?.as_f64()?;
    let resets_at = entry
        .get("resets_at")
        .and_then(|value| value.as_str())
        .and_then(epoch);
    let label = entry
        .get("scope")
        .and_then(|scope| scope.get("model"))
        .and_then(|model| model.get("display_name"))
        .and_then(|name| name.as_str())
        .map(str::to_string);
    Some(LiveLimit {
        kind,
        percent,
        resets_at,
        label,
    })
}

/// Percent-encode one URL path segment (`org`), keeping alphanumerics, `-` and `_`.
fn encode_segment(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_' {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn user_agent() -> &'static str {
    if cfg!(target_os = "windows") {
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    } else if cfg!(target_os = "macos") {
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    } else {
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    }
}

fn build_client() -> Option<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(USAGE_TIMEOUT)
        .connect_timeout(USAGE_TIMEOUT)
        .build()
        .ok()
}

async fn fetch_one(client: reqwest::Client, cookies: LiveCookies) -> LiveAccountUsage {
    if !cookies.ok {
        return LiveAccountUsage::failed(cookies.error.as_deref().unwrap_or("no-login"));
    }
    let (Some(org), Some(cookie)) = (cookies.org.as_deref(), cookies.cookie.as_deref()) else {
        return LiveAccountUsage::failed(cookies.error.as_deref().unwrap_or("no-login"));
    };
    let url = format!(
        "https://claude.ai/api/organizations/{}/usage",
        encode_segment(org)
    );
    let response = client
        .get(url)
        .header("Cookie", cookie)
        .header("Accept", "application/json")
        .header("User-Agent", user_agent())
        .send()
        .await;
    let response = match response {
        Ok(response) => response,
        Err(_) => return LiveAccountUsage::failed("network"),
    };
    let status = response.status().as_u16();
    if status != 200 {
        return LiveAccountUsage::failed(&format!("http-{status}"));
    }
    match response.text().await {
        Ok(body) => parse_usage(&body, status),
        Err(_) => LiveAccountUsage::failed("network"),
    }
}

/// Usage of each account. Accounts whose cookies failed keep that error and send no request.
pub async fn fetch_all(cookies: HashMap<String, LiveCookies>) -> HashMap<String, LiveAccountUsage> {
    let Some(client) = build_client() else {
        return cookies
            .into_keys()
            .map(|id| (id, LiveAccountUsage::failed("network")))
            .collect();
    };
    let mut handles = Vec::new();
    for (id, entry) in cookies {
        let client = client.clone();
        handles.push(tauri::async_runtime::spawn(async move {
            let usage = fetch_one(client, entry).await;
            (id, usage)
        }));
    }
    let mut out = HashMap::new();
    for handle in handles {
        if let Ok((id, usage)) = handle.await {
            out.insert(id, usage);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_limits_with_model_label_and_epoch() {
        let body = r#"{
            "limits": [
                {"kind": "session", "percent": 3, "resets_at": null},
                {"kind": "weekly_all", "percent": 16, "resets_at": "2026-11-16T15:00:00.054311+00:00"},
                {"kind": "weekly_scoped", "percent": 29, "resets_at": "2026-11-16T15:00:00+00:00",
                 "scope": {"model": {"display_name": "Fable"}}},
                {"percent": 1},
                "junk"
            ]
        }"#;
        let usage = parse_usage(body, 200);
        assert!(usage.ok);
        assert_eq!(usage.error, None);
        assert_eq!(usage.limits.len(), 3);
        assert_eq!(usage.limits[0].kind, "session");
        assert_eq!(usage.limits[0].percent, 3.0);
        assert_eq!(usage.limits[0].resets_at, None);
        assert_eq!(usage.limits[1].kind, "weekly_all");
        assert_eq!(usage.limits[1].resets_at, Some(1_794_841_200.0));
        assert_eq!(usage.limits[1].label, None);
        assert_eq!(usage.limits[2].label.as_deref(), Some("Fable"));
    }

    #[test]
    fn non_200_is_http_error() {
        let usage = parse_usage("{}", 403);
        assert!(!usage.ok);
        assert_eq!(usage.error.as_deref(), Some("http-403"));
        assert!(usage.limits.is_empty());
    }

    #[test]
    fn non_json_body_is_not_json() {
        assert_eq!(
            parse_usage("<html>challenge</html>", 200).error.as_deref(),
            Some("not-json")
        );
        assert_eq!(parse_usage("[1, 2]", 200).error.as_deref(), Some("not-json"));
    }

    #[test]
    fn epoch_matches_iso_time() {
        // 2026-11-16T15:00:00Z
        assert_eq!(epoch("2026-11-16T15:00:00.054311+00:00"), Some(1_794_841_200.0));
        assert_eq!(epoch("2026-11-16T15:00:00+00:00"), Some(1_794_841_200.0));
        assert_eq!(epoch("not a date"), None);
    }

    #[test]
    fn encodes_org_segment() {
        assert_eq!(encode_segment("org-a_1"), "org-a_1");
        assert_eq!(encode_segment("a/b c"), "a%2Fb%20c");
    }

    #[test]
    fn parses_usage_cookies_shape() {
        let cookies = parse_cookies(
            r#"{"accounts": {
                "a": {"ok": true, "org": "org-a", "cookie": "sessionKey=A", "error": null},
                "b": {"ok": false, "org": null, "cookie": null, "error": "no-login"}
            }}"#,
        );
        assert_eq!(cookies.len(), 2);
        assert!(cookies["a"].ok);
        assert_eq!(cookies["a"].org.as_deref(), Some("org-a"));
        assert_eq!(cookies["b"].error.as_deref(), Some("no-login"));
        assert!(parse_cookies("ERROR: no").is_empty());
    }

    #[test]
    fn serializes_camel_case_resets_at() {
        let limit = LiveLimit {
            kind: "session".into(),
            percent: 42.0,
            resets_at: Some(1_794_841_200.0),
            label: None,
        };
        let json = serde_json::to_string(&limit).unwrap();
        assert!(json.contains("\"resetsAt\":1794841200.0"), "{json}");
        assert!(json.contains("\"label\":null"), "{json}");
    }
}
