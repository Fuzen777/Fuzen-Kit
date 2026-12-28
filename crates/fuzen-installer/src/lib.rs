//! Custom Windows installer, uninstaller and packager for Fuzen apps (`APPS-034`).
//!
//! `fuzen-pack` appends an app's files to `fuzen-setup.exe`. The result installs, upgrades, repairs or extracts the app,
//! and leaves the same program without the files as the app's `uninstall.exe`.

pub mod cli;
pub mod manifest;
pub mod payload;

#[cfg(windows)]
pub mod data;
#[cfg(windows)]
pub mod elevate;
#[cfg(windows)]
pub mod engine;
#[cfg(windows)]
pub mod existing;
#[cfg(windows)]
pub mod pack;
#[cfg(windows)]
pub mod places;
#[cfg(windows)]
pub mod processes;
#[cfg(windows)]
pub mod registry;
#[cfg(windows)]
pub mod run;
#[cfg(windows)]
pub mod shortcut;
#[cfg(windows)]
pub mod ui;
#[cfg(windows)]
pub mod webview;

use thiserror::Error;

/// Why a setup step failed: a sentence for the user, and the technical cause.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("{message}")]
pub struct SetupError {
    pub message: String,
    pub detail: Option<String>,
}

impl SetupError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            detail: None,
        }
    }

    pub fn with_detail(message: impl Into<String>, detail: impl ToString) -> Self {
        Self {
            message: message.into(),
            detail: Some(detail.to_string()),
        }
    }

    /// One line for logs and silent runs.
    pub fn full_text(&self) -> String {
        match &self.detail {
            Some(detail) => format!("{} ({detail})", self.message),
            None => self.message.clone(),
        }
    }
}

pub type SetupResult<T> = Result<T, SetupError>;
