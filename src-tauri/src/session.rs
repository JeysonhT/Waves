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

/// Sesión que WaveView recuerda entre arranques: última carpeta abierta,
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
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("waveview-{name}-{unique}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sample_session() -> PlayerSession {
        let track = Track {
            path: "C:\\musica\\Tema.flac".into(),
            file_name: "Tema.flac".into(),
            title: "Tema".into(),
            artist: Some("Artista".into()),
            duration_ms: 180_000,
            format: "FLAC".into(),
            ..Track::default()
        };
        PlayerSession {
            folder: Some("C:\\musica".into()),
            queue: vec![QueueItem {
                id: "q-1".into(),
                track: track.clone(),
            }],
            current_index: Some(0),
            track: Some(track),
            position_ms: 42_500,
            volume: 0.65,
            theme: "gruvbox".into(),
        }
    }

    #[test]
    fn missing_session_returns_none() {
        let dir = temp_dir("session-missing");
        let path = dir.join(SESSION_FILE);
        assert_eq!(read_session(&path).unwrap(), None);
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn writes_and_reads_session_roundtrip() {
        let dir = temp_dir("session-roundtrip");
        let path = dir.join("nested").join(SESSION_FILE);
        let session = sample_session();

        write_session(&path, &session).unwrap();
        assert_eq!(read_session(&path).unwrap(), Some(session.clone()));

        // Sobrescribir con datos distintos reemplaza la sesión anterior.
        let mut updated = session;
        updated.position_ms = 0;
        updated.volume = 0.2;
        updated.theme = "catppuccin".into();
        write_session(&path, &updated).unwrap();
        let loaded = read_session(&path).unwrap().unwrap();
        assert_eq!(loaded.position_ms, 0);
        assert!((loaded.volume - 0.2).abs() < f32::EPSILON);
        assert_eq!(loaded.theme, "catppuccin");
        assert!(!path.with_extension("json.tmp").exists());

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn session_json_uses_camel_case_and_tolerates_missing_fields() {
        let dir = temp_dir("session-serde");
        let path = dir.join(SESSION_FILE);
        write_session(&path, &sample_session()).unwrap();

        let json: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert!(json["currentIndex"].is_u64());
        assert!(json["positionMs"].is_u64());
        assert!(json["queue"][0]["track"]["durationMs"].is_u64());
        assert_eq!(json["theme"], "gruvbox");
        assert!(json.get("current_index").is_none());

        // Un archivo de una versión anterior sin campos nuevos sigue cargando.
        fs::write(&path, r#"{ "folder": "C:\\musica" }"#).unwrap();
        let loaded = read_session(&path).unwrap().unwrap();
        assert_eq!(loaded.folder.as_deref(), Some("C:\\musica"));
        assert!(loaded.queue.is_empty());
        assert_eq!(loaded.current_index, None);
        assert!((loaded.volume - 0.8).abs() < f32::EPSILON);
        assert_eq!(loaded.theme, "nothing");

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn rejects_corrupt_session_json() {
        let dir = temp_dir("session-corrupt");
        let path = dir.join(SESSION_FILE);
        fs::write(&path, "{ esto no es json").unwrap();
        assert!(read_session(&path).is_err());
        fs::remove_dir_all(&dir).ok();
    }
}
