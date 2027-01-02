use super::*;
use std::time::{SystemTime, UNIX_EPOCH};

fn temp_dir(name: &str) -> PathBuf {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("waves-{name}-{unique}"));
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
