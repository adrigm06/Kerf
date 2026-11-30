use std::time::Instant;

use serde::Serialize;
use serde_json::Value;

use super::client::{self, ChatMessage, ChatTarget};
use super::config::{self, AiModel, AiProvider, ProviderKind};
use super::key_store;
use super::AiState;

const CONSOLE_MODELS: &str = "https://opencode.ai/console/api/v1/models";
const INFERENCE_MODELS: &str = "https://opencode.ai/inference/v1/models";
const INFERENCE_GO_MODELS: &str = "https://opencode.ai/inference/go/v1/models";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTestResult {
    pub ok: bool,
    pub provider_name: String,
    pub model: String,
    pub latency_ms: u64,
    pub message: String,
}

pub async fn list_models(
    state: &AiState,
    provider_id: Option<&str>,
) -> Result<Vec<AiModel>, String> {
    let (provider, key) = provider_and_key(state, provider_id)?;
    let mut models = if provider.kind == ProviderKind::OpenCode {
        let key = key.as_deref().ok_or("Save your OpenCode API key first.")?;
        fetch_opencode_models(&state.client, key).await?
    } else {
        fetch_generic_models(&state.client, &provider, key.as_deref()).await?
    };

    if provider.kind == ProviderKind::OpenCode {
        models.retain(|model| !model.free && !model.id.ends_with("-free"));
    }
    models.sort_by(|a, b| {
        a.provider
            .cmp(&b.provider)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.id.cmp(&b.id))
    });
    models.dedup_by(|a, b| a.provider == b.provider && a.id == b.id);

    if models.is_empty() {
        return Err(format!(
            "{} returned no chat models. Enter the model ID manually.",
            provider.name
        ));
    }

    config::set_models(state, &provider.id, models.clone())?;
    Ok(models)
}

pub async fn test_connection(
    state: &AiState,
    provider_id: Option<&str>,
) -> Result<AiTestResult, String> {
    let (provider, key) = provider_and_key(state, provider_id)?;
    let model = provider
        .model
        .clone()
        .ok_or_else(|| format!("Select a model for {}.", provider.name))?;
    if provider.auth.requires_key() && key.is_none() {
        return Err(format!("Save the API key for {}.", provider.name));
    }
    let started = Instant::now();
    let target = ChatTarget {
        kind: provider.kind,
        base_url: &provider.base_url,
        auth: provider.auth,
        key: key.as_deref(),
        model: &model,
        model_plan: provider.model_plan.as_deref(),
    };
    let result = client::chat(
        &state.client,
        &target,
        &state.session_id,
        vec![ChatMessage {
            role: "user".to_string(),
            content: "Reply with the single word OK.".to_string(),
        }],
        Some(8),
    )
    .await;
    let latency_ms = started.elapsed().as_millis() as u64;
    match result {
        Ok(_) => Ok(AiTestResult {
            ok: true,
            provider_name: provider.name,
            model,
            latency_ms,
            message: "Connected".to_string(),
        }),
        Err(message) => Ok(AiTestResult {
            ok: false,
            provider_name: provider.name,
            model,
            latency_ms,
            message,
        }),
    }
}

fn provider_and_key(
    state: &AiState,
    provider_id: Option<&str>,
) -> Result<(AiProvider, Option<String>), String> {
    let config = state
        .config
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    let provider = match provider_id {
        Some(id) if !id.trim().is_empty() => {
            config.providers.iter().find(|provider| provider.id == id)
        }
        _ => config.active(),
    }
    .cloned()
    .ok_or("AI provider not found.")?;
    let key = if provider.auth.requires_key() {
        Some(
            key_store::get_key(&provider.id)?
                .ok_or_else(|| format!("Save the API key for {}.", provider.name))?,
        )
    } else {
        None
    };
    Ok((provider, key))
}

async fn fetch_generic_models(
    client: &reqwest::Client,
    provider: &AiProvider,
    key: Option<&str>,
) -> Result<Vec<AiModel>, String> {
    let url = config::models_url(&provider.base_url);
    let mut request = client.get(&url);
    if let Some((name, value)) = client::auth_header(provider.auth, key)? {
        request = request.header(name, value);
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("Could not reach {}: {error}", provider.name))?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|error| format!("Could not read the {} model list: {error}", provider.name))?;
    if !status.is_success() {
        return Err(client::friendly_error(status.as_u16(), &text));
    }
    let value: Value = serde_json::from_str(&text).map_err(|error| {
        format!(
            "{} returned an unexpected model list: {error}",
            provider.name
        )
    })?;
    Ok(parse_generic_models(&value, &provider.id))
}

async fn fetch_opencode_models(
    client: &reqwest::Client,
    key: &str,
) -> Result<Vec<AiModel>, String> {
    let console = fetch_console(client, key).await;
    match console {
        Ok(models) if !models.is_empty() => Ok(models),
        Ok(_) => fetch_inference(client, key).await,
        Err(console_error) => match fetch_inference(client, key).await {
            Ok(models) => Ok(models),
            Err(inference_error) => Err(format!(
                "Could not load OpenCode models. {console_error} {inference_error}"
            )),
        },
    }
}

async fn fetch_console(client: &reqwest::Client, key: &str) -> Result<Vec<AiModel>, String> {
    let response = client
        .get(CONSOLE_MODELS)
        .header("Authorization", format!("Bearer {key}"))
        .send()
        .await
        .map_err(|error| format!("Could not reach the OpenCode model list: {error}"))?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|error| format!("Could not read the OpenCode model list: {error}"))?;
    if !status.is_success() {
        return Err(client::friendly_error(status.as_u16(), &text));
    }
    let value: Value = serde_json::from_str(&text)
        .map_err(|error| format!("OpenCode returned an unexpected model list: {error}"))?;
    Ok(parse_console_models(&value))
}

async fn fetch_inference(client: &reqwest::Client, key: &str) -> Result<Vec<AiModel>, String> {
    let payg = fetch_inference_list(client, key, INFERENCE_MODELS, "opencode").await;
    let go = fetch_inference_list(client, key, INFERENCE_GO_MODELS, "opencode-go").await;

    let mut models = Vec::new();
    let mut errors = Vec::new();
    match payg {
        Ok(mut list) => models.append(&mut list),
        Err(error) => errors.push(error),
    }
    match go {
        Ok(mut list) => models.append(&mut list),
        Err(error) => errors.push(error),
    }
    if models.is_empty() {
        return Err(errors
            .into_iter()
            .next()
            .unwrap_or_else(|| "Could not load OpenCode models.".to_string()));
    }
    Ok(models)
}

async fn fetch_inference_list(
    client: &reqwest::Client,
    key: &str,
    url: &str,
    provider: &str,
) -> Result<Vec<AiModel>, String> {
    let response = client
        .get(url)
        .header("Authorization", format!("Bearer {key}"))
        .send()
        .await
        .map_err(|error| format!("Could not reach the OpenCode model list: {error}"))?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|error| format!("Could not read the OpenCode model list: {error}"))?;
    if !status.is_success() {
        return Err(client::friendly_error(status.as_u16(), &text));
    }
    let value: Value = serde_json::from_str(&text)
        .map_err(|error| format!("OpenCode returned an unexpected model list: {error}"))?;
    Ok(parse_inference_models(&value, provider))
}

fn parse_console_models(value: &Value) -> Vec<AiModel> {
    let providers = value
        .get("data")
        .and_then(Value::as_object)
        .or_else(|| value.as_object());
    let Some(providers) = providers else {
        return Vec::new();
    };

    let mut models = Vec::new();
    for (provider_id, provider) in providers {
        if provider_id != "opencode" && provider_id != "opencode-go" {
            continue;
        }
        let Some(entries) = provider.get("models").and_then(Value::as_object) else {
            continue;
        };
        for (id, entry) in entries {
            let kind = entry.get("type").and_then(Value::as_str).unwrap_or("chat");
            if kind != "chat" {
                continue;
            }
            let name = entry
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or(id)
                .to_string();
            let context = entry
                .get("limit")
                .and_then(|limit| limit.get("context"))
                .and_then(Value::as_u64);
            let free = id.ends_with("-free") || (provider_id == "opencode" && is_zero_cost(entry));
            models.push(AiModel {
                id: id.clone(),
                name,
                provider: provider_id.clone(),
                context,
                free,
            });
        }
    }
    models
}

fn parse_inference_models(value: &Value, provider: &str) -> Vec<AiModel> {
    let Some(entries) = value.get("data").and_then(Value::as_array) else {
        return Vec::new();
    };
    entries
        .iter()
        .filter_map(|entry| {
            let id = entry.get("id").and_then(Value::as_str)?;
            let kind = entry.get("type").and_then(Value::as_str).unwrap_or("chat");
            if kind != "chat" {
                return None;
            }
            let name = entry
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or(id)
                .to_string();
            let context = entry
                .get("limit")
                .and_then(|limit| limit.get("context"))
                .and_then(Value::as_u64);
            Some(AiModel {
                id: id.to_string(),
                name,
                provider: provider.to_string(),
                context,
                free: id.ends_with("-free") || (provider == "opencode" && is_zero_cost(entry)),
            })
        })
        .collect()
}

fn parse_generic_models(value: &Value, provider_id: &str) -> Vec<AiModel> {
    let Some(entries) = value.get("data").and_then(Value::as_array) else {
        return Vec::new();
    };
    entries
        .iter()
        .filter_map(|entry| {
            let id = entry.get("id").and_then(Value::as_str)?.trim();
            if id.is_empty() || is_non_chat_id(id) {
                return None;
            }
            if let Some(kind) = entry.get("type").and_then(Value::as_str) {
                if kind != "chat" {
                    return None;
                }
            }
            let name = entry
                .get("name")
                .or_else(|| entry.get("display_name"))
                .and_then(Value::as_str)
                .unwrap_or(id)
                .to_string();
            let context = entry
                .get("limit")
                .and_then(|limit| limit.get("context"))
                .and_then(Value::as_u64)
                .or_else(|| entry.get("context_length").and_then(Value::as_u64));
            Some(AiModel {
                id: id.to_string(),
                name,
                provider: provider_id.to_string(),
                context,
                free: false,
            })
        })
        .collect()
}

fn is_non_chat_id(id: &str) -> bool {
    let id = id.to_ascii_lowercase();
    [
        "embedding",
        "embed",
        "tts",
        "whisper",
        "dall-e",
        "moderation",
        "transcribe",
        "realtime",
        "audio-preview",
    ]
    .iter()
    .any(|needle| id.contains(needle))
}

fn is_zero_cost(entry: &Value) -> bool {
    let text = entry.get("cost").and_then(|cost| cost.get("text"));
    let input = text
        .and_then(|text| text.get("input"))
        .and_then(|input| input.get("price"))
        .and_then(Value::as_f64);
    let output = text
        .and_then(|text| text.get("output"))
        .and_then(|output| output.get("price"))
        .and_then(Value::as_f64);
    matches!((input, output), (Some(input), Some(output)) if input == 0.0 && output == 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn console_list_flattens_opencode_providers() {
        let value = json!({
            "opencode": {
                "id": "opencode",
                "models": {
                    "glm-5.3": { "type": "chat", "name": "GLM 5.3", "limit": { "context": 200000 } },
                    "big-pickle": { "type": "chat", "name": "Big Pickle", "cost": { "text": { "input": { "price": 0 }, "output": { "price": 0 } } } },
                    "text-embedding-3-small": { "type": "embedding", "name": "Embed" }
                }
            },
            "opencode-go": {
                "id": "opencode-go",
                "models": {
                    "deepseek-v4.1-flash": { "type": "chat", "name": "DeepSeek V4.1 Flash", "cost": { "text": { "input": { "price": 0 }, "output": { "price": 0 } } } }
                }
            },
            "console-openai": {
                "id": "console-openai",
                "models": { "gpt-x": { "type": "chat", "name": "GPT X" } }
            }
        });
        let models = parse_console_models(&value);
        assert_eq!(models.len(), 3);
        assert!(models.iter().any(|model| model.provider == "opencode-go"));
        assert!(!models
            .iter()
            .any(|model| model.id == "text-embedding-3-small"));
        assert!(models
            .iter()
            .find(|model| model.id == "big-pickle")
            .is_some_and(|model| model.free));
        assert!(models
            .iter()
            .find(|model| model.id == "deepseek-v4.1-flash")
            .is_some_and(|model| !model.free));
    }

    #[test]
    fn inference_list_uses_openai_shape() {
        let value = json!({
            "object": "list",
            "data": [
                { "id": "glm-5.3", "type": "chat", "name": "GLM 5.3", "limit": { "context": 200000 } },
                { "id": "big-pickle", "type": "chat", "name": "Big Pickle", "cost": { "text": { "input": { "price": 0 }, "output": { "price": 0 } } } },
                { "id": "some-embedding", "type": "embedding", "name": "Embedding" }
            ]
        });
        let models = parse_inference_models(&value, "opencode");
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].id, "glm-5.3");
        assert_eq!(models[0].context, Some(200000));
        assert!(models
            .iter()
            .find(|model| model.id == "big-pickle")
            .is_some_and(|model| model.free));
    }

    #[test]
    fn generic_models_filter_embeddings_and_keep_context() {
        let value = json!({
            "data": [
                { "id": "gpt-4o-mini", "object": "model" },
                { "id": "text-embedding-3-small", "object": "model" },
                { "id": "llama3.1:8b", "object": "model", "context_length": 131072 },
                { "id": "whisper-1", "object": "model" }
            ]
        });
        let models = parse_generic_models(&value, "custom-1");
        assert_eq!(models.len(), 2);
        assert!(models.iter().any(|model| model.id == "gpt-4o-mini"));
        assert!(models
            .iter()
            .find(|model| model.id == "llama3.1:8b")
            .is_some_and(|model| model.context == Some(131072)));
    }
}
