mod cache;
mod client;
mod config;
mod context;
mod key_store;
mod models;
mod parse;
mod prompt;

pub use config::{AiConfig, AiConfigInput, AiConfigPublic, AiModel, AiProviderInput};
pub use models::AiTestResult;
pub use parse::AiAnswer;

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use disk_core::model::NodeId;

use crate::state::Inner;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AiMode {
    Explain,
    DeleteAdvice,
    Custom,
}

impl AiMode {
    pub fn parse(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "delete_advice" | "delete-advice" => Self::DeleteAdvice,
            "custom" => Self::Custom,
            _ => Self::Explain,
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Self::Explain => "explain",
            Self::DeleteAdvice => "delete_advice",
            Self::Custom => "custom",
        }
    }
}

pub struct AiState {
    pub config: Mutex<AiConfig>,
    pub config_path: PathBuf,
    pub cache: Mutex<cache::AiCache>,
    pub client: reqwest::Client,
    pub session_id: String,
}

impl AiState {
    pub fn new(data_dir: PathBuf) -> Self {
        let config_path = data_dir.join("ai.json");
        let config = config::load(&config_path);
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(90))
            .user_agent("DiskManager/0.1")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let session_id = format!("ses_{:x}{:x}", std::process::id(), nanos);
        Self {
            config: Mutex::new(config),
            config_path,
            cache: Mutex::new(cache::AiCache::new(128)),
            client,
            session_id,
        }
    }
}

pub fn public_config(inner: &Inner) -> Result<AiConfigPublic, String> {
    let config = inner
        .ai
        .config
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    Ok(config::public(&config))
}

pub fn save_config(inner: &Inner, input: AiConfigInput) -> Result<AiConfigPublic, String> {
    config::apply_config(&inner.ai, input)
}

pub fn save_provider(inner: &Inner, input: AiProviderInput) -> Result<AiConfigPublic, String> {
    config::apply_provider(&inner.ai, input)
}

pub fn delete_provider(inner: &Inner, provider_id: &str) -> Result<AiConfigPublic, String> {
    config::delete_provider(&inner.ai, provider_id)
}

pub fn clear_key(inner: &Inner, provider_id: &str) -> Result<AiConfigPublic, String> {
    config::clear_key(&inner.ai, provider_id)
}

pub async fn list_models(
    inner: &Inner,
    provider_id: Option<String>,
) -> Result<Vec<AiModel>, String> {
    models::list_models(&inner.ai, provider_id.as_deref()).await
}

pub async fn test_connection(
    inner: &Inner,
    provider_id: Option<String>,
) -> Result<AiTestResult, String> {
    models::test_connection(&inner.ai, provider_id.as_deref()).await
}

pub async fn ask(
    inner: &Inner,
    node_id: NodeId,
    question: Option<String>,
    mode: AiMode,
) -> Result<AiAnswer, String> {
    let config = inner
        .ai
        .config
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    if !config.enabled {
        return Err("The AI assistant is disabled. Enable it in Settings.".to_string());
    }
    if !config.consent {
        return Err("Confirm the privacy notice in Settings before asking the AI.".to_string());
    }
    let provider = config
        .active()
        .cloned()
        .ok_or("No AI provider configured.")?;
    let model = provider
        .model
        .clone()
        .ok_or_else(|| format!("Select a model for {}.", provider.name))?;
    let key = if provider.auth.requires_key() {
        Some(
            key_store::get_key(&provider.id)?
                .ok_or_else(|| format!("Save the API key for {}.", provider.name))?,
        )
    } else {
        None
    };

    let built = {
        let guard = inner.tree.read().map_err(|error| error.to_string())?;
        let tree = guard.as_ref().ok_or("Run a scan first.")?;
        context::build(tree, node_id, config.redact_paths)?
    };

    let question = question
        .map(|value| value.trim().chars().take(500).collect::<String>())
        .filter(|value| !value.is_empty());

    let cache_key = cache::key(&[
        prompt::PROMPT_VERSION,
        &provider.id,
        &format!("{:?}", provider.kind),
        &provider.base_url,
        &model,
        provider.model_plan.as_deref().unwrap_or(""),
        mode.as_str(),
        question.as_deref().unwrap_or(""),
        &built.path,
        &built.size.to_string(),
        &built.modified.unwrap_or(0).to_string(),
        &format!("{:?}", built.local_risk),
        &built.json,
    ]);

    if let Some(mut cached) = inner
        .ai
        .cache
        .lock()
        .map_err(|error| error.to_string())?
        .get(cache_key)
    {
        cached.cached = true;
        cached.provider_name = provider.name.clone();
        return Ok(cached);
    }

    let messages = vec![
        client::ChatMessage {
            role: "system".to_string(),
            content: prompt::system_prompt().to_string(),
        },
        client::ChatMessage {
            role: "user".to_string(),
            content: prompt::user_prompt(mode, question.as_deref(), &built.json),
        },
    ];

    let target = client::ChatTarget {
        kind: provider.kind,
        base_url: &provider.base_url,
        auth: provider.auth,
        key: key.as_deref(),
        model: &model,
        model_plan: provider.model_plan.as_deref(),
    };
    let content = client::chat(
        &inner.ai.client,
        &target,
        &inner.ai.session_id,
        messages,
        Some(900),
    )
    .await?;

    let mut answer = parse::parse(&content, &model, built.local_risk);
    answer.provider_name = provider.name.clone();
    parse::enforce_local_safety(&mut answer);
    inner
        .ai
        .cache
        .lock()
        .map_err(|error| error.to_string())?
        .insert(cache_key, answer.clone());
    Ok(answer)
}
