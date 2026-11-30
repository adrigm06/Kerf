use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::config::{chat_url, AuthKind, ProviderKind};

#[derive(Debug, Clone, Serialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Copy)]
pub struct ChatTarget<'a> {
    pub kind: ProviderKind,
    pub base_url: &'a str,
    pub auth: AuthKind,
    pub key: Option<&'a str>,
    pub model: &'a str,
    pub model_plan: Option<&'a str>,
}

pub async fn chat(
    client: &reqwest::Client,
    target: &ChatTarget<'_>,
    session_id: &str,
    messages: Vec<ChatMessage>,
    max_tokens: Option<u32>,
) -> Result<String, String> {
    let url = endpoint(target);
    let responses_api = target.kind == ProviderKind::OpenAiResponses;
    let limit_key = if responses_api {
        "max_output_tokens"
    } else {
        "max_tokens"
    };
    let mut body = if responses_api {
        json!({
            "model": target.model,
            "input": messages,
            "stream": false,
            "store": false,
        })
    } else {
        json!({
            "model": target.model,
            "messages": messages,
            "stream": false,
        })
    };
    if let Some(max_tokens) = max_tokens {
        body[limit_key] = json!(max_tokens);
    }

    let (status, text) = send(client, &url, target, session_id, &body).await?;
    let limit_rejected = status.as_u16() == 400
        && (text.contains("max_tokens")
            || text.contains("max_completion_tokens")
            || text.contains("max_output_tokens"));
    let (status, text) = if limit_rejected {
        if let Some(object) = body.as_object_mut() {
            object.remove("max_tokens");
            object.remove("max_completion_tokens");
            object.remove("max_output_tokens");
        }
        send(client, &url, target, session_id, &body).await?
    } else {
        (status, text)
    };

    if !status.is_success() {
        return Err(friendly_error(status.as_u16(), &text));
    }

    if responses_api {
        parse_responses(&text)
    } else {
        parse_chat_completions(&text)
    }
}

fn endpoint(target: &ChatTarget<'_>) -> String {
    if target.kind == ProviderKind::OpenCode {
        if target.model_plan == Some("opencode-go") {
            "https://opencode.ai/inference/go/openai/v1/chat/completions".to_string()
        } else {
            "https://opencode.ai/inference/openai/v1/chat/completions".to_string()
        }
    } else {
        chat_url(target.base_url, target.kind)
    }
}

pub(crate) fn auth_header(
    auth: AuthKind,
    key: Option<&str>,
) -> Result<Option<(&'static str, String)>, String> {
    match auth {
        AuthKind::Bearer => {
            let key = key.ok_or("This provider needs an API key.")?;
            Ok(Some(("Authorization", format!("Bearer {key}"))))
        }
        AuthKind::ApiKey => {
            let key = key.ok_or("This provider needs an API key.")?;
            Ok(Some(("api-key", key.to_string())))
        }
        AuthKind::None => Ok(None),
    }
}

async fn send(
    client: &reqwest::Client,
    url: &str,
    target: &ChatTarget<'_>,
    session_id: &str,
    body: &Value,
) -> Result<(reqwest::StatusCode, String), String> {
    let mut request = client
        .post(url)
        .header("Content-Type", "application/json")
        .json(body);
    if target.kind == ProviderKind::OpenCode {
        request = request.header("x-opencode-session", session_id);
    }
    if let Some((name, value)) = auth_header(target.auth, target.key)? {
        request = request.header(name, value);
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("Could not reach the AI provider: {error}"))?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|error| format!("Could not read the AI provider response: {error}"))?;
    Ok((status, text))
}

fn parse_chat_completions(text: &str) -> Result<String, String> {
    let parsed: ChatResponse = serde_json::from_str(text)
        .map_err(|error| format!("The AI provider returned an unexpected response: {error}"))?;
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

fn parse_responses(text: &str) -> Result<String, String> {
    let parsed: ResponsesResponse = serde_json::from_str(text)
        .map_err(|error| format!("The AI provider returned an unexpected response: {error}"))?;
    if let Some(error) = parsed.error {
        return Err(error.message);
    }
    if let Some(output_text) = parsed
        .output_text
        .filter(|content| !content.trim().is_empty())
    {
        return Ok(output_text);
    }
    let content = parsed
        .output
        .into_iter()
        .flat_map(|item| item.content)
        .filter(|part| {
            part.kind
                .as_deref()
                .is_none_or(|kind| kind == "output_text" || kind == "text")
        })
        .filter_map(|part| part.text)
        .collect::<Vec<_>>()
        .join("");
    if content.trim().is_empty() {
        return Err("The model returned an empty answer. Try another model.".to_string());
    }
    Ok(content)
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
        401 => "The provider rejected the API key. Check it and try again.".to_string(),
        403 => format!("The provider rejected this key or model. {message}"),
        404 => format!("The selected model or endpoint was not found. {message}"),
        429 => "The provider rate limit was reached. Wait a moment and try again.".to_string(),
        500..=599 => format!("The provider had a server error. Try again later. {message}"),
        _ => format!("The provider returned HTTP {status}. {message}"),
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
struct ResponsesResponse {
    #[serde(default)]
    output_text: Option<String>,
    #[serde(default)]
    output: Vec<ResponsesOutput>,
    error: Option<ApiError>,
}

#[derive(Debug, Deserialize)]
struct ResponsesOutput {
    #[serde(default)]
    content: Vec<ResponsesContent>,
}

#[derive(Debug, Deserialize)]
struct ResponsesContent {
    #[serde(rename = "type")]
    kind: Option<String>,
    text: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ApiError {
    message: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target<'a>(kind: ProviderKind, base_url: &'a str, plan: Option<&'a str>) -> ChatTarget<'a> {
        ChatTarget {
            kind,
            base_url,
            auth: AuthKind::Bearer,
            key: Some("test-key"),
            model: "test-model",
            model_plan: plan,
        }
    }

    #[test]
    fn endpoints_cover_opencode_and_generic_providers() {
        assert!(
            endpoint(&target(ProviderKind::OpenCode, "", Some("opencode")))
                .contains("/inference/openai/v1/chat/completions")
        );
        assert!(
            endpoint(&target(ProviderKind::OpenCode, "", Some("opencode-go")))
                .contains("/inference/go/openai/v1/chat/completions")
        );
        assert_eq!(
            endpoint(&target(
                ProviderKind::OpenAiCompatible,
                "https://api.example.com/v1",
                None
            )),
            "https://api.example.com/v1/chat/completions"
        );
        assert_eq!(
            endpoint(&target(
                ProviderKind::OpenAiResponses,
                "https://api.openai.com/v1",
                None
            )),
            "https://api.openai.com/v1/responses"
        );
    }

    #[test]
    fn auth_headers_are_provider_specific() {
        assert_eq!(
            auth_header(AuthKind::Bearer, Some("secret")).unwrap(),
            Some(("Authorization", "Bearer secret".to_string()))
        );
        assert_eq!(
            auth_header(AuthKind::ApiKey, Some("secret")).unwrap(),
            Some(("api-key", "secret".to_string()))
        );
        assert_eq!(auth_header(AuthKind::None, None).unwrap(), None);
        assert!(auth_header(AuthKind::Bearer, None).is_err());
    }

    #[test]
    fn chat_content_can_be_text_or_parts() {
        let text =
            parse_chat_completions(r#"{"choices":[{"message":{"content":"hello"}}]}"#).unwrap();
        assert_eq!(text, "hello");
        let parts = parse_chat_completions(
            r#"{"choices":[{"message":{"content":[{"type":"text","text":"he"},{"type":"text","text":"llo"}]}}]}"#,
        )
        .unwrap();
        assert_eq!(parts, "hello");
    }

    #[test]
    fn responses_content_can_be_output_text_or_parts() {
        let direct = parse_responses(r#"{"output_text":"hello"}"#).unwrap();
        assert_eq!(direct, "hello");
        let parts = parse_responses(
            r#"{"output":[{"type":"message","content":[{"type":"output_text","text":"he"},{"type":"output_text","text":"llo"}]}]}"#,
        )
        .unwrap();
        assert_eq!(parts, "hello");
    }

    #[test]
    fn auth_errors_are_actionable() {
        let message = friendly_error(401, r#"{"error":{"message":"bad key"}}"#);
        assert!(message.contains("rejected the API key"));
    }

    #[test]
    fn chat_reaches_a_local_openai_compatible_server() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buffer = [0u8; 4096];
            let read = stream.read(&mut buffer).unwrap_or(0);
            let request = String::from_utf8_lossy(&buffer[..read]).into_owned();
            let body = r#"{"choices":[{"message":{"content":"hello from mock"}}]}"#;
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            stream.write_all(response.as_bytes()).unwrap();
            request
        });

        let client = reqwest::Client::new();
        let base_url = format!("http://127.0.0.1:{}/v1", addr.port());
        let target = ChatTarget {
            kind: ProviderKind::OpenAiCompatible,
            base_url: &base_url,
            auth: AuthKind::None,
            key: None,
            model: "mock-model",
            model_plan: None,
        };
        let result = tauri::async_runtime::block_on(chat(
            &client,
            &target,
            "ses_test",
            vec![ChatMessage {
                role: "user".to_string(),
                content: "hi".to_string(),
            }],
            Some(8),
        ));
        let request = server.join().unwrap();
        assert!(request.contains("POST /v1/chat/completions"));
        assert_eq!(result.unwrap(), "hello from mock");
    }
}
