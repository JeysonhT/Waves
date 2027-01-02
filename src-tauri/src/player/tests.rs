use super::*;
use std::fs;
use std::path::PathBuf;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

fn temp_dir(name: &str) -> PathBuf {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("waves-{name}-{unique}"));
    fs::create_dir_all(&dir).unwrap();
    dir
}

/// Genera un WAV PCM de 16 bits estéreo con silencio.
fn write_silent_wav(path: &Path, sample_rate: u32, seconds: u32) {
    let channels: u16 = 2;
    let bits_per_sample: u16 = 16;
    let block_align = channels * (bits_per_sample / 8);
    let byte_rate = sample_rate * u32::from(block_align);
    let data_len = byte_rate * seconds;

    let mut bytes = Vec::with_capacity(44 + data_len as usize);
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(36 + data_len).to_le_bytes());
    bytes.extend_from_slice(b"WAVE");
    bytes.extend_from_slice(b"fmt ");
    bytes.extend_from_slice(&16u32.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&channels.to_le_bytes());
    bytes.extend_from_slice(&sample_rate.to_le_bytes());
    bytes.extend_from_slice(&byte_rate.to_le_bytes());
    bytes.extend_from_slice(&block_align.to_le_bytes());
    bytes.extend_from_slice(&bits_per_sample.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&data_len.to_le_bytes());
    bytes.resize(44 + data_len as usize, 0);
    fs::write(path, bytes).unwrap();
}

fn wait_until(timeout: Duration, mut condition: impl FnMut() -> bool) -> bool {
    let started = Instant::now();
    while started.elapsed() < timeout {
        if condition() {
            return true;
        }
        thread::sleep(Duration::from_millis(15));
    }
    false
}

#[test]
fn accepts_known_extensions_and_rejects_others() {
    assert!(ensure_playable(Path::new("cancion.MP3")).is_ok());
    assert!(ensure_playable(Path::new("cancion.flac")).is_ok());
    assert!(ensure_playable(Path::new("cancion.m4a")).is_ok());

    let error = ensure_playable(Path::new("cancion.opus")).unwrap_err();
    assert!(error.contains("OPUS"));
    assert!(error.contains("MP3"));
    assert!(ensure_playable(Path::new("sin_extension")).is_err());
}

#[test]
#[ignore = "requiere un dispositivo de audio; ejecutar con: cargo test -- --ignored"]
fn restores_a_track_paused_at_the_saved_position() {
    let dir = temp_dir("restore");
    let path = dir.join("Restaurada.wav");
    write_silent_wav(&path, 44_100, 3);
    let path_str = path.to_string_lossy().into_owned();

    let player = AudioPlayer::spawn(|_| {});
    if let Some(error) = player.init_error.clone() {
        eprintln!("Prueba omitida, no hay dispositivo de audio: {error}");
        return;
    }

    player.restore(&path_str, 0, 1_500, 0.45).expect("restore");
    let snapshot = player.snapshot();
    assert_eq!(snapshot.status, PlaybackStatus::Paused);
    assert_eq!(snapshot.duration_ms, 3_000);
    assert_eq!(snapshot.position_ms, 1_500);
    assert!((snapshot.volume - 0.45).abs() < f32::EPSILON);
    assert_eq!(snapshot.track_path.as_deref(), Some(path_str.as_str()));

    // En pausa la posición no debe avanzar.
    thread::sleep(Duration::from_millis(350));
    assert_eq!(player.snapshot().position_ms, 1_500);
    assert_eq!(player.snapshot().status, PlaybackStatus::Paused);

    // Reanudar continúa desde la posición restaurada.
    player.resume().expect("resume");
    assert!(wait_until(Duration::from_secs(2), || {
        let snapshot = player.snapshot();
        snapshot.status == PlaybackStatus::Playing && snapshot.position_ms > 1_650
    }));

    player.stop().expect("stop");
    fs::remove_dir_all(&dir).ok();
}

#[test]
#[ignore = "requiere un dispositivo de audio; ejecutar con: cargo test -- --ignored"]
fn plays_pauses_seeks_and_stops_a_wav() {
    let dir = temp_dir("player");
    let path = dir.join("Prueba.wav");
    write_silent_wav(&path, 44_100, 2);
    let path_str = path.to_string_lossy().into_owned();

    let events: Arc<Mutex<Vec<PlaybackState>>> = Arc::new(Mutex::new(Vec::new()));
    let captured = Arc::clone(&events);
    let player = AudioPlayer::spawn(move |state| {
        if let Ok(mut list) = captured.lock() {
            list.push(state.clone());
        }
    });

    if let Some(error) = player.init_error.clone() {
        eprintln!("Prueba omitida, no hay dispositivo de audio: {error}");
        return;
    }

    // Reproducir
    player.play(&path_str, 0).expect("play");
    assert!(
        wait_until(Duration::from_secs(3), || {
            let snapshot = player.snapshot();
            snapshot.status == PlaybackStatus::Playing && snapshot.position_ms >= 150
        }),
        "la reproducción no avanzó: {:?}",
        player.snapshot()
    );
    let snapshot = player.snapshot();
    assert_eq!(snapshot.duration_ms, 2_000);
    assert_eq!(snapshot.track_path.as_deref(), Some(path_str.as_str()));

    // Pausar: la posición debe quedarse congelada
    player.pause().expect("pause");
    assert_eq!(player.snapshot().status, PlaybackStatus::Paused);
    let paused_at = player.snapshot().position_ms;
    thread::sleep(Duration::from_millis(400));
    assert_eq!(player.snapshot().position_ms, paused_at);

    // Buscar mientras está en pausa y reanudar
    player.seek(1_000).expect("seek");
    assert_eq!(player.snapshot().position_ms, 1_000);
    player.resume().expect("resume");
    assert!(wait_until(Duration::from_secs(2), || {
        let snapshot = player.snapshot();
        snapshot.status == PlaybackStatus::Playing && snapshot.position_ms > 1_150
    }));

    // Volumen
    player.set_volume(0.35).expect("volume");
    assert!((player.snapshot().volume - 0.35).abs() < f32::EPSILON);

    // Dejar que termine solo
    player.seek(1_800).expect("seek al final");
    assert!(
        wait_until(Duration::from_secs(3), || {
            player.snapshot().status == PlaybackStatus::Ended
        }),
        "no se detectó el final: {:?}",
        player.snapshot()
    );
    assert_eq!(player.snapshot().position_ms, 2_000);

    // Volver a reproducir y detener
    player.play(&path_str, 0).expect("replay");
    assert!(wait_until(Duration::from_secs(1), || {
        player.snapshot().status == PlaybackStatus::Playing
    }));
    player.stop().expect("stop");
    let snapshot = player.snapshot();
    assert_eq!(snapshot.status, PlaybackStatus::Stopped);
    assert_eq!(snapshot.position_ms, 0);

    let events = events.lock().unwrap();
    assert!(events.iter().any(|e| e.status == PlaybackStatus::Ended));
    assert!(
        events
            .iter()
            .filter(|e| e.status == PlaybackStatus::Playing)
            .count()
            >= 2
    );

    drop(events);
    fs::remove_dir_all(&dir).ok();
}
