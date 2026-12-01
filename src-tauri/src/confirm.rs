//! Confirmation tickets for irreversible actions.
//!
//! The renderer asks for a ticket only after the user typed the confirmation
//! phrase. A ticket is bound to the exact selection, is single use and expires
//! quickly, so a permanent delete cannot happen from a stray call, with a stale
//! selection or with an id list the user never reviewed.
//!
//! This is defence in depth, not a sandbox: a renderer that already executes
//! arbitrary script can request its own ticket. The Content Security Policy and
//! the protected-path check remain the primary controls.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use kerf_core::model::NodeId;
use serde::Serialize;

/// The phrase the user must type. Matched case-sensitively after trimming.
pub const PHRASE: &str = "DELETE";
/// How long a ticket stays valid.
pub const TTL: Duration = Duration::from_secs(120);

static COUNTER: AtomicU64 = AtomicU64::new(0);

/// What the UI receives when it asks to confirm a permanent delete.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PermanentDeleteTicket {
    pub token: String,
    pub expires_in_ms: u64,
    pub count: usize,
}

#[derive(Debug, Clone)]
pub struct Ticket {
    token: String,
    ids: Vec<NodeId>,
    issued: Instant,
}

impl Ticket {
    pub fn issue(ids: &[NodeId]) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|elapsed| elapsed.as_nanos())
            .unwrap_or(0);
        let sequence = COUNTER.fetch_add(1, Ordering::Relaxed);
        Self {
            token: format!("{nanos:032x}{sequence:08x}"),
            ids: normalize(ids),
            issued: Instant::now(),
        }
    }

    pub fn token(&self) -> &str {
        &self.token
    }

    pub fn count(&self) -> usize {
        self.ids.len()
    }

    /// Checks the token and the selection. `now` is injected so expiry is testable.
    pub fn accept(&self, token: &str, ids: &[NodeId], now: Instant) -> Result<(), String> {
        if now.saturating_duration_since(self.issued) > TTL {
            return Err(
                "The confirmation expired. Reopen the delete dialog and type DELETE again."
                    .to_string(),
            );
        }
        if self.token != token.trim() || self.ids != normalize(ids) {
            return Err(
                "The confirmation does not match the selected items. Reopen the delete dialog."
                    .to_string(),
            );
        }
        Ok(())
    }
}

/// Selection order and duplicates are irrelevant; only the set of ids matters.
pub fn normalize(ids: &[NodeId]) -> Vec<NodeId> {
    let mut ids = ids.to_vec();
    ids.sort_unstable();
    ids.dedup();
    ids
}

pub fn phrase_matches(phrase: &str) -> bool {
    phrase.trim() == PHRASE
}

/// The single pending ticket. Issuing replaces the previous one; taking only
/// clears it when the token and the selection both check out.
#[derive(Default)]
pub struct Confirmations {
    slot: Mutex<Option<Ticket>>,
}

impl Confirmations {
    pub fn issue(&self, ids: &[NodeId]) -> Ticket {
        let ticket = Ticket::issue(ids);
        // A poisoned mutex must not lock the user out of deleting; the slot is
        // a plain Option and is consistent even after a panic.
        *self
            .slot
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(ticket.clone());
        ticket
    }

    pub fn take(&self, token: Option<&str>, ids: &[NodeId]) -> Result<(), String> {
        let mut slot = self
            .slot
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        {
            let Some(ticket) = slot.as_ref() else {
                return Err(
                    "Permanent deletion needs a confirmation. Reopen the delete dialog and type DELETE."
                        .to_string(),
                );
            };
            let token = token.ok_or_else(|| {
                "Permanent deletion needs a confirmation. Reopen the delete dialog and type DELETE."
                    .to_string()
            })?;
            ticket.accept(token, ids, Instant::now())?;
        }
        *slot = None;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::{normalize, phrase_matches, Confirmations, Ticket, PHRASE, TTL};
    use std::time::Instant;

    #[test]
    fn a_ticket_is_single_use_and_bound_to_the_selection() {
        let confirmations = Confirmations::default();
        let ticket = confirmations.issue(&[4, 7]);
        assert!(confirmations.take(None, &[4, 7]).is_err());
        assert!(confirmations.take(Some("deadbeef"), &[4, 7]).is_err());
        assert!(confirmations.take(Some(ticket.token()), &[4]).is_err());
        assert!(confirmations.take(Some(ticket.token()), &[4, 7]).is_ok());
        assert!(confirmations.take(Some(ticket.token()), &[4, 7]).is_err());
    }

    #[test]
    fn tickets_are_bound_to_the_selection() {
        let ticket = Ticket::issue(&[4, 7]);
        let now = Instant::now();
        assert!(ticket.accept(ticket.token(), &[4, 7], now).is_ok());
        assert!(ticket.accept(ticket.token(), &[4, 7, 9], now).is_err());
        assert!(ticket.accept(ticket.token(), &[4], now).is_err());
    }

    #[test]
    fn reordered_and_duplicated_ids_are_the_same_selection() {
        let ticket = Ticket::issue(&[4, 7, 4]);
        assert_eq!(ticket.count(), 2);
        assert_eq!(normalize(&[7, 4, 7]), normalize(&[4, 7]));
        assert!(ticket
            .accept(ticket.token(), &[7, 4], Instant::now())
            .is_ok());
    }

    #[test]
    fn a_foreign_token_is_rejected() {
        let ticket = Ticket::issue(&[4, 7]);
        assert!(ticket.accept("deadbeef", &[4, 7], Instant::now()).is_err());
        assert!(ticket.accept("", &[4, 7], Instant::now()).is_err());
    }

    #[test]
    fn an_expired_ticket_is_rejected() {
        let ticket = Ticket::issue(&[4, 7]);
        let later = Instant::now() + TTL + std::time::Duration::from_secs(1);
        let error = ticket.accept(ticket.token(), &[4, 7], later).unwrap_err();
        assert!(error.contains("expired"));
    }

    #[test]
    fn only_the_exact_phrase_is_accepted() {
        assert!(phrase_matches(PHRASE));
        assert!(phrase_matches("  DELETE  "));
        assert!(!phrase_matches("delete"));
        assert!(!phrase_matches("DELETE!"));
        assert!(!phrase_matches(""));
    }
}
