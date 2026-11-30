use kerf_core::risk::RiskLevel;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAnswer {
    pub verdict: RiskLevel,
    pub confidence: f32,
    pub purpose: String,
    pub explanation: String,
    pub evidence: Vec<String>,
    pub suggested_action: String,
    pub model: String,
    pub provider_name: String,
    pub cached: bool,
    pub local_risk: RiskLevel,
}

pub fn parse(content: &str, model: &str, local_risk: RiskLevel) -> AiAnswer {
    let json = extract_json(content);
    if let Ok(value) = serde_json::from_str::<Value>(&json) {
        if value.is_object() {
            let verdict = value
                .get("verdict")
                .and_then(Value::as_str)
                .map(parse_verdict)
                .unwrap_or(RiskLevel::Unknown);
            let confidence = value
                .get("confidence")
                .and_then(Value::as_f64)
                .unwrap_or(0.0)
                .clamp(0.0, 1.0) as f32;
            let purpose = string_field(&value, "purpose")
                .or_else(|| string_field(&value, "what_it_is"))
                .unwrap_or_default();
            let explanation = string_field(&value, "explanation")
                .or_else(|| string_field(&value, "why"))
                .unwrap_or_default();
            let evidence = value
                .get("evidence")
                .map(parse_evidence)
                .unwrap_or_default();
            let suggested_action = string_field(&value, "suggested_action")
                .or_else(|| string_field(&value, "recommended_action"))
                .unwrap_or_default();
            return AiAnswer {
                verdict,
                confidence,
                purpose,
                explanation,
                evidence,
                suggested_action,
                model: model.to_string(),
                provider_name: String::new(),
                cached: false,
                local_risk,
            };
        }
    }

    AiAnswer {
        verdict: RiskLevel::Unknown,
        confidence: 0.0,
        purpose: "AI response".to_string(),
        explanation: content.trim().to_string(),
        evidence: Vec::new(),
        suggested_action: String::new(),
        model: model.to_string(),
        provider_name: String::new(),
        cached: false,
        local_risk,
    }
}

/// The local rules are authoritative when they are more conservative than the model.
pub fn enforce_local_safety(answer: &mut AiAnswer) {
    let local = answer.local_risk;
    match (local, answer.verdict) {
        (RiskLevel::Risky, _) => {
            if answer.verdict != RiskLevel::Risky {
                answer
                    .evidence
                    .push("Local safety rules flagged this path as risky.".to_string());
            }
            answer.verdict = RiskLevel::Risky;
            answer.confidence = answer.confidence.max(0.9);
        }
        (RiskLevel::Caution, RiskLevel::Safe) => {
            answer.verdict = RiskLevel::Caution;
            answer.confidence = answer.confidence.max(0.7);
            answer
                .evidence
                .push("Local safety rules found reasons for caution.".to_string());
        }
        (RiskLevel::Unknown, RiskLevel::Safe) => {
            answer.verdict = RiskLevel::Caution;
            answer.confidence = answer.confidence.min(0.6);
            answer.evidence.push(
                "The local analysis could not verify this item; treat 'safe' as advisory."
                    .to_string(),
            );
        }
        _ => {}
    }
    answer.confidence = answer.confidence.clamp(0.0, 1.0);
    answer.evidence.truncate(8);
}

fn extract_json(content: &str) -> String {
    let trimmed = content.trim();
    let without_fence = if trimmed.starts_with("```") {
        trimmed
            .trim_start_matches("```json")
            .trim_start_matches("```")
            .trim_end_matches("```")
            .trim()
    } else {
        trimmed
    };
    if let (Some(start), Some(end)) = (without_fence.find('{'), without_fence.rfind('}')) {
        if end > start {
            return without_fence[start..=end].to_string();
        }
    }
    without_fence.to_string()
}

fn parse_verdict(value: &str) -> RiskLevel {
    match value.trim().to_ascii_lowercase().as_str() {
        "safe" => RiskLevel::Safe,
        "caution" | "careful" | "warn" => RiskLevel::Caution,
        "risky" | "danger" | "dangerous" | "unsafe" => RiskLevel::Risky,
        _ => RiskLevel::Unknown,
    }
}

fn string_field(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_string)
}

fn parse_evidence(value: &Value) -> Vec<String> {
    match value {
        Value::Array(items) => items
            .iter()
            .filter_map(|item| match item {
                Value::String(text) => Some(text.trim().to_string()),
                Value::Object(object) => object
                    .get("text")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .map(str::to_string),
                _ => None,
            })
            .filter(|text| !text.is_empty())
            .take(8)
            .collect(),
        Value::String(text) => text
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .take(8)
            .map(str::to_string)
            .collect(),
        _ => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_plain_json_answer() {
        let answer = parse(
            r#"{"verdict":"safe","confidence":0.8,"purpose":"Temp file","explanation":"Recreated automatically.","evidence":["Inside Temp"],"suggested_action":"Delete it."}"#,
            "test-model",
            RiskLevel::Safe,
        );
        assert_eq!(answer.verdict, RiskLevel::Safe);
        assert!((answer.confidence - 0.8).abs() < f32::EPSILON);
        assert_eq!(answer.evidence.len(), 1);
    }

    #[test]
    fn parses_fenced_json_and_clamps_confidence() {
        let answer = parse(
            "```json\n{\"verdict\":\"Risky\",\"confidence\":3,\"purpose\":\"Driver\"}\n```",
            "test-model",
            RiskLevel::Caution,
        );
        assert_eq!(answer.verdict, RiskLevel::Risky);
        assert!((answer.confidence - 1.0).abs() < f32::EPSILON);
    }

    #[test]
    fn falls_back_to_text() {
        let answer = parse("I cannot determine this.", "test-model", RiskLevel::Unknown);
        assert_eq!(answer.verdict, RiskLevel::Unknown);
        assert_eq!(answer.explanation, "I cannot determine this.");
    }

    #[test]
    fn local_risk_cannot_be_downgraded() {
        let mut answer = AiAnswer {
            verdict: RiskLevel::Safe,
            confidence: 0.9,
            purpose: String::new(),
            explanation: String::new(),
            evidence: Vec::new(),
            suggested_action: String::new(),
            model: String::new(),
            provider_name: String::new(),
            cached: false,
            local_risk: RiskLevel::Risky,
        };
        enforce_local_safety(&mut answer);
        assert_eq!(answer.verdict, RiskLevel::Risky);
        assert!(answer.confidence >= 0.9);
    }

    #[test]
    fn unknown_local_risk_blocks_a_bare_safe_verdict() {
        let mut answer = AiAnswer {
            verdict: RiskLevel::Safe,
            confidence: 0.95,
            purpose: String::new(),
            explanation: String::new(),
            evidence: Vec::new(),
            suggested_action: String::new(),
            model: String::new(),
            provider_name: String::new(),
            cached: false,
            local_risk: RiskLevel::Unknown,
        };
        enforce_local_safety(&mut answer);
        assert_eq!(answer.verdict, RiskLevel::Caution);
        assert!(answer.confidence <= 0.6);
    }
}
