//! Kotodama-style GitHub REST API resolver and downloader for private Tauri repositories.
//!
//! Queries `api.github.com/repos/<owner>/<repo>/releases/latest`, fetches `latest.json` and the
//! matching platform asset via GitHub's API asset URL with `Accept: application/octet-stream`,
//! manually strips `Authorization` on cross-host redirects to the file host, and enforces the same
//! Minisign + signed-version verification as `tauri-plugin-updater`.

use std::collections::HashMap;
use std::time::Duration;

use base64::Engine as _;
use minisign_verify::{PublicKey, Signature};
use reqwest::header::{ACCEPT, AUTHORIZATION, LOCATION, USER_AGENT};
use reqwest::{Client, StatusCode, redirect};
use semver::Version;
use serde::Deserialize;
use serde::de::DeserializeOwned;

use crate::channel::ReleaseList;
use crate::types::UpdaterErrorKind;

pub const DEFAULT_GITHUB_API_BASE: &str = "https://api.github.com";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(300);
const USER_AGENT_VALUE: &str = "Fuzen-Updater";

#[derive(Debug, Clone)]
pub struct PrivateReleaseCandidate {
    pub version: String,
    pub notes: Option<String>,
    pub pub_date: Option<String>,
    pub asset_api_url: String,
    pub signature: String,
    pub size_bytes: Option<u64>,
}

#[derive(Debug, Clone)]
pub struct PrivateApiError {
    pub kind: UpdaterErrorKind,
    pub message: String,
    pub detail: String,
}

impl PrivateApiError {
    fn new(kind: UpdaterErrorKind, message: impl Into<String>, detail: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
            detail: detail.into(),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GithubRelease {
    #[serde(default)]
    pub tag_name: String,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub prerelease: bool,
    assets: Vec<GithubAsset>,
}

impl GithubRelease {
    /// Its update file, without which no copy can update to it.
    pub fn manifest(&self) -> Option<&GithubAsset> {
        self.assets.iter().find(|asset| asset.name == "latest.json")
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GithubAsset {
    name: String,
    url: String,
    #[serde(default)]
    pub browser_download_url: String,
    #[serde(default)]
    size: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct LatestManifest {
    version: String,
    #[serde(default)]
    notes: Option<String>,
    #[serde(default)]
    pub_date: Option<String>,
    platforms: HashMap<String, ManifestPlatform>,
}

#[derive(Debug, Deserialize)]
struct ManifestPlatform {
    url: String,
    signature: String,
}

fn build_clients(timeout: Duration) -> Result<(Client, Client), PrivateApiError> {
    let no_redirect = Client::builder()
        .timeout(timeout)
        .redirect(redirect::Policy::none())
        .build()
        .map_err(|err| {
            PrivateApiError::new(
                UpdaterErrorKind::Other,
                "Couldn't prepare HTTP client.",
                err.to_string(),
            )
        })?;
    let clean = Client::builder().timeout(timeout).build().map_err(|err| {
        PrivateApiError::new(
            UpdaterErrorKind::Other,
            "Couldn't prepare HTTP client.",
            err.to_string(),
        )
    })?;
    Ok((no_redirect, clean))
}

fn map_status_error(status: StatusCode, rate_limit_remaining: Option<&str>) -> PrivateApiError {
    if status == StatusCode::UNAUTHORIZED {
        return PrivateApiError::new(
            UpdaterErrorKind::TokenRejected,
            "GitHub rejected the saved token.",
            format!("HTTP {status}"),
        );
    }
    if status == StatusCode::NOT_FOUND {
        return PrivateApiError::new(
            UpdaterErrorKind::TokenNoAccess,
            "The saved GitHub token can't access this repository or no release exists yet.",
            format!("HTTP {status}"),
        );
    }
    if status == StatusCode::TOO_MANY_REQUESTS
        || (status == StatusCode::FORBIDDEN && rate_limit_remaining == Some("0"))
    {
        return PrivateApiError::new(
            UpdaterErrorKind::RateLimited,
            "GitHub rate limit reached. Try again later.",
            format!("HTTP {status}"),
        );
    }
    PrivateApiError::new(
        UpdaterErrorKind::Other,
        "Couldn't reach GitHub Releases.",
        format!("HTTP {status}"),
    )
}

fn map_reqwest_error(err: reqwest::Error) -> PrivateApiError {
    let kind = if err.is_connect() || err.is_timeout() || err.is_request() {
        UpdaterErrorKind::Network
    } else {
        UpdaterErrorKind::Other
    };
    let msg = if kind == UpdaterErrorKind::Network {
        "Couldn't connect to GitHub. Check your connection and try again."
    } else {
        "Update request failed."
    };
    PrivateApiError::new(kind, msg, err.to_string())
}

fn is_redirect(status: StatusCode) -> bool {
    matches!(
        status,
        StatusCode::MOVED_PERMANENTLY
            | StatusCode::FOUND
            | StatusCode::SEE_OTHER
            | StatusCode::TEMPORARY_REDIRECT
            | StatusCode::PERMANENT_REDIRECT
    )
}

fn extract_asset_filename(url: &str) -> Option<&str> {
    let without_query = url.split(['?', '#']).next().unwrap_or(url);
    without_query
        .rsplit('/')
        .next()
        .filter(|name| !name.is_empty())
}

fn version_is_newer(candidate: &str, current: &str) -> Result<bool, PrivateApiError> {
    let c_clean = candidate.trim().trim_start_matches(['v', 'V']);
    let cur_clean = current.trim().trim_start_matches(['v', 'V']);
    let c_ver = Version::parse(c_clean).map_err(|err| {
        PrivateApiError::new(
            UpdaterErrorKind::Other,
            "The release manifest has an invalid version.",
            err.to_string(),
        )
    })?;
    let cur_ver = Version::parse(cur_clean).map_err(|err| {
        PrivateApiError::new(
            UpdaterErrorKind::Other,
            "The current app version is invalid.",
            err.to_string(),
        )
    })?;
    Ok(c_ver > cur_ver)
}

async fn fetch_asset_response(
    client_no_redirect: &Client,
    client_clean: &Client,
    asset_api_url: &str,
    token: &str,
) -> Result<reqwest::Response, PrivateApiError> {
    let first = client_no_redirect
        .get(asset_api_url)
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .header(ACCEPT, "application/octet-stream")
        .header(USER_AGENT, USER_AGENT_VALUE)
        .send()
        .await
        .map_err(map_reqwest_error)?;

    if is_redirect(first.status()) {
        let location = first
            .headers()
            .get(LOCATION)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| {
                PrivateApiError::new(
                    UpdaterErrorKind::Other,
                    "GitHub returned a redirect without a destination.",
                    format!("HTTP {}", first.status()),
                )
            })?
            .to_owned();
        // Follow the file-host redirect WITHOUT forwarding `Authorization`.
        let second = client_clean
            .get(&location)
            .header(USER_AGENT, USER_AGENT_VALUE)
            .send()
            .await
            .map_err(map_reqwest_error)?;
        if !second.status().is_success() {
            return Err(PrivateApiError::new(
                UpdaterErrorKind::Other,
                "Couldn't download the release file from GitHub.",
                format!("HTTP {}", second.status()),
            ));
        }
        return Ok(second);
    }

    if !first.status().is_success() {
        let remaining = first
            .headers()
            .get("x-ratelimit-remaining")
            .and_then(|v| v.to_str().ok());
        return Err(map_status_error(first.status(), remaining));
    }

    Ok(first)
}

async fn read_response_bytes(
    mut response: reqwest::Response,
    mut on_progress: impl FnMut(u64, Option<u64>),
) -> Result<Vec<u8>, PrivateApiError> {
    let total = response.content_length();
    let mut buffer = Vec::new();
    if let Some(len) = total
        && len <= 512 * 1024 * 1024
    {
        buffer.reserve(len as usize);
    }
    let mut received: u64 = 0;
    while let Some(chunk) = response.chunk().await.map_err(map_reqwest_error)? {
        buffer.extend_from_slice(&chunk);
        received = received.saturating_add(chunk.len() as u64);
        on_progress(received, total);
    }
    Ok(buffer)
}

fn require_token(token: Option<&str>) -> Result<&str, PrivateApiError> {
    token
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            PrivateApiError::new(
                UpdaterErrorKind::TokenMissing,
                "A GitHub token is required to check this private repository for updates.",
                "No GitHub token saved.",
            )
        })
}

async fn get_from_api<T: DeserializeOwned>(
    client: &Client,
    url: &str,
    token: Option<&str>,
) -> Result<T, PrivateApiError> {
    let mut request = client
        .get(url)
        .header(ACCEPT, "application/vnd.github+json")
        .header(USER_AGENT, USER_AGENT_VALUE);
    if let Some(token) = token {
        request = request.header(AUTHORIZATION, format!("Bearer {token}"));
    }
    let response = request.send().await.map_err(map_reqwest_error)?;
    if !response.status().is_success() {
        let remaining = response
            .headers()
            .get("x-ratelimit-remaining")
            .and_then(|v| v.to_str().ok());
        return Err(map_status_error(response.status(), remaining));
    }
    response.json().await.map_err(|err| {
        PrivateApiError::new(
            UpdaterErrorKind::Other,
            "Couldn't read the GitHub release metadata.",
            err.to_string(),
        )
    })
}

/// Lists a repository's newest releases, betas included. A public repository needs no token.
pub async fn list_releases(
    list: &ReleaseList,
    token: Option<&str>,
) -> Result<Vec<GithubRelease>, PrivateApiError> {
    let (_, client) = build_clients(REQUEST_TIMEOUT)?;
    let url = format!(
        "{}/repos/{}/releases?per_page=30",
        list.api_base.trim_end_matches('/'),
        list.repo
    );
    get_from_api(&client, &url, token).await
}

/// Checks GitHub's REST API for the latest release of a private repository.
#[allow(clippy::too_many_arguments)]
pub async fn check_private_release(
    api_base: &str,
    repo: &str,
    token: Option<&str>,
    target: &str,
    current_version: &str,
    require_signed_version: bool,
    bypass_version_check: bool,
) -> Result<Option<PrivateReleaseCandidate>, PrivateApiError> {
    let token = require_token(token)?;
    let (_, client) = build_clients(REQUEST_TIMEOUT)?;
    let release_url = format!(
        "{}/repos/{}/releases/latest",
        api_base.trim_end_matches('/'),
        repo.trim_matches('/')
    );
    let release: GithubRelease = get_from_api(&client, &release_url, Some(token)).await?;
    check_listed_release(
        &release,
        Some(token),
        target,
        current_version,
        require_signed_version,
        bypass_version_check,
    )
    .await
}

/// Reads the update file of `release`, one of a private repository's.
pub async fn check_listed_release(
    release: &GithubRelease,
    token: Option<&str>,
    target: &str,
    current_version: &str,
    require_signed_version: bool,
    bypass_version_check: bool,
) -> Result<Option<PrivateReleaseCandidate>, PrivateApiError> {
    let token = require_token(token)?;
    let (client_no_redirect, client_clean) = build_clients(REQUEST_TIMEOUT)?;
    let manifest_asset = release.manifest().ok_or_else(|| {
        PrivateApiError::new(
            UpdaterErrorKind::Other,
            "The latest GitHub release is missing latest.json.",
            "Asset 'latest.json' not found.",
        )
    })?;

    let manifest_resp = fetch_asset_response(
        &client_no_redirect,
        &client_clean,
        &manifest_asset.url,
        token,
    )
    .await?;
    let manifest_bytes = read_response_bytes(manifest_resp, |_, _| {}).await?;
    let manifest: LatestManifest = serde_json::from_slice(&manifest_bytes).map_err(|err| {
        PrivateApiError::new(
            UpdaterErrorKind::Other,
            "Couldn't parse latest.json from the release.",
            err.to_string(),
        )
    })?;

    if !bypass_version_check && !version_is_newer(&manifest.version, current_version)? {
        return Ok(None);
    }

    let platform = manifest.platforms.get(target).ok_or_else(|| {
        PrivateApiError::new(
            UpdaterErrorKind::Other,
            format!("The latest release doesn't include a build for {target}."),
            format!("Target '{target}' missing from latest.json."),
        )
    })?;

    if require_signed_version && platform.signature.trim().is_empty() {
        return Err(PrivateApiError::new(
            UpdaterErrorKind::Other,
            "The update manifest is missing a signature.",
            "Platform signature is empty.",
        ));
    }

    let expected_filename = extract_asset_filename(&platform.url);
    let target_asset = release
        .assets
        .iter()
        .find(|asset| {
            asset.url == platform.url
                || (!asset.browser_download_url.is_empty()
                    && asset.browser_download_url == platform.url)
                || expected_filename.is_some_and(|name| asset.name == name)
        })
        .ok_or_else(|| {
            PrivateApiError::new(
                UpdaterErrorKind::Other,
                "The update file referenced by latest.json wasn't found in the release.",
                format!("Missing asset for '{}'.", platform.url),
            )
        })?;

    Ok(Some(PrivateReleaseCandidate {
        version: manifest
            .version
            .trim()
            .trim_start_matches(['v', 'V'])
            .to_owned(),
        notes: manifest.notes,
        pub_date: manifest.pub_date,
        asset_api_url: target_asset.url.clone(),
        signature: platform.signature.clone(),
        size_bytes: target_asset.size,
    }))
}

/// Downloads a private release asset and verifies its Minisign signature and signed version.
pub async fn download_and_verify_private_asset(
    candidate: &PrivateReleaseCandidate,
    token: Option<&str>,
    pubkey_b64: &str,
    require_signed_version: bool,
    on_progress: impl FnMut(u64, Option<u64>),
) -> Result<Vec<u8>, PrivateApiError> {
    let token = token
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            PrivateApiError::new(
                UpdaterErrorKind::TokenMissing,
                "A GitHub token is required to download this update.",
                "No GitHub token saved.",
            )
        })?;
    let (client_no_redirect, client_clean) = build_clients(DOWNLOAD_TIMEOUT)?;
    let response = fetch_asset_response(
        &client_no_redirect,
        &client_clean,
        &candidate.asset_api_url,
        token,
    )
    .await?;
    let bytes = read_response_bytes(response, on_progress).await?;
    verify_minisign_signature(
        &bytes,
        &candidate.signature,
        pubkey_b64,
        &candidate.version,
        require_signed_version,
    )?;
    Ok(bytes)
}

fn decode_maybe_base64(input: &str, label: &str) -> Result<String, PrivateApiError> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(PrivateApiError::new(
            UpdaterErrorKind::Other,
            format!("The updater {label} is missing."),
            format!("Empty {label}."),
        ));
    }
    if trimmed.starts_with("untrusted comment:") {
        return Ok(trimmed.to_owned());
    }
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(trimmed)
        .map_err(|err| {
            PrivateApiError::new(
                UpdaterErrorKind::Other,
                format!("The updater {label} could not be decoded."),
                err.to_string(),
            )
        })?;
    String::from_utf8(decoded).map_err(|err| {
        PrivateApiError::new(
            UpdaterErrorKind::Other,
            format!("The updater {label} is not valid UTF-8."),
            err.to_string(),
        )
    })
}

fn signed_version_from_comment(trusted_comment: &str) -> Option<&str> {
    trusted_comment
        .split('\t')
        .find_map(|field| field.strip_prefix("version:"))
}

/// Verifies a Tauri/Minisign signature and optional `version:` binding in the trusted comment.
pub fn verify_minisign_signature(
    data: &[u8],
    signature_input: &str,
    pubkey_input: &str,
    announced_version: &str,
    require_signed_version: bool,
) -> Result<(), PrivateApiError> {
    let pubkey_text = decode_maybe_base64(pubkey_input, "public key")?;
    let signature_text = decode_maybe_base64(signature_input, "signature")?;
    let public_key = PublicKey::decode(&pubkey_text).map_err(|err| {
        PrivateApiError::new(
            UpdaterErrorKind::Other,
            "The updater public key is invalid.",
            err.to_string(),
        )
    })?;
    let signature = Signature::decode(&signature_text).map_err(|err| {
        PrivateApiError::new(
            UpdaterErrorKind::Other,
            "The update signature is invalid.",
            err.to_string(),
        )
    })?;

    public_key.verify(data, &signature, true).map_err(|err| {
        PrivateApiError::new(
            UpdaterErrorKind::Other,
            "The downloaded update failed signature verification.",
            err.to_string(),
        )
    })?;

    let signed_version = signed_version_from_comment(signature.trusted_comment());
    match signed_version {
        None if require_signed_version => Err(PrivateApiError::new(
            UpdaterErrorKind::Other,
            "The update signature does not bind a version number.",
            "Missing version: field in trusted comment.",
        )),
        None => Ok(()),
        Some(signed) => {
            let s_clean = signed.trim().trim_start_matches(['v', 'V']);
            let a_clean = announced_version.trim().trim_start_matches(['v', 'V']);
            let matches = match (Version::parse(s_clean), Version::parse(a_clean)) {
                (Ok(sv), Ok(av)) => sv == av,
                _ => s_clean == a_clean,
            };
            if matches {
                Ok(())
            } else {
                Err(PrivateApiError::new(
                    UpdaterErrorKind::Other,
                    "The update signature version does not match the release manifest.",
                    format!("Signed version {signed} != announced version {announced_version}."),
                ))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn read_request_raw(stream: &mut tokio::net::TcpStream) -> String {
        let mut buf = vec![0u8; 4096];
        let mut collected = Vec::new();
        loop {
            let n = stream.read(&mut buf).await.unwrap();
            if n == 0 {
                break;
            }
            collected.extend_from_slice(&buf[..n]);
            if collected.windows(4).any(|w| w == b"\r\n\r\n") {
                break;
            }
        }
        String::from_utf8_lossy(&collected).into_owned()
    }

    async fn spawn_mock_server(
        handler: impl Fn(String) -> (u16, Vec<(String, String)>, Vec<u8>) + Send + Sync + 'static,
    ) -> (String, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let requests = Arc::new(Mutex::new(Vec::new()));
        let req_clone = Arc::clone(&requests);
        let handler = Arc::new(handler);

        tokio::spawn(async move {
            loop {
                let Ok((mut stream, _)) = listener.accept().await else {
                    break;
                };
                let req_clone = Arc::clone(&req_clone);
                let handler = Arc::clone(&handler);
                tokio::spawn(async move {
                    let raw = read_request_raw(&mut stream).await;
                    req_clone.lock().unwrap().push(raw.clone());
                    let (status, headers, body) = handler(raw);
                    let reason = match status {
                        200 => "OK",
                        302 => "Found",
                        401 => "Unauthorized",
                        403 => "Forbidden",
                        404 => "Not Found",
                        429 => "Too Many Requests",
                        _ => "Error",
                    };
                    let mut head = format!(
                        "HTTP/1.1 {status} {reason}\r\nContent-Length: {}\r\nConnection: close\r\n",
                        body.len()
                    );
                    for (k, v) in headers {
                        head.push_str(&format!("{k}: {v}\r\n"));
                    }
                    head.push_str("\r\n");
                    let _ = stream.write_all(head.as_bytes()).await;
                    let _ = stream.write_all(&body).await;
                });
            }
        });
        (format!("http://{addr}"), requests)
    }

    #[tokio::test]
    async fn missing_token_reports_token_missing() {
        let err = check_private_release(
            "http://127.0.0.1:1",
            "Fuzen777/Fuzen-Demo",
            None,
            "windows-x86_64-portable",
            "0.1.0",
            true,
            false,
        )
        .await
        .unwrap_err();
        assert_eq!(err.kind, UpdaterErrorKind::TokenMissing);
    }

    #[tokio::test]
    async fn status_codes_map_to_expected_error_kinds() {
        for (status, expected, extra_headers) in [
            (401, UpdaterErrorKind::TokenRejected, vec![]),
            (404, UpdaterErrorKind::TokenNoAccess, vec![]),
            (429, UpdaterErrorKind::RateLimited, vec![]),
            (
                403,
                UpdaterErrorKind::RateLimited,
                vec![("x-ratelimit-remaining".to_owned(), "0".to_owned())],
            ),
        ] {
            let (base, _) =
                spawn_mock_server(move |_| (status, extra_headers.clone(), vec![])).await;
            let err = check_private_release(
                &base,
                "Fuzen777/Fuzen-Demo",
                Some("ghp_test"),
                "windows-x86_64-portable",
                "0.1.0",
                true,
                false,
            )
            .await
            .unwrap_err();
            assert_eq!(err.kind, expected, "status {status}");
        }
    }

    #[tokio::test]
    async fn redirect_strips_authorization_header_before_hitting_file_host() {
        let (file_base, file_reqs) =
            spawn_mock_server(|_| (200, vec![], b"zip-payload-bytes".to_vec())).await;
        let file_url = format!("{file_base}/signed-asset.zip");

        let api_base_ref = Arc::new(Mutex::new(String::new()));
        let api_base_slot = Arc::clone(&api_base_ref);
        let (api_base, api_reqs) = spawn_mock_server(move |raw| {
            let base = api_base_slot.lock().unwrap().clone();
            let first_line = raw.lines().next().unwrap_or("");
            if first_line.starts_with("GET /repos/Fuzen777/Fuzen-Demo/releases/latest") {
                let body = serde_json::json!({
                    "assets": [
                        { "name": "latest.json", "url": format!("{base}/releases/assets/1"), "size": 256 },
                        { "name": "Fuzen-Demo-0.2.0-portable.zip", "url": format!("{base}/releases/assets/2"), "size": 17 }
                    ]
                })
                .to_string();
                return (
                    200,
                    vec![("Content-Type".to_owned(), "application/json".to_owned())],
                    body.into_bytes(),
                );
            }
            if first_line.starts_with("GET /releases/assets/1") {
                let manifest = serde_json::json!({
                    "version": "0.2.0",
                    "notes": "### Features\n\n- **Test** - Private update.",
                    "platforms": {
                        "windows-x86_64-portable": {
                            "url": "https://example.invalid/Fuzen-Demo-0.2.0-portable.zip",
                            "signature": "ZHVtbXk="
                        }
                    }
                })
                .to_string();
                return (
                    200,
                    vec![(
                        "Content-Type".to_owned(),
                        "application/octet-stream".to_owned(),
                    )],
                    manifest.into_bytes(),
                );
            }
            if first_line.starts_with("GET /releases/assets/2") {
                return (
                    302,
                    vec![("Location".to_owned(), file_url.clone())],
                    vec![],
                );
            }
            (404, vec![], vec![])
        })
        .await;
        *api_base_ref.lock().unwrap() = api_base.clone();

        let candidate = check_private_release(
            &api_base,
            "Fuzen777/Fuzen-Demo",
            Some("ghp_secret_123"),
            "windows-x86_64-portable",
            "0.1.0",
            true,
            false,
        )
        .await
        .expect("check should succeed")
        .expect("should find v0.2.0");
        assert_eq!(candidate.version, "0.2.0");

        let (no_redirect, clean) = build_clients(REQUEST_TIMEOUT).unwrap();
        let resp = fetch_asset_response(
            &no_redirect,
            &clean,
            &candidate.asset_api_url,
            "ghp_secret_123",
        )
        .await
        .unwrap();
        let downloaded = read_response_bytes(resp, |_, _| {}).await.unwrap();
        assert_eq!(downloaded, b"zip-payload-bytes");

        let api_seen = api_reqs.lock().unwrap().clone();
        assert!(
            api_seen.iter().all(|req| req
                .to_ascii_lowercase()
                .contains("authorization: bearer ghp_secret_123")),
            "API requests must include Bearer token"
        );
        let file_seen = file_reqs.lock().unwrap().clone();
        assert_eq!(file_seen.len(), 1);
        assert!(
            !file_seen[0].to_ascii_lowercase().contains("authorization:"),
            "Redirected file-host request must NOT carry Authorization header"
        );
    }

    #[tokio::test]
    async fn releases_are_listed_with_and_without_a_token() {
        let (base, requests) = spawn_mock_server(|raw| {
            if !raw.starts_with("GET /repos/me/app/releases?per_page=") {
                return (404, vec![], vec![]);
            }
            let body = serde_json::json!([{
                "tag_name": "v0.5.0-beta.1",
                "prerelease": true,
                "draft": false,
                "assets": [{ "name": "latest.json", "url": "a", "browser_download_url": "b" }]
            }]);
            (200, vec![], body.to_string().into_bytes())
        })
        .await;
        let list = ReleaseList {
            api_base: base,
            repo: "me/app".to_owned(),
        };
        for token in [None, Some("secret")] {
            let releases = list_releases(&list, token).await.unwrap();
            assert_eq!(releases.len(), 1);
            assert!(releases[0].prerelease);
            assert_eq!(releases[0].manifest().unwrap().browser_download_url, "b");
        }
        let seen = requests.lock().unwrap();
        assert!(!seen[0].to_ascii_lowercase().contains("authorization"));
        assert!(
            seen[1]
                .to_ascii_lowercase()
                .contains("authorization: bearer secret")
        );
    }

    #[test]
    fn minisign_verification_accepts_valid_and_rejects_tampered() {
        // Real valid Minisign Ed25519 prehashed test vector from minisign-verify 0.3.2 (message = b"test").
        let real_pk = "RWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3";
        let real_pk_wrapped = base64::engine::general_purpose::STANDARD.encode(format!(
            "untrusted comment: minisign public key: F7A74C16B1E9F41D\n{real_pk}\n"
        ));
        let real_sig_wrapped = base64::engine::general_purpose::STANDARD.encode(
            "untrusted comment: signature from minisign secret key\n\
RUQf6LRCGA9i559r3g7V1qNyJDApGip8MfqcadIgT9CuhV3EMhHoN1mGTkUidF/z7SrlQgXdy8ofjb7bNJJylDOocrCo8KLzZwo=\n\
trusted comment: timestamp:1556193335\tfile:test\n\
y/rUw2y8/hOUYjZU71eHp/Wo1KZ40fGy2VJEDl34XMJM+TX48Ss/17u3IvIfbVR1FkZZSNCisQbuQY+bHwhEBg==",
        );

        assert!(
            verify_minisign_signature(b"test", &real_sig_wrapped, &real_pk_wrapped, "0.2.0", false)
                .is_ok(),
            "Valid Minisign signature must verify"
        );
        assert!(
            verify_minisign_signature(b"test", &real_sig_wrapped, &real_pk_wrapped, "0.2.0", true)
                .is_err(),
            "Missing version: field must fail when require_signed_version is true"
        );
        assert!(
            verify_minisign_signature(b"Test", &real_sig_wrapped, &real_pk_wrapped, "0.2.0", false)
                .is_err(),
            "Tampered payload must fail signature verification"
        );
    }
}
