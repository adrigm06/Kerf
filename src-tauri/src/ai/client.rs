use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Serialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

pub async fn chat(
    client: &reqwest::Client,
    key: &str,
    model: &str,
    provider: &str,
    session_id: &str,
    messages: Vec<ChatMessage>,
    max_tokens: Option<u32>,
) -> Result<String, String> {
    let url = endpoint(provider);
    let mut body = json!({
        "model": model,
        "messages": messages,
        "stream": false,
    });
    if let Some(max_tokens) = max_tokens {
        body["max_tokens"] = json!(max_tokens);
    }

    let (status, text) = send(client, url, key, session_id, &body).await?;
    let limit_rejected = status.as_u16() == 400
        && (text.contains("max_tokens") || text.contains("max_completion_tokens"));
    let (status, text) = if limit_rejected {
        if let Some(object) = body.as_object_mut() {
            object.remove("max_tokens");
        }
        send(client, url, key, session_id, &body).await?
    } else {
        (status, text)
    };

    if !status.is_success() {
        return Err(friendly_error(status.as_u16(), &text));
    }

    let parsed: ChatResponse = serde_json::from_str(&text)
        .map_err(|error| format!("OpenCode returned an unexpected response: {error}"))?;
    if let Some(error) = parsed.error {
        return Err(error.message);
    }
    let content = parsed
        .choices
        .into_iter()
        .next()
        .and_then(|choice| choice.message.content)
        .map(Content::text)
        .unwrap_or_default();
    if content.trim().is_empty() {
        return Err("The model returned an empty answer. Try another model.".to_string());
    }
    Ok(content)
}

async fn send(
    client: &reqwest::Client,
    url: &str,
    key: &str,
    session_id: &str,
    body: &Value,
) -> Result<(reqwest::StatusCode, String), String> {
    let response = client
        .post(url)
        .header("Authorization", format!("Bearer {key}"))
        .header("Content-Type", "application/json")
        .header("x-opencode-session", session_id)
        .json(body)
        .send()
        .await
        .map_err(|error| format!("Could not reach OpenCode: {error}"))?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|error| format!("Could not read the OpenCode response: {error}"))?;
    Ok((status, text))
}

pub(crate) fn endpoint(provider: &str) -> &'static str {
    if provider == "opencode-go" {
        "https://opencode.ai/inference/go/openai/v1/chat/completions"
    } else {
        "https://opencode.ai/inference/openai/v1/chat/completions"
    }
}

pub(crate) fn friendly_error(status: u16, body: &str) -> String {
    let message = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|value| {
            value
                .get("error")
                .and_then(|error| error.get("message"))
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .or_else(|| {
            serde_json::from_str::<Value>(body).ok().and_then(|value| {
                value
                    .get("message")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
        })
        .unwrap_or_else(|| body.chars().take(240).collect());
    match status {
        401 => "OpenCode rejected the API key. Check it and try again.".to_string(),
        403 => format!(
            "This API key cannot use that model. Free-tier models only work inside OpenCode. {message}"
        ),
        404 => format!("The selected model or endpoint was not found. {message}"),
        429 => "OpenCode rate limit reached. Wait a moment and try again.".to_string(),
        500..=599 => format!("OpenCode had a server error. Try again later. {message}"),
        _ => format!("OpenCode returned HTTP {status}. {message}"),
    }
}

#[derive(Debug, Deserialize)]
struct ChatResponse {
    #[serde(default)]
    choices: Vec<Choice>,
    error: Option<ApiError>,
}

#[derive(Debug, Deserialize)]
struct Choice {
    message: Message,
}

#[derive(Debug, Deserialize)]
struct Message {
    content: Option<Content>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum Content {
    Text(String),
    Parts(Vec<Part>),
}

impl Content {
    fn text(self) -> String {
        match self {
            Content::Text(text) => text,
            Content::Parts(parts) => parts
                .into_iter()
                .filter_map(|part| part.text)
                .collect::<Vec<_>>()
                .join(""),
        }
    }
}

#[derive(Debug, Deserialize)]
struct Part {
    text: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ApiError {
    message: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endpoints_match_the_plan() {
        assert!(endpoint("opencode").contains("/inference/openai/v1/chat/completions"));
        assert!(endpoint("opencode-go").contains("/inference/go/openai/v1/chat/completions"));
    }

    #[test]
    fn auth_errors_are_actionable() {
        let message = friendly_error(401, r#"{"error":{"message":"bad key"}}"#);
        assert!(message.contains("rejected the API key"));
    }

    #[test]
    fn content_can_be_text_or_parts() {
        let text: Content = serde_json::from_str(r#""hello""#).unwrap();
        assert_eq!(text.text(), "hello");
        let parts: Content =
            serde_json::from_str(r#"[{"type":"text","text":"he"},{"type":"text","text":"llo"}]"#)
                .unwrap();
        assert_eq!(parts.text(), "hello");
    }
}
