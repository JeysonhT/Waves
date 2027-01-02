use super::*;
use std::fs;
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

#[test]
fn scans_audio_recursively_and_ignores_other_files() {
    let dir = temp_dir("scan");
    fs::create_dir_all(dir.join("sub")).unwrap();
    write_silent_wav(&dir.join("Uno.wav"), 8_000, 2);
    write_silent_wav(&dir.join("sub").join("Dos.WAV"), 8_000, 1);
    fs::write(dir.join("notas.txt"), b"no es audio").unwrap();
    fs::write(dir.join("portada.jpg"), [0u8; 16]).unwrap();

    let result = scan_folder(&dir).unwrap();

    assert_eq!(result.tracks.len(), 2);
    let uno = result
        .tracks
        .iter()
        .find(|t| t.file_name == "Uno.wav")
        .unwrap();
    let dos = result
        .tracks
        .iter()
        .find(|t| t.file_name == "Dos.WAV")
        .unwrap();
    assert_eq!(uno.title, "Uno");
    assert_eq!(uno.format, "WAV");
    assert_eq!(uno.duration_ms, 2_000);
    assert_eq!(uno.sample_rate_hz, Some(8_000));
    assert_eq!(uno.channels, Some(2));
    assert_eq!(dos.duration_ms, 1_000);
    assert!(uno.size_bytes > 32_000);

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn keeps_audio_files_with_unreadable_metadata() {
    let dir = temp_dir("broken");
    fs::write(dir.join("Tema roto.mp3"), b"esto no es un mp3 valido").unwrap();

    let result = scan_folder(&dir).unwrap();

    assert_eq!(result.tracks.len(), 1);
    let track = &result.tracks[0];
    assert_eq!(track.title, "Tema roto");
    assert_eq!(track.format, "MP3");
    assert_eq!(track.duration_ms, 0);
    assert_eq!(track.bitrate_kbps, None);

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn serializes_scan_result_with_camel_case_keys() {
    let dir = temp_dir("serde");
    write_silent_wav(&dir.join("Uno.wav"), 8_000, 1);

    let result = scan_folder(&dir).unwrap();
    let json = serde_json::to_value(&result).unwrap();

    assert!(json["elapsedMs"].is_u64());
    let track = &json["tracks"][0];
    assert!(track.get("durationMs").is_some());
    assert!(track.get("sampleRateHz").is_some());
    assert!(track.get("fileName").is_some());
    assert!(track.get("bitrateKbps").is_some());
    assert!(track.get("duration_ms").is_none());

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn rejects_missing_or_non_directory_paths() {
    let dir = temp_dir("invalid");
    let file = dir.join("archivo.txt");
    fs::write(&file, b"x").unwrap();

    assert!(scan_folder(&dir.join("no-existe")).is_err());
    assert!(scan_folder(&file).is_err());

    fs::remove_dir_all(&dir).ok();
}
