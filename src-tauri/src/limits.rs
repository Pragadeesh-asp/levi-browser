//! Usage-limit signals for Command Center.
//!
//! Every 30 seconds, open tabs on claude.ai (and no other site) are asked for one short
//! on-page notice that reads like a usage limit. Conversation text, the composer and code
//! are skipped, nothing else on the page is read, and nothing leaves this computer: a hit
//! is written to `%LOCALAPPDATA%\LEVI\ecosystem\usage-limits.json`, where Command Center
//! shows it as a suggestion for the user to confirm. The page layout is Claude's and can
//! change, so a missed or false notice is possible; nothing is ever recorded from it alone.

use serde::Serialize;
use std::{
    collections::BTreeMap,
    fs,
    path::Path,
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

pub const SIGNALS_FILE: &str = "usage-limits.json";
pub const POLL: Duration = Duration::from_secs(30);
const MAX_MESSAGE: usize = 200;

/// Returns the text of the first matching notice, or "". Runs in the page, read-only.
pub const PROBE: &str = r#"(() => {
  const skip = '[data-testid*="message"],[data-testid*="conversation-turn"],[class*="font-claude"],[class*="font-user"],[contenteditable],textarea,input,pre,code,script,style,nav';
  const looks = /\blimit\b/i, state = /(reached|\bhit\b|out of|resets?\b|exceeded)/i;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(), i = 0; n && i < 20000; n = walker.nextNode(), i++) {
    const own = n.nodeValue.trim();
    if (own.length < 8 || own.length > 200 || !looks.test(own)) continue;
    const el = n.parentElement;
    if (!el || el.closest(skip) || !el.getClientRects().length) continue;
    const around = (el.parentElement?.innerText || own).replace(/\s+/g, ' ').trim();
    const text = around.length <= 200 ? around : own;
    if (state.test(text)) return text;
  }
  return '';
})()"#;

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Signal {
    pub space_id: String,
    pub space_name: String,
    pub message: String,
    pub seen_at_unix: u64,
}

#[derive(Default)]
pub struct LimitSignals(Mutex<BTreeMap<String, Signal>>);

pub fn watched(url: &str) -> bool {
    url::Url::parse(url).is_ok_and(|u| u.scheme() == "https" && u.host_str() == Some("claude.ai"))
}

/// The page's answer is JSON text from an untrusted page: check it again here.
pub fn parse_answer(json: &str) -> Option<String> {
    let text: String = serde_json::from_str(json).ok()?;
    let text: String = text
        .chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .trim()
        .to_owned();
    let lower = text.to_lowercase();
    let states = ["reached", "hit", "out of", "reset", "exceeded"];
    (!text.is_empty()
        && text.chars().count() <= MAX_MESSAGE
        && lower.contains("limit")
        && states.iter().any(|s| lower.contains(s)))
    .then_some(text)
}

impl LimitSignals {
    pub fn record(
        &self,
        dir: &Path,
        space_id: &str,
        space_name: &str,
        message: String,
    ) -> Result<(), String> {
        let mut signals = self
            .0
            .lock()
            .map_err(|_| "Usage signals are unavailable.".to_owned())?;
        let seen_at_unix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        signals.insert(
            space_id.to_owned(),
            Signal {
                space_id: space_id.to_owned(),
                space_name: space_name.to_owned(),
                message,
                seen_at_unix,
            },
        );
        let body =
            serde_json::json!({ "schema": 1, "signals": signals.values().collect::<Vec<_>>() });
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let target = dir.join(SIGNALS_FILE);
        let temporary = dir.join(format!("{SIGNALS_FILE}.tmp"));
        fs::write(&temporary, body.to_string()).map_err(|e| e.to_string())?;
        fs::rename(&temporary, &target).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn watches_only_claude_over_https() {
        assert!(watched("https://claude.ai/chat/1"));
        assert!(!watched("http://claude.ai/"));
        assert!(!watched("https://claude.ai.evil.test/"));
        assert!(!watched("https://example.com/?u=https://claude.ai/"));
    }

    #[test]
    fn accepts_limit_notices_and_nothing_else() {
        assert_eq!(
            parse_answer("\"Usage limit reached \\u2219 Resets 3:00 PM\"").as_deref(),
            Some("Usage limit reached ∙ Resets 3:00 PM")
        );
        for other in [
            "\"\"",
            "null",
            "42",
            "\"The speed limit is 50\"",
            "\"You reached the end\"",
        ] {
            assert_eq!(parse_answer(other), None, "{other}");
        }
        assert_eq!(
            parse_answer(&format!("\"limit reached {}\"", "x".repeat(300))),
            None
        );
    }

    #[test]
    fn writes_one_signal_per_space() {
        let dir = std::env::temp_dir().join(format!("levi-limits-{}", std::process::id()));
        let signals = LimitSignals::default();
        signals
            .record(&dir, "alpha", "Alpha", "first limit hit".into())
            .unwrap();
        signals
            .record(&dir, "alpha", "Alpha", "limit reached".into())
            .unwrap();
        let saved: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(dir.join(SIGNALS_FILE)).unwrap()).unwrap();
        assert_eq!(saved["signals"].as_array().unwrap().len(), 1);
        assert_eq!(saved["signals"][0]["message"], "limit reached");
        let _ = fs::remove_dir_all(dir);
    }
}
