use disk_core::model::NodeId;
use tauri::State;

use crate::ai::{self, AiAnswer, AiConfigInput, AiConfigPublic, AiMode, AiModel, AiTestResult};
use crate::state::AppState;

#[tauri::command]
pub fn get_ai_config(state: State<'_, AppState>) -> Result<AiConfigPublic, String> {
    ai::public_config(&state.inner)
}

#[tauri::command]
pub fn save_ai_config(
    state: State<'_, AppState>,
    input: AiConfigInput,
) -> Result<AiConfigPublic, String> {
    ai::save_config(&state.inner, input)
}

#[tauri::command]
pub fn clear_ai_key(state: State<'_, AppState>) -> Result<AiConfigPublic, String> {
    ai::clear_key(&state.inner)
}

#[tauri::command]
pub async fn list_ai_models(state: State<'_, AppState>) -> Result<Vec<AiModel>, String> {
    let inner = state.inner.clone();
    ai::list_models(&inner).await
}

#[tauri::command]
pub async fn test_ai_connection(state: State<'_, AppState>) -> Result<AiTestResult, String> {
    let inner = state.inner.clone();
    ai::test_connection(&inner).await
}

#[tauri::command]
pub async fn ask_ai(
    state: State<'_, AppState>,
    node_id: NodeId,
    question: Option<String>,
    mode: Option<String>,
) -> Result<AiAnswer, String> {
    let inner = state.inner.clone();
    let mode = AiMode::parse(mode.as_deref().unwrap_or("explain"));
    ai::ask(&inner, node_id, question, mode).await
}
