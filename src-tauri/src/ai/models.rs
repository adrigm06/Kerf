use std::time::Instant;

use serde::Serialize;
use serde_json::Value;

use super::client::{self, ChatMessage};
use super::config::AiModel;
use super::key_store;
use super::AiState;

const CONSOLE_MODELS: &str = "https://opencode.ai/console/api/v1/models";
const INFERENCE_MODELS: &str = "https://opencode.ai/inference/v1/models";
const INFERENCE_GO_MODELS: &str = "https://opencode.ai/inference/go/v1/models";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTestResult {
    pub ok: bool,
    pub model: String,
    pub latency_ms: u64,
    pub message: String,
}

pub async fn list_models(state: &AiState) -> Result<Vec<AiModel>, String> {
    let key = key_store::get_key()?.ok_or("Save your OpenCode API key first.")?;

    let console = fetch_console(&state.client, &key).await;
    let mut models = match console {
        Ok(models) if !models.is_empty() => models,
        Ok(_) => fetch_inference(&state.client, &key).await?,
        Err(console_error) => match fetch_inference(&state.client, &key).await {
            Ok(models) => models,
            Err(inference_error) => {
                return Err(format!(
                    "Could not load OpenCode models. {console_error} {inference_error}"
                ))
            }
        },
    };

    models.retain(|model| !model.free && !model.id.ends_with("-free"));
    models.sort_by(|a, b| {
        a.provider
            .cmp(&b.provider)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    models.dedup_by(|a, b| a.provider == b.provider && a.id == b.id);

    if models.is_empty() {
        return Err(
            "This API key has no paid chat models available. Free-tier models only work inside OpenCode."
                .to_string(),
        );
    }

    {
        let mut config = state.config.lock().map_err(|error| error.to_string())?;
        config.models = models.clone();
        config.models_fetched_at = Some(chrono::Utc::now().timestamp());
        config.sanitize();
        super::config::save(&state.config_path, &config)?;
    }
    Ok(models)
}

pub async fn test_connection(state: &AiState) -> Result<AiTestResult, String> {
    let key = key_store::get_key()?.ok_or("Save your OpenCode API key first.")?;
    let config = state
        .config
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    let model = config
        .model
        .clone()
        .ok_or("Select an OpenCode model first.")?;
    let provider = config
        .model_provider
        .clone()
        .unwrap_or_else(|| "opencode".to_string());
    let started = Instant::now();
    let result = client::chat(
        &state.client,
        &key,
        &model,
        &provider,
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
            model,
            latency_ms,
            message: "Connected".to_string(),
        }),
        Err(message) => Ok(AiTestResult {
            ok: false,
            model,
            latency_ms,
            message,
        }),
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

/// Free-tier chat models are only usable inside OpenCode. Most carry a `-free`
/// suffix, but stealth models such as Big Pickle are free without it, so the
/// public pay-as-you-go catalog also flags zero-priced models.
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
}
