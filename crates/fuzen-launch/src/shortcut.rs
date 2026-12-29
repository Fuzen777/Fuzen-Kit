//! Shared pure-Rust global keyboard shortcut model and validation helpers.
//!
//! Used by Windows desktop apps (Shirei, Tsundoku, etc.) so modifier rules,
//! allowed virtual keys, and AltGr refusal live in one place while each app
//! keeps its thin Tauri/OS registration call.

use std::fmt;

use serde::{Deserialize, Serialize};

pub const VK_SPACE: u8 = 32;
pub const VK_0: u8 = 48;
pub const VK_9: u8 = 57;
pub const VK_A: u8 = 65;
pub const VK_Z: u8 = 90;
pub const VK_F1: u8 = 112;
pub const VK_F12: u8 = 123;

/// A global shortcut: modifiers plus one key identified by its Windows virtual key code.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Shortcut {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub win: bool,
    /// Windows virtual key: A–Z (65–90), 0–9 (48–57), F1–F12 (112–123), or Space (32).
    pub key_code: u8,
}

/// Supported ending keys for a global shortcut.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ShortcutKey {
    /// A–Z, where `0` is `A`.
    Letter(u8),
    /// 0–9.
    Digit(u8),
    /// F1–F12, where `1` is `F1`.
    Function(u8),
    Space,
}

/// Why a global shortcut cannot be used. Apps map each variant to user-facing copy.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ShortcutError {
    /// Not a letter, digit, F1–F12, or Space.
    #[error("that key can't be a shortcut")]
    UnsupportedKey,
    /// Letter, digit, or Space without Ctrl, Alt, or Win (Shift alone still types characters).
    #[error("the shortcut needs Ctrl, Alt or Win")]
    NeedsModifier,
    /// Ctrl+Alt acts as AltGr on European and split layouts (e.g. BÉPO).
    #[error("Ctrl+Alt is AltGr")]
    AltGr,
    /// Windows refused registration because another app holds it.
    #[error("another app holds the shortcut")]
    Taken,
    /// Another shortcut inside the same app already uses these keys.
    #[error("another of the app's shortcuts has these keys")]
    UsedHere,
    #[error("{detail}")]
    NotSaved { detail: String },
}

impl Shortcut {
    pub const fn new(ctrl: bool, alt: bool, shift: bool, win: bool, key_code: u8) -> Self {
        Self {
            ctrl,
            alt,
            shift,
            win,
            key_code,
        }
    }

    /// Maps `key_code` to a supported [`ShortcutKey`], or `None` if unsupported.
    pub const fn key(&self) -> Option<ShortcutKey> {
        match self.key_code {
            VK_SPACE => Some(ShortcutKey::Space),
            VK_0..=VK_9 => Some(ShortcutKey::Digit(self.key_code - VK_0)),
            VK_A..=VK_Z => Some(ShortcutKey::Letter(self.key_code - VK_A)),
            VK_F1..=VK_F12 => Some(ShortcutKey::Function(self.key_code - VK_F1 + 1)),
            _ => None,
        }
    }

    /// Validates that the shortcut uses a supported key, is not `Ctrl+Alt` (`AltGr`),
    /// and includes `Ctrl`, `Alt`, or `Win` unless it is a function key (`F1–F12`).
    pub const fn check(&self) -> Result<ShortcutKey, ShortcutError> {
        let Some(key) = self.key() else {
            return Err(ShortcutError::UnsupportedKey);
        };
        if self.ctrl && self.alt {
            return Err(ShortcutError::AltGr);
        }
        let types_character = !matches!(key, ShortcutKey::Function(_));
        if types_character && !(self.ctrl || self.alt || self.win) {
            return Err(ShortcutError::NeedsModifier);
        }
        Ok(key)
    }

    /// Runs [`Self::check`] and rejects collisions against any other shortcut in `others`.
    pub fn check_unique(
        &self,
        others: impl IntoIterator<Item = Shortcut>,
    ) -> Result<ShortcutKey, ShortcutError> {
        let key = self.check()?;
        if others.into_iter().any(|other| other == *self) {
            return Err(ShortcutError::UsedHere);
        }
        Ok(key)
    }

    /// Formats the shortcut as ordered key labels (e.g. `["Ctrl", "Shift", "K"]`).
    pub fn format_keys(&self) -> Vec<String> {
        let mut keys = Vec::with_capacity(5);
        if self.ctrl {
            keys.push("Ctrl".to_owned());
        }
        if self.alt {
            keys.push("Alt".to_owned());
        }
        if self.shift {
            keys.push("Shift".to_owned());
        }
        if self.win {
            keys.push("Win".to_owned());
        }
        let main = match self.key() {
            Some(ShortcutKey::Space) => "Space".to_owned(),
            Some(ShortcutKey::Digit(d)) => ((b'0' + d) as char).to_string(),
            Some(ShortcutKey::Letter(l)) => ((b'A' + l) as char).to_string(),
            Some(ShortcutKey::Function(n)) => format!("F{n}"),
            None => format!("Key{}", self.key_code),
        };
        keys.push(main);
        keys
    }
}

impl fmt::Display for Shortcut {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.format_keys().join("+"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_supported_keys_and_modifiers() {
        assert_eq!(
            Shortcut::new(true, false, true, false, VK_A).check(),
            Ok(ShortcutKey::Letter(0))
        );
        assert_eq!(
            Shortcut::new(false, true, false, false, VK_0 + 5).check(),
            Ok(ShortcutKey::Digit(5))
        );
        assert_eq!(
            Shortcut::new(false, false, false, true, VK_SPACE).check(),
            Ok(ShortcutKey::Space)
        );
        // Unmodified function keys are allowed.
        assert_eq!(
            Shortcut::new(false, false, false, false, VK_F1 + 8).check(),
            Ok(ShortcutKey::Function(9))
        );
    }

    #[test]
    fn rejects_unsupported_keys_altgr_and_shift_only() {
        assert_eq!(
            Shortcut::new(true, false, false, false, 13).check(),
            Err(ShortcutError::UnsupportedKey)
        );
        assert_eq!(
            Shortcut::new(true, true, false, false, VK_A).check(),
            Err(ShortcutError::AltGr)
        );
        assert_eq!(
            Shortcut::new(false, false, false, false, VK_A).check(),
            Err(ShortcutError::NeedsModifier)
        );
        assert_eq!(
            Shortcut::new(false, false, true, false, VK_A).check(),
            Err(ShortcutError::NeedsModifier)
        );
        assert_eq!(
            Shortcut::new(false, false, true, false, VK_SPACE).check(),
            Err(ShortcutError::NeedsModifier)
        );
    }

    #[test]
    fn checks_uniqueness_against_other_shortcuts() {
        let taken = Shortcut::new(true, false, true, false, b'K');
        let same = Shortcut::new(true, false, true, false, b'K');
        let different = Shortcut::new(true, false, false, false, b'K');
        assert_eq!(same.check_unique([taken]), Err(ShortcutError::UsedHere));
        assert_eq!(
            different.check_unique([taken]),
            Ok(ShortcutKey::Letter(b'K' - b'A'))
        );
    }

    #[test]
    fn formats_and_serializes_in_camel_case() {
        let s = Shortcut::new(true, false, true, false, b'K');
        assert_eq!(s.to_string(), "Ctrl+Shift+K");
        assert_eq!(
            Shortcut::new(false, false, false, false, VK_F1 + 8).to_string(),
            "F9"
        );
        assert_eq!(
            Shortcut::new(false, false, false, true, VK_SPACE).to_string(),
            "Win+Space"
        );

        let json = serde_json::to_string(&s).unwrap();
        assert_eq!(
            json,
            r#"{"ctrl":true,"alt":false,"shift":true,"win":false,"keyCode":75}"#
        );
        assert_eq!(serde_json::from_str::<Shortcut>(&json).unwrap(), s);

        let err_json = serde_json::to_string(&ShortcutError::NotSaved {
            detail: "disk full".into(),
        })
        .unwrap();
        assert_eq!(err_json, r#"{"kind":"notSaved","detail":"disk full"}"#);
    }
}
