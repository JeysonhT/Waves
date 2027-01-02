use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::library::Track;

const SESSION_FILE: &str = "session.json";

fn default_volume() -> f32 {
    0.8
}

fn default_theme() -> String {
    "nothing".to_owned()
}

/// Una entrada de la cola de reproducción. El `id` permite distinguir copias
/// de una misma pista dentro de la cola.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueItem {
    pub id: String,
    pub track: Track,
}

/// Sesión que Waves recuerda entre arranques: última carpeta abierta,
/// cola de reproducción, pista activa, posición, volumen y tema visual.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PlayerSession {
    pub folder: Option<String>,
    pub queue: Vec<QueueItem>,
    pub current_index: Option<usize>,
    pub track: Option<Track>,
    pub position_ms: u64,
    #[serde(default = "default_volume")]
    pub volume: f32,
    /// Identificador del tema visual (`nothing`, `catppuccin` o `gruvbox`).
    #[serde(default = "default_theme")]
    pub theme: String,
}

impl Default for PlayerSession {
    fn default() -> Self {
        Self {
            folder: None,
            queue: Vec::new(),
            current_index: None,
            track: None,
            position_ms: 0,
            volume: default_volume(),
            theme: default_theme(),
        }
    }
}

#[tauri::command]
pub async fn load_player_session(app: AppHandle) -> Result<Option<PlayerSession>, String> {
    let path = session_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || read_session(&path))
        .await
        .map_err(|error| format!("La carga de la sesión se interrumpió: {error}"))?
}

#[tauri::command]
pub async fn save_player_session(app: AppHandle, session: PlayerSession) -> Result<(), String> {
    let path = session_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || write_session(&path, &session))
        .await
        .map_err(|error| format!("El guardado de la sesión se interrumpió: {error}"))?
}

fn session_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|folder| folder.join(SESSION_FILE))
        .map_err(|error| {
            format!("No se pudo obtener la carpeta de datos de la aplicación: {error}")
        })
}

fn read_session(path: &Path) -> Result<Option<PlayerSession>, String> {
    let contents = match fs::read_to_string(path) {
        Ok(contents) => contents,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("No se pudo leer la sesión guardada: {error}")),
    };
    if contents.trim().is_empty() {
        return Ok(None);
    }
    serde_json::from_str(&contents)
        .map(Some)
        .map_err(|error| format!("La sesión guardada no es válida: {error}"))
}

fn write_session(path: &Path, session: &PlayerSession) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("No se pudo crear la carpeta de datos: {error}"))?;
    }
    let bytes = serde_json::to_vec_pretty(session)
        .map_err(|error| format!("No se pudo serializar la sesión: {error}"))?;

    // Escritura atómica: primero el temporal y luego el reemplazo, para no
    // dejar un JSON a medias si la aplicación se cierra a mitad del guardado.
    let temporary = path.with_extension("json.tmp");
    fs::write(&temporary, &bytes)
        .map_err(|error| format!("No se pudo guardar la sesión: {error}"))?;
    if fs::rename(&temporary, path).is_err() {
        fs::write(path, &bytes)
            .map_err(|error| format!("No se pudo guardar la sesión: {error}"))?;
        let _ = fs::remove_file(&temporary);
    }
    Ok(())
}

#[cfg(test)]
mod tests;
