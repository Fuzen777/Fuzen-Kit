//! The Stable or Beta choice of an app that opts in, and the releases each one is offered.

use std::fs;
use std::path::Path;

use semver::Version;
use serde::{Deserialize, Serialize};

use crate::github_private::{DEFAULT_GITHUB_API_BASE, GithubRelease};
use crate::types::UpdaterError;

const CHANNEL_FILE: &str = "channel.json";

/// Which versions this copy is offered.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdateChannel {
    /// Finished versions only.
    #[default]
    Stable,
    /// Betas, and finished versions as soon as they are newer.
    Beta,
}

#[derive(Serialize, Deserialize)]
struct SavedChannel {
    channel: UpdateChannel,
}

fn parse(version: &str) -> Option<Version> {
    Version::parse(version.trim().trim_start_matches(['v', 'V'])).ok()
}

/// Whether `version` comes before its stable version, as `0.5.0-beta.1` does before `0.5.0`.
pub fn is_beta_version(version: &str) -> bool {
    parse(version).is_some_and(|version| !version.pre.is_empty())
}

/// The choice belongs to this copy, so it is kept beside its updates and not in the app's own settings, which may be
/// synced or restored. A copy that already runs a beta starts on Beta.
pub fn read_channel(updates_dir: &Path, current_version: &str) -> UpdateChannel {
    let saved = fs::read(updates_dir.join(CHANNEL_FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<SavedChannel>(&bytes).ok());
    match saved {
        Some(saved) => saved.channel,
        None if is_beta_version(current_version) => UpdateChannel::Beta,
        None => UpdateChannel::Stable,
    }
}

pub fn write_channel(updates_dir: &Path, channel: UpdateChannel) -> Result<(), UpdaterError> {
    fs::create_dir_all(updates_dir)?;
    let json = serde_json::to_vec_pretty(&SavedChannel { channel })
        .map_err(|error| UpdaterError::Other(error.to_string()))?;
    fs::write(updates_dir.join(CHANNEL_FILE), json)?;
    Ok(())
}

/// Where a repository's releases are listed, found from the address of its latest `latest.json`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReleaseList {
    pub api_base: String,
    pub repo: String,
}

impl ReleaseList {
    /// `https://github.com/<owner>/<repo>/releases/latest/download/latest.json` is listed by GitHub's API. Another
    /// host is a rehearsal feed, which lists its releases under `/api`.
    pub fn from_endpoint(endpoint: &str) -> Option<Self> {
        let url = reqwest::Url::parse(endpoint).ok()?;
        let mut path = url.path_segments()?;
        let repo = format!("{}/{}", path.next()?, path.next()?);
        if path.next() != Some("releases") {
            return None;
        }
        let api_base = if url.host_str() == Some("github.com") {
            DEFAULT_GITHUB_API_BASE.to_owned()
        } else {
            format!("{}/api", url.origin().ascii_serialization())
        };
        Some(Self { api_base, repo })
    }
}

/// The highest release a copy can update from. Without `with_betas`, only finished versions count.
pub fn highest_release(
    releases: &[GithubRelease],
    with_betas: bool,
) -> Option<(Version, &GithubRelease)> {
    releases
        .iter()
        .filter(|release| !release.draft && release.manifest().is_some())
        .filter_map(|release| Some((parse(&release.tag_name)?, release)))
        .filter(|(version, release)| {
            if version.pre.is_empty() {
                // A pre-release without a beta number is a test build, such as Fuzen-Kit's patches.
                !release.prerelease
            } else {
                with_betas
            }
        })
        .max_by(|(left, _), (right, _)| left.cmp(right))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn releases() -> Vec<GithubRelease> {
        serde_json::from_value(serde_json::json!([
            { "tag_name": "v0.5.0-beta.9", "prerelease": true, "assets": [{ "name": "latest.json", "url": "9" }] },
            { "tag_name": "v0.5.0-beta.10", "prerelease": true, "assets": [{ "name": "latest.json", "url": "10" }] },
            { "tag_name": "v0.5.0-beta.11", "prerelease": true, "assets": [] },
            { "tag_name": "v0.6.0-beta.1", "prerelease": true, "draft": true, "assets": [{ "name": "latest.json", "url": "d" }] },
            { "tag_name": "v0.4.7", "prerelease": true, "assets": [{ "name": "latest.json", "url": "t" }] },
            { "tag_name": "v0.4.0", "assets": [{ "name": "latest.json", "url": "4" }] },
            { "tag_name": "nightly", "assets": [{ "name": "latest.json", "url": "n" }] }
        ]))
        .unwrap()
    }

    #[test]
    fn each_channel_gets_its_highest_release() {
        let mut list = releases();
        let highest = |list: &[GithubRelease], with_betas| {
            highest_release(list, with_betas).map(|(version, _)| version.to_string())
        };
        assert_eq!(highest(&list, true).as_deref(), Some("0.5.0-beta.10"));
        assert_eq!(highest(&list, false).as_deref(), Some("0.4.0"));
        list.extend(
            serde_json::from_value::<Vec<GithubRelease>>(serde_json::json!([
                { "tag_name": "v0.5.0", "assets": [{ "name": "latest.json", "url": "5" }] }
            ]))
            .unwrap(),
        );
        assert_eq!(highest(&list, true).as_deref(), Some("0.5.0"));
    }

    #[test]
    fn a_copy_remembers_its_channel() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read_channel(dir.path(), "0.4.0"), UpdateChannel::Stable);
        assert_eq!(
            read_channel(dir.path(), "0.5.0-beta.1"),
            UpdateChannel::Beta
        );
        write_channel(dir.path(), UpdateChannel::Stable).unwrap();
        assert_eq!(
            read_channel(dir.path(), "0.5.0-beta.1"),
            UpdateChannel::Stable
        );
    }

    #[test]
    fn finds_where_releases_are_listed() {
        let github = ReleaseList::from_endpoint(
            "https://github.com/Fuzen777/Hodoku/releases/latest/download/latest.json",
        )
        .unwrap();
        assert_eq!(
            (github.api_base.as_str(), github.repo.as_str()),
            (DEFAULT_GITHUB_API_BASE, "Fuzen777/Hodoku")
        );
        let local = ReleaseList::from_endpoint(
            "http://127.0.0.1:5190/test/app/releases/latest/download/latest.json",
        )
        .unwrap();
        assert_eq!(local.api_base, "http://127.0.0.1:5190/api");
        assert_eq!(
            ReleaseList::from_endpoint("https://example.com/latest.json"),
            None
        );
    }
}
