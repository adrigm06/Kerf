use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::key_store;
use super::AiState;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiModel {
    pub id: String,
    pub name: String,
    /// "opencode" for pay-as-you-go, "opencode-go" for the Go subscription.
    pub provider: String,
    pub context: Option<u64>,
    pub free: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiConfig {
    pub enabled: bool,
    pub consent: bool,
    pub model: Option<String>,
    pub model_provider: Option<String>,
    pub redact_paths: bool,
    pub models: Vec<AiModel>,
    pub models_fetched_at: Option<i64>,
}

impl Default for AiConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            consent: false,
            model: None,
            model_provider: None,
            redact_paths: true,
            models: Vec::new(),
            models_fetched_at: None,
        }
    }
}

impl AiConfig {
    pub fn sanitize(&mut self) {
        self.model = self
            .model
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);

        let provider = self
            .model_provider
            .as_deref()
            .map(str::trim)
            .unwrap_or_default();
        self.model_provider = match provider {
            "opencode" | "opencode-go" => Some(provider.to_string()),
            _ if self.model.is_some() => Some("opencode".to_string()),
            _ => None,
        };

        let mut seen = Vec::new();
        self.models.retain(|model| {
            if model.id.trim().is_empty() || model.name.trim().is_empty() {
                return false;
            }
            if model.provider != "opencode" && model.provider != "opencode-go" {
                return false;
            }
            let key = format!("{}::{}", model.provider, model.id);
            if seen.contains(&key) {
                return false;
            }
            seen.push(key);
            true
        });
        self.models.truncate(300);
        self.models.sort_by(|a, b| {
            a.provider
                .cmp(&b.provider)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiConfigInput {
    pub enabled: bool,
    pub consent: bool,
    pub model: Option<String>,
    pub model_provider: Option<String>,
    pub redact_paths: bool,
    pub api_key: Option<String>,
}

impl Default for AiConfigInput {
    fn default() -> Self {
        Self {
            enabled: false,
            consent: false,
            model: None,
            model_provider: None,
            redact_paths: true,
            api_key: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConfigPublic {
    pub enabled: bool,
    pub consent: bool,
    pub has_key: bool,
    pub key_hint: Option<String>,
    pub model: Option<String>,
    pub model_provider: Option<String>,
    pub redact_paths: bool,
    pub models: Vec<AiModel>,
}

pub fn load(path: &Path) -> AiConfig {
    let mut config = fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str::<AiConfig>(&text).ok())
        .unwrap_or_default();
    config.sanitize();
    config
}

pub fn save(path: &Path, config: &AiConfig) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let json = serde_json::to_string_pretty(config).map_err(|error| error.to_string())?;
    fs::write(path, json).map_err(|error| error.to_string())
}

pub fn public(config: &AiConfig) -> AiConfigPublic {
    let key = key_store::get_key().ok().flatten();
    AiConfigPublic {
        enabled: config.enabled,
        consent: config.consent,
        has_key: key.is_some(),
        key_hint: key.as_deref().map(key_store::hint),
        model: config.model.clone(),
        model_provider: config.model_provider.clone(),
        redact_paths: config.redact_paths,
        models: config.models.clone(),
    }
}

pub fn apply_input(state: &AiState, input: AiConfigInput) -> Result<AiConfigPublic, String> {
    let key_changed = match input.api_key.as_deref().map(str::trim) {
        Some(key) if !key.is_empty() => {
            key_store::set_key(key)?;
            true
        }
        _ => false,
    };

    let mut config = state
        .config
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    if key_changed {
        config.models.clear();
        config.models_fetched_at = None;
        config.model = None;
        config.model_provider = None;
    }

    config.enabled = input.enabled;
    config.consent = input.consent;
    config.redact_paths = input.redact_paths;
    if !key_changed {
        if input.model.is_some() {
            config.model = input.model;
        }
        if input.model_provider.is_some() {
            config.model_provider = input.model_provider;
        }
    }
    config.sanitize();

    if config.enabled && !config.consent {
        return Err("Confirm the privacy notice before enabling the AI assistant.".to_string());
    }
    if config.enabled && key_store::get_key()?.is_none() {
        return Err("Save your OpenCode API key before enabling the AI assistant.".to_string());
    }

    save(&state.config_path, &config)?;
    *state.config.lock().map_err(|error| error.to_string())? = config.clone();
    state
        .cache
        .lock()
        .map_err(|error| error.to_string())?
        .clear();
    Ok(public(&config))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_keeps_only_supported_providers() {
        let mut config = AiConfig {
            model: Some("  glm-5.3  ".to_string()),
            model_provider: Some("other".to_string()),
            models: vec![
                AiModel {
                    id: "glm-5.3".into(),
                    name: "GLM 5.3".into(),
                    provider: "opencode".into(),
                    context: None,
                    free: false,
                },
                AiModel {
                    id: "glm-5.3".into(),
                    name: "GLM 5.3".into(),
                    provider: "opencode".into(),
                    context: None,
                    free: false,
                },
                AiModel {
                    id: "bad".into(),
                    name: "Bad".into(),
                    provider: "other".into(),
                    context: None,
                    free: false,
                },
            ],
            ..Default::default()
        };
        config.sanitize();
        assert_eq!(config.model.as_deref(), Some("glm-5.3"));
        assert_eq!(config.model_provider.as_deref(), Some("opencode"));
        assert_eq!(config.models.len(), 1);
    }

    #[test]
    fn default_is_private_and_off() {
        let config = AiConfig::default();
        assert!(!config.enabled);
        assert!(!config.consent);
        assert!(config.redact_paths);
    }

    #[test]
    fn input_default_redacts_paths() {
        assert!(AiConfigInput::default().redact_paths);
    }
}
