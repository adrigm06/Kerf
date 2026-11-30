use std::collections::HashSet;
use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::key_store;
use super::AiState;

pub const OPENCODE_ID: &str = "opencode";
pub const OPENCODE_BASE_URL: &str = "https://opencode.ai/inference";
const MAX_PROVIDERS: usize = 20;
const MAX_MODELS: usize = 500;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
#[allow(clippy::enum_variant_names)]
pub enum ProviderKind {
    OpenCode,
    #[default]
    OpenAiCompatible,
    OpenAiResponses,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum AuthKind {
    #[default]
    Bearer,
    ApiKey,
    None,
}

impl AuthKind {
    pub fn requires_key(self) -> bool {
        !matches!(self, Self::None)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiModel {
    pub id: String,
    pub name: String,
    /// OpenCode plan ("opencode"/"opencode-go") or the provider id.
    pub provider: String,
    pub context: Option<u64>,
    pub free: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiProvider {
    pub id: String,
    pub name: String,
    pub kind: ProviderKind,
    pub base_url: String,
    pub auth: AuthKind,
    pub model: Option<String>,
    /// OpenCode only: "opencode" (pay-as-you-go) or "opencode-go".
    pub model_plan: Option<String>,
    pub models: Vec<AiModel>,
    pub models_fetched_at: Option<i64>,
    pub is_local: bool,
}

impl Default for AiProvider {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            kind: ProviderKind::OpenAiCompatible,
            base_url: String::new(),
            auth: AuthKind::Bearer,
            model: None,
            model_plan: None,
            models: Vec::new(),
            models_fetched_at: None,
            is_local: false,
        }
    }
}

impl AiProvider {
    pub fn opencode() -> Self {
        Self {
            id: OPENCODE_ID.to_string(),
            name: "OpenCode".to_string(),
            kind: ProviderKind::OpenCode,
            base_url: OPENCODE_BASE_URL.to_string(),
            auth: AuthKind::Bearer,
            model: None,
            model_plan: None,
            models: Vec::new(),
            models_fetched_at: None,
            is_local: false,
        }
    }

    fn sanitize(&mut self, index: usize) {
        self.id = self.id.trim().to_string();
        if self.kind == ProviderKind::OpenCode {
            self.id = OPENCODE_ID.to_string();
            self.name = "OpenCode".to_string();
            self.base_url = OPENCODE_BASE_URL.to_string();
            self.auth = AuthKind::Bearer;
            self.is_local = false;
            self.model_plan = match self.model_plan.as_deref() {
                Some("opencode") => Some("opencode".to_string()),
                Some("opencode-go") => Some("opencode-go".to_string()),
                _ => None,
            };
            if self.model_plan.is_none() {
                if let Some(model) = self.model.as_deref() {
                    if let Some(entry) = self.models.iter().find(|entry| {
                        entry.id == model
                            && (entry.provider == "opencode" || entry.provider == "opencode-go")
                    }) {
                        self.model_plan = Some(entry.provider.clone());
                    }
                }
            }
        } else {
            if self.id == OPENCODE_ID {
                self.id = format!("custom-{index}");
            }
            self.base_url = self.base_url.trim().trim_end_matches('/').to_string();
            if is_local_host(&self.base_url) {
                self.is_local = true;
            }
            self.model_plan = None;
        }

        if self.id.is_empty() {
            self.id = format!("custom-{index}");
        }
        self.name = self.name.trim().to_string();
        if self.name.is_empty() {
            self.name = self.id.clone();
        }
        self.model = self
            .model
            .as_deref()
            .map(str::trim)
            .filter(|model| !model.is_empty())
            .map(str::to_string);

        let mut models = Vec::new();
        let mut seen = HashSet::new();
        for mut model in std::mem::take(&mut self.models) {
            model.id = model.id.trim().to_string();
            model.name = model.name.trim().to_string();
            if model.id.is_empty() || !seen.insert(model.id.clone()) {
                continue;
            }
            if model.name.is_empty() {
                model.name = model.id.clone();
            }
            if model.provider.trim().is_empty() {
                model.provider = self.id.clone();
            }
            models.push(model);
        }
        models.truncate(MAX_MODELS);
        models.sort_by(|a, b| {
            a.name
                .to_lowercase()
                .cmp(&b.name.to_lowercase())
                .then_with(|| a.id.cmp(&b.id))
        });
        self.models = models;
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiConfig {
    pub enabled: bool,
    pub consent: bool,
    pub redact_paths: bool,
    pub active_provider: String,
    pub providers: Vec<AiProvider>,
}

impl Default for AiConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            consent: false,
            redact_paths: true,
            active_provider: OPENCODE_ID.to_string(),
            providers: vec![AiProvider::opencode()],
        }
    }
}

impl AiConfig {
    pub fn sanitize(&mut self) {
        self.providers.truncate(MAX_PROVIDERS);
        for (index, provider) in self.providers.iter_mut().enumerate() {
            provider.sanitize(index);
        }
        let mut seen = HashSet::new();
        self.providers
            .retain(|provider| seen.insert(provider.id.clone()));
        if self.providers.is_empty() {
            self.providers.push(AiProvider::opencode());
        }
        if !self
            .providers
            .iter()
            .any(|provider| provider.id == self.active_provider)
        {
            self.active_provider = self.providers[0].id.clone();
        }
    }

    pub fn active(&self) -> Option<&AiProvider> {
        self.providers
            .iter()
            .find(|provider| provider.id == self.active_provider)
            .or_else(|| self.providers.first())
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderPublic {
    pub id: String,
    pub name: String,
    pub kind: ProviderKind,
    pub base_url: String,
    pub auth: AuthKind,
    pub model: Option<String>,
    pub model_plan: Option<String>,
    pub models: Vec<AiModel>,
    pub is_local: bool,
    pub has_key: bool,
    pub key_hint: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConfigPublic {
    pub enabled: bool,
    pub consent: bool,
    pub redact_paths: bool,
    pub active_provider: String,
    pub providers: Vec<AiProviderPublic>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiConfigInput {
    pub enabled: bool,
    pub consent: bool,
    pub redact_paths: bool,
    pub active_provider: String,
}

impl Default for AiConfigInput {
    fn default() -> Self {
        Self {
            enabled: false,
            consent: false,
            redact_paths: true,
            active_provider: OPENCODE_ID.to_string(),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiProviderInput {
    pub id: Option<String>,
    pub name: String,
    pub kind: ProviderKind,
    pub base_url: String,
    pub auth: AuthKind,
    pub model: Option<String>,
    pub model_plan: Option<String>,
    pub is_local: bool,
    pub api_key: Option<String>,
}

impl Default for AiProviderInput {
    fn default() -> Self {
        Self {
            id: None,
            name: String::new(),
            kind: ProviderKind::OpenAiCompatible,
            base_url: String::new(),
            auth: AuthKind::Bearer,
            model: None,
            model_plan: None,
            is_local: false,
            api_key: None,
        }
    }
}

pub fn load(path: &Path) -> AiConfig {
    let Ok(text) = fs::read_to_string(path) else {
        return AiConfig::default();
    };
    let value = serde_json::from_str::<Value>(&text).ok();
    let mut config = match &value {
        // The first AI version stored a single OpenCode configuration at the top
        // level. Migrate it into the provider list without losing its key/model.
        Some(value) if value.get("providers").is_none() => {
            let mut config = AiConfig::default();
            if let Some(enabled) = value.get("enabled").and_then(Value::as_bool) {
                config.enabled = enabled;
            }
            if let Some(consent) = value.get("consent").and_then(Value::as_bool) {
                config.consent = consent;
            }
            if let Some(redact) = value.get("redactPaths").and_then(Value::as_bool) {
                config.redact_paths = redact;
            }
            let opencode = &mut config.providers[0];
            opencode.model = value
                .get("model")
                .and_then(Value::as_str)
                .map(str::to_string);
            opencode.model_plan = value
                .get("modelProvider")
                .and_then(Value::as_str)
                .map(str::to_string);
            opencode.models = value
                .get("models")
                .and_then(|models| serde_json::from_value(models.clone()).ok())
                .unwrap_or_default();
            config
        }
        _ => serde_json::from_str::<AiConfig>(&text).unwrap_or_default(),
    };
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
    AiConfigPublic {
        enabled: config.enabled,
        consent: config.consent,
        redact_paths: config.redact_paths,
        active_provider: config.active_provider.clone(),
        providers: config
            .providers
            .iter()
            .map(|provider| {
                let key = key_store::get_key(&provider.id).ok().flatten();
                AiProviderPublic {
                    id: provider.id.clone(),
                    name: provider.name.clone(),
                    kind: provider.kind,
                    base_url: provider.base_url.clone(),
                    auth: provider.auth,
                    model: provider.model.clone(),
                    model_plan: provider.model_plan.clone(),
                    models: provider.models.clone(),
                    is_local: provider.is_local,
                    has_key: key.is_some(),
                    key_hint: key.as_deref().map(key_store::hint),
                }
            })
            .collect(),
    }
}

pub fn apply_config(state: &AiState, input: AiConfigInput) -> Result<AiConfigPublic, String> {
    let mut config = state
        .config
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    config.enabled = input.enabled;
    config.consent = input.consent;
    config.redact_paths = input.redact_paths;
    if !input.active_provider.trim().is_empty() {
        config.active_provider = input.active_provider.trim().to_string();
    }
    config.sanitize();

    if config.enabled {
        if !config.consent {
            return Err("Confirm the privacy notice before enabling the AI assistant.".to_string());
        }
        let provider = config.active().ok_or("No AI provider configured.")?.clone();
        if provider.auth.requires_key() && key_store::get_key(&provider.id)?.is_none() {
            return Err(format!("Save the API key for {}.", provider.name));
        }
        if provider.model.is_none() {
            return Err(format!("Select a model for {}.", provider.name));
        }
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

pub fn apply_provider(state: &AiState, input: AiProviderInput) -> Result<AiConfigPublic, String> {
    let mut config = state
        .config
        .lock()
        .map_err(|error| error.to_string())?
        .clone();

    let requested_id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|id| !id.is_empty());
    let target_id = if input.kind == ProviderKind::OpenCode {
        OPENCODE_ID.to_string()
    } else {
        requested_id
            .map(str::to_string)
            .unwrap_or_else(|| format!("custom-{}", chrono::Utc::now().timestamp_millis()))
    };

    let index = match config
        .providers
        .iter()
        .position(|provider| provider.id == target_id)
    {
        Some(index) => index,
        None => {
            config.providers.push(AiProvider {
                id: target_id.clone(),
                ..Default::default()
            });
            config.providers.len() - 1
        }
    };

    let base_url = validate_base_url(&input.base_url, input.kind)?;
    let provider = &mut config.providers[index];
    provider.id = target_id;
    provider.name = input.name.trim().to_string();
    provider.kind = input.kind;
    provider.base_url = base_url;
    provider.auth = if input.kind == ProviderKind::OpenCode {
        AuthKind::Bearer
    } else {
        input.auth
    };
    provider.is_local = if input.kind == ProviderKind::OpenCode {
        false
    } else {
        input.is_local || is_local_host(&provider.base_url)
    };
    provider.model = input
        .model
        .as_deref()
        .map(str::trim)
        .filter(|model| !model.is_empty())
        .map(str::to_string);
    provider.model_plan = input
        .model_plan
        .as_deref()
        .map(str::trim)
        .filter(|plan| !plan.is_empty())
        .map(str::to_string);

    if let Some(key) = input
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|key| !key.is_empty())
    {
        key_store::set_key(&provider.id, key)?;
    }

    provider.sanitize(index);
    config.sanitize();
    if !config
        .providers
        .iter()
        .any(|provider| provider.id == config.active_provider)
    {
        config.active_provider = config.providers[0].id.clone();
    }
    if config.enabled && !active_ready(&config) {
        config.enabled = false;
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

pub fn delete_provider(state: &AiState, provider_id: &str) -> Result<AiConfigPublic, String> {
    let mut config = state
        .config
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    if config.providers.len() <= 1 {
        return Err("Keep at least one AI provider.".to_string());
    }
    let before = config.providers.len();
    config
        .providers
        .retain(|provider| provider.id != provider_id);
    if config.providers.len() == before {
        return Err("Provider not found.".to_string());
    }
    key_store::delete_key(provider_id)?;
    config.sanitize();
    if config.enabled && !active_ready(&config) {
        config.enabled = false;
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

pub fn clear_key(state: &AiState, provider_id: &str) -> Result<AiConfigPublic, String> {
    key_store::delete_key(provider_id)?;
    let mut config = state
        .config
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    if let Some(provider) = config
        .providers
        .iter_mut()
        .find(|provider| provider.id == provider_id)
    {
        provider.model = None;
        provider.model_plan = None;
        provider.models.clear();
        provider.models_fetched_at = None;
    }
    if config.active_provider == provider_id {
        config.enabled = false;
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

pub fn set_models(state: &AiState, provider_id: &str, models: Vec<AiModel>) -> Result<(), String> {
    let mut config = state
        .config
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    let index = config
        .providers
        .iter()
        .position(|provider| provider.id == provider_id)
        .ok_or("Provider not found.")?;
    config.providers[index].models = models;
    config.providers[index].models_fetched_at = Some(chrono::Utc::now().timestamp());
    config.providers[index].sanitize(index);
    config.sanitize();
    save(&state.config_path, &config)?;
    *state.config.lock().map_err(|error| error.to_string())? = config;
    Ok(())
}

fn active_ready(config: &AiConfig) -> bool {
    config.active().is_some_and(|provider| {
        (!provider.auth.requires_key() || key_store::get_key(&provider.id).ok().flatten().is_some())
            && provider.model.is_some()
    })
}

pub fn is_local_host(url: &str) -> bool {
    let Ok(parsed) = url::Url::parse(url) else {
        return false;
    };
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let host = host.trim_matches(['[', ']']).to_ascii_lowercase();
    if host == "localhost" || host == "127.0.0.1" || host == "::1" || host.ends_with(".local") {
        return true;
    }
    if host.starts_with("10.") || host.starts_with("192.168.") {
        return true;
    }
    if let Some(second) = host
        .strip_prefix("172.")
        .and_then(|rest| rest.split('.').next())
    {
        if let Ok(octet) = second.parse::<u8>() {
            return (16..=31).contains(&octet);
        }
    }
    false
}

pub fn validate_base_url(raw: &str, kind: ProviderKind) -> Result<String, String> {
    if kind == ProviderKind::OpenCode {
        return Ok(OPENCODE_BASE_URL.to_string());
    }
    let raw = raw.trim();
    if raw.is_empty() {
        return Err(
            "Enter the provider base URL (for example https://api.openai.com/v1).".to_string(),
        );
    }
    let candidate = if raw.contains("://") {
        raw.to_string()
    } else if is_local_host(&format!("http://{raw}")) {
        format!("http://{raw}")
    } else {
        format!("https://{raw}")
    };
    let parsed =
        url::Url::parse(&candidate).map_err(|_| "That base URL is not valid.".to_string())?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("Only HTTP or HTTPS base URLs are supported.".to_string());
    }
    if parsed.scheme() == "http" && !is_local_host(&candidate) {
        return Err(
            "HTTP is only allowed for localhost or private LAN addresses. Use HTTPS for remote providers."
                .to_string(),
        );
    }
    Ok(candidate.trim_end_matches('/').to_string())
}

pub fn chat_url(base_url: &str, kind: ProviderKind) -> String {
    let base = base_url.trim().trim_end_matches('/');
    let suffix = if kind == ProviderKind::OpenAiResponses {
        "/responses"
    } else {
        "/chat/completions"
    };
    if base.ends_with(suffix) {
        base.to_string()
    } else {
        format!("{base}{suffix}")
    }
}

pub fn models_url(base_url: &str) -> String {
    let base = base_url.trim().trim_end_matches('/');
    if base.ends_with("/models") {
        return base.to_string();
    }
    if let Some(base) = base.strip_suffix("/chat/completions") {
        return format!("{base}/models");
    }
    if let Some(base) = base.strip_suffix("/responses") {
        return format!("{base}/models");
    }
    format!("{base}/models")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_config_has_opencode() {
        let config = AiConfig::default();
        assert_eq!(config.active_provider, OPENCODE_ID);
        assert_eq!(config.providers.len(), 1);
        assert_eq!(config.providers[0].kind, ProviderKind::OpenCode);
        assert!(config.redact_paths);
        assert!(!config.enabled);
    }

    #[test]
    fn legacy_config_migrates_to_opencode_provider() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ai.json");
        std::fs::write(
            &path,
            r#"{
              "enabled": true,
              "consent": true,
              "model": "glm-5.3",
              "modelProvider": "opencode",
              "redactPaths": true,
              "models": [
                {"id":"glm-5.3","name":"GLM 5.3","provider":"opencode","context":200000,"free":false}
              ]
            }"#,
        )
        .unwrap();
        let config = load(&path);
        assert_eq!(config.providers.len(), 1);
        let provider = &config.providers[0];
        assert_eq!(provider.kind, ProviderKind::OpenCode);
        assert_eq!(provider.model.as_deref(), Some("glm-5.3"));
        assert_eq!(provider.model_plan.as_deref(), Some("opencode"));
        assert_eq!(provider.models.len(), 1);
    }

    #[test]
    fn sanitize_dedupes_and_keeps_active() {
        let mut config = AiConfig::default();
        config.providers.push(AiProvider {
            id: "local".into(),
            name: "Local".into(),
            kind: ProviderKind::OpenAiCompatible,
            base_url: "http://localhost:1234/v1".into(),
            auth: AuthKind::None,
            model: Some("qwen".into()),
            ..Default::default()
        });
        config.providers.push(AiProvider {
            id: "local".into(),
            name: "Local duplicate".into(),
            ..Default::default()
        });
        config.active_provider = "missing".into();
        config.sanitize();
        assert_eq!(config.providers.len(), 2);
        assert!(config.providers.iter().any(|p| p.id == "local"));
        assert_eq!(config.active_provider, OPENCODE_ID);
    }

    #[test]
    fn opencode_provider_is_forced() {
        let mut provider = AiProvider {
            id: "whatever".into(),
            name: "Whatever".into(),
            kind: ProviderKind::OpenCode,
            base_url: "http://evil.example".into(),
            auth: AuthKind::None,
            ..Default::default()
        };
        provider.sanitize(0);
        assert_eq!(provider.id, OPENCODE_ID);
        assert_eq!(provider.base_url, OPENCODE_BASE_URL);
        assert_eq!(provider.auth, AuthKind::Bearer);
        assert!(!provider.is_local);
    }

    #[test]
    fn urls_are_joined_without_duplication() {
        assert_eq!(
            chat_url("https://api.openai.com/v1", ProviderKind::OpenAiCompatible),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            chat_url(
                "https://api.openai.com/v1/chat/completions",
                ProviderKind::OpenAiCompatible
            ),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            chat_url("https://api.openai.com/v1", ProviderKind::OpenAiResponses),
            "https://api.openai.com/v1/responses"
        );
        assert_eq!(
            models_url("https://api.openai.com/v1"),
            "https://api.openai.com/v1/models"
        );
        assert_eq!(
            models_url("https://api.openai.com/v1/chat/completions"),
            "https://api.openai.com/v1/models"
        );
    }

    #[test]
    fn http_is_only_allowed_locally() {
        assert!(
            validate_base_url("http://localhost:11434/v1", ProviderKind::OpenAiCompatible).is_ok()
        );
        assert!(validate_base_url(
            "http://192.168.1.20:1234/v1",
            ProviderKind::OpenAiCompatible
        )
        .is_ok());
        assert!(
            validate_base_url("http://api.example.com/v1", ProviderKind::OpenAiCompatible).is_err()
        );
        assert!(
            validate_base_url("https://api.example.com/v1", ProviderKind::OpenAiCompatible).is_ok()
        );
    }

    #[test]
    fn schemes_are_inferred_for_common_inputs() {
        assert_eq!(
            validate_base_url("api.example.com/v1", ProviderKind::OpenAiCompatible).unwrap(),
            "https://api.example.com/v1"
        );
        assert_eq!(
            validate_base_url("localhost:1234/v1", ProviderKind::OpenAiCompatible).unwrap(),
            "http://localhost:1234/v1"
        );
    }

    #[test]
    fn local_provider_is_ready_without_a_key() {
        let mut config = AiConfig::default();
        let mut local = AiProvider {
            id: "local".into(),
            name: "Local".into(),
            kind: ProviderKind::OpenAiCompatible,
            base_url: "http://localhost:1234/v1".into(),
            auth: AuthKind::None,
            model: Some("qwen".into()),
            ..Default::default()
        };
        local.sanitize(1);
        config.providers.push(local);
        config.active_provider = "local".into();
        assert!(active_ready(&config));
    }

    #[test]
    fn local_hosts_are_detected() {
        assert!(is_local_host("http://localhost:11434/v1"));
        assert!(is_local_host("http://127.0.0.1:1234/v1"));
        assert!(is_local_host("http://10.0.0.5:8000"));
        assert!(is_local_host("http://172.20.0.1:8000"));
        assert!(!is_local_host("https://api.openai.com/v1"));
    }
}
