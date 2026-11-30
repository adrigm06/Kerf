use std::collections::{HashMap, VecDeque};

use super::parse::AiAnswer;

pub struct AiCache {
    entries: HashMap<u64, AiAnswer>,
    order: VecDeque<u64>,
    capacity: usize,
}

impl AiCache {
    pub fn new(capacity: usize) -> Self {
        Self {
            entries: HashMap::new(),
            order: VecDeque::new(),
            capacity: capacity.max(1),
        }
    }

    pub fn get(&self, key: u64) -> Option<AiAnswer> {
        self.entries.get(&key).cloned()
    }

    pub fn insert(&mut self, key: u64, answer: AiAnswer) {
        if let std::collections::hash_map::Entry::Occupied(mut entry) = self.entries.entry(key) {
            entry.insert(answer);
            return;
        }
        while self.entries.len() >= self.capacity {
            let Some(oldest) = self.order.pop_front() else {
                break;
            };
            self.entries.remove(&oldest);
        }
        self.order.push_back(key);
        self.entries.insert(key, answer);
    }

    pub fn clear(&mut self) {
        self.entries.clear();
        self.order.clear();
    }
}

/// Small deterministic FNV-1a hash; enough for an in-memory cache key.
pub fn key(parts: &[&str]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for part in parts {
        for byte in part.as_bytes() {
            hash ^= u64::from(*byte);
            hash = hash.wrapping_mul(0x100_0000_01b3);
        }
        hash ^= 0xff;
        hash = hash.wrapping_mul(0x100_0000_01b3);
    }
    hash
}

#[cfg(test)]
mod tests {
    use super::*;
    use disk_core::risk::RiskLevel;

    fn answer() -> AiAnswer {
        AiAnswer {
            verdict: RiskLevel::Caution,
            confidence: 0.7,
            purpose: "test".into(),
            explanation: "test".into(),
            evidence: Vec::new(),
            suggested_action: "test".into(),
            model: "test".into(),
            provider_name: "test-provider".into(),
            cached: false,
            local_risk: RiskLevel::Caution,
        }
    }

    #[test]
    fn key_is_stable_and_separates_parts() {
        assert_eq!(key(&["a", "b"]), key(&["a", "b"]));
        assert_ne!(key(&["ab", "c"]), key(&["a", "bc"]));
    }

    #[test]
    fn cache_evicts_oldest_entry() {
        let mut cache = AiCache::new(2);
        cache.insert(1, answer());
        cache.insert(2, answer());
        cache.insert(3, answer());
        assert!(cache.get(1).is_none());
        assert!(cache.get(2).is_some());
        assert!(cache.get(3).is_some());
    }
}
