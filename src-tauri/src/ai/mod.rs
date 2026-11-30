mod cache;
mod client;
mod config;
mod context;
mod key_store;
mod models;
mod parse;
mod prompt;

pub use config::{AiConfig, AiConfigInput, AiConfigPublic, AiModel};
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
    config::apply_input(&inner.ai, input)
}

pub fn clear_key(inner: &Inner) -> Result<AiConfigPublic, String> {
    key_store::delete_key()?;
    let mut config = inner.ai.config.lock().map_err(|error| error.to_string())?;
    config.models.clear();
    config.models_fetched_at = None;
    config.model = None;
    config.model_provider = None;
    config.enabled = false;
    config::save(&inner.ai.config_path, &config)?;
    inner
        .ai
        .cache
        .lock()
        .map_err(|error| error.to_string())?
        .clear();
    Ok(config::public(&config))
}

pub async fn list_models(inner: &Inner) -> Result<Vec<AiModel>, String> {
    models::list_models(&inner.ai).await
}

pub async fn test_connection(inner: &Inner) -> Result<AiTestResult, String> {
    models::test_connection(&inner.ai).await
}

pub async fn ask(
    inner: &Inner,
    node_id: NodeId,
    question: Option<String>,
    mode: AiMode,
) -> Result<AiAnswer, String> {
    let (config, key) = {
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
        if config.model.is_none() {
            return Err("Select an OpenCode model in Settings.".to_string());
        }
        let key = key_store::get_key()?.ok_or("Save your OpenCode API key in Settings.")?;
        (config, key)
    };

    let built = {
        let guard = inner.tree.read().map_err(|error| error.to_string())?;
        let tree = guard.as_ref().ok_or("Run a scan first.")?;
        context::build(tree, node_id, config.redact_paths)?
    };

    let question = question
        .map(|value| value.trim().chars().take(500).collect::<String>())
        .filter(|value| !value.is_empty());
    let model = config.model.clone().unwrap_or_default();
    let provider = config
        .model_provider
        .clone()
        .unwrap_or_else(|| "opencode".to_string());

    let cache_key = cache::key(&[
        prompt::PROMPT_VERSION,
        &model,
        &provider,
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

    let content = client::chat(
        &inner.ai.client,
        &key,
        &model,
        &provider,
        &inner.ai.session_id,
        messages,
        Some(900),
    )
    .await?;

    let mut answer = parse::parse(&content, &model, built.local_risk);
    parse::enforce_local_safety(&mut answer);
    inner
        .ai
        .cache
        .lock()
        .map_err(|error| error.to_string())?
        .insert(cache_key, answer.clone());
    Ok(answer)
}
