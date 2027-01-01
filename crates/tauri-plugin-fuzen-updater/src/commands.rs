//! Tauri command handlers exposed under `plugin:fuzen-updater|*`.

use tauri::{AppHandle, Manager, Runtime};

use crate::channel::UpdateChannel;
use crate::state_machine::{self, UpdaterState};
use crate::types::{UpdateMode, UpdaterApplyResult, UpdaterSnapshot};

#[tauri::command]
pub async fn get_state<R: Runtime>(app: AppHandle<R>) -> Result<UpdaterSnapshot, String> {
    let state = app
        .try_state::<UpdaterState>()
        .ok_or_else(|| "Updater plugin is not initialized.".to_owned())?;
    Ok(state.snapshot())
}

#[tauri::command]
pub async fn set_mode<R: Runtime>(
    app: AppHandle<R>,
    mode: UpdateMode,
) -> Result<UpdaterSnapshot, String> {
    let state = app
        .try_state::<UpdaterState>()
        .ok_or_else(|| "Updater plugin is not initialized.".to_owned())?;
    Ok(state.set_mode(&app, mode))
}

#[tauri::command]
pub async fn check_now<R: Runtime>(app: AppHandle<R>) -> Result<UpdaterSnapshot, String> {
    state_machine::check_now(&app, true).await
}

#[tauri::command]
pub async fn download_update<R: Runtime>(app: AppHandle<R>) -> Result<UpdaterSnapshot, String> {
    state_machine::download_update(&app, false).await
}

#[tauri::command]
pub async fn cancel_download<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let state = app
        .try_state::<UpdaterState>()
        .ok_or_else(|| "Updater plugin is not initialized.".to_owned())?;
    state.cancel_download(&app);
    Ok(())
}

#[tauri::command]
pub async fn apply_update<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    state_machine::apply_update(&app, false).await
}

#[tauri::command]
pub async fn consume_last_result<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Option<UpdaterApplyResult>, String> {
    let state = app
        .try_state::<UpdaterState>()
        .ok_or_else(|| "Updater plugin is not initialized.".to_owned())?;
    Ok(state.consume_last_result(&app))
}

#[tauri::command]
pub async fn switch_to_portable<R: Runtime>(app: AppHandle<R>) -> Result<UpdaterSnapshot, String> {
    state_machine::switch_to_portable(&app).await
}

#[tauri::command]
pub async fn repair_installation<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    state_machine::repair_installation(&app).await
}

#[tauri::command]
pub async fn set_token<R: Runtime>(
    app: AppHandle<R>,
    token: String,
) -> Result<UpdaterSnapshot, String> {
    state_machine::set_token(&app, token).await
}

#[tauri::command]
pub async fn clear_token<R: Runtime>(app: AppHandle<R>) -> Result<UpdaterSnapshot, String> {
    let state = app
        .try_state::<UpdaterState>()
        .ok_or_else(|| "Updater plugin is not initialized.".to_owned())?;
    state.clear_token(&app)
}

#[tauri::command]
pub async fn set_channel<R: Runtime>(
    app: AppHandle<R>,
    channel: UpdateChannel,
) -> Result<UpdaterSnapshot, String> {
    state_machine::set_channel(&app, channel).await
}

#[tauri::command]
pub async fn go_back_to_stable<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    state_machine::go_back_to_stable(&app).await
}
