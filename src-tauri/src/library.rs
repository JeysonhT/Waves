use std::path::{Path, PathBuf};
use std::time::Instant;

use lofty::config::ParseOptions;
use lofty::file::TaggedFileExt;
use lofty::prelude::{Accessor, AudioFile};
use lofty::probe::Probe;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use walkdir::WalkDir;

/// Extensiones que `lofty` sabe analizar. Se comparan en minúsculas.
const AUDIO_EXTENSIONS: &[&str] = &[
    "mp3", "flac", "wav", "wave", "ogg", "oga", "opus", "spx", "m4a", "m4b", "mp4", "aac", "aiff",
    "aif", "ape", "wv", "mpc", "dsf", "dff",
];

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Track {
    pub path: String,
    pub file_name: String,
    pub title: String,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub genre: Option<String>,
    pub track_number: Option<u32>,
    pub disc_number: Option<u32>,
    pub duration_ms: u64,
    pub bitrate_kbps: Option<u32>,
    pub sample_rate_hz: Option<u32>,
    pub channels: Option<u8>,
    pub format: String,
    pub size_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub folder: String,
    pub tracks: Vec<Track>,
    pub elapsed_ms: u64,
}

/// Comando invocado desde Angular: `invoke("scan_music_folder", { folder })`.
///
/// El escaneo se ejecuta en un hilo bloqueante del runtime de Tauri para no
/// congelar la interfaz mientras Rust recorre y analiza la carpeta.
#[tauri::command]
pub async fn scan_music_folder(folder: String) -> Result<ScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || scan_folder(Path::new(&folder)))
        .await
        .map_err(|error| format!("El análisis se interrumpió de forma inesperada: {error}"))?
}

/// Recorre `folder` de forma recursiva, analiza los archivos de audio en
/// paralelo y devuelve las pistas ordenadas alfabéticamente por título.
pub fn scan_folder(folder: &Path) -> Result<ScanResult, String> {
    let metadata = std::fs::metadata(folder)
        .map_err(|error| format!("No se pudo abrir «{}»: {error}", folder.display()))?;
    if !metadata.is_dir() {
        return Err(format!("«{}» no es una carpeta válida.", folder.display()));
    }

    let started = Instant::now();

    let candidates: Vec<(PathBuf, u64)> = WalkDir::new(folder)
        .follow_links(false)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_file())
        .filter(|entry| is_audio_file(entry.path()))
        .filter_map(|entry| {
            let size = entry.metadata().ok()?.len();
            Some((entry.into_path(), size))
        })
        .collect();

    let mut tracks: Vec<Track> = candidates
        .into_par_iter()
        .map(|(path, size)| read_track(&path, size))
        .collect();

    tracks.sort_by_cached_key(|track| track.title.to_lowercase());

    Ok(ScanResult {
        folder: folder.to_string_lossy().into_owned(),
        tracks,
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

fn is_audio_file(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            AUDIO_EXTENSIONS
                .iter()
                .any(|audio| audio.eq_ignore_ascii_case(extension))
        })
}

/// Lee los metadatos de una pista. Si el archivo está dañado o `lofty` no
/// reconoce su contenido, la pista se conserva igualmente usando el nombre del
/// archivo como título, para que el usuario no pierda de vista sus archivos.
fn read_track(path: &Path, size_bytes: u64) -> Track {
    let file_name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let fallback_title = path
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_else(|| file_name.clone());
    let format = path
        .extension()
        .map(|extension| extension.to_string_lossy().to_uppercase())
        .unwrap_or_default();

    let mut title = None;
    let mut artist = None;
    let mut album = None;
    let mut genre = None;
    let mut track_number = None;
    let mut disc_number = None;
    let mut duration_ms = 0;
    let mut bitrate_kbps = None;
    let mut sample_rate_hz = None;
    let mut channels = None;

    // La portada no se usa en este bloque: evitar leerla acelera el análisis.
    let mut options = ParseOptions::new();
    options.read_cover_art(false);

    if let Ok(tagged) = Probe::open(path).and_then(|probe| probe.options(options).read()) {
        let properties = tagged.properties();
        duration_ms = properties.duration().as_millis().min(u128::from(u64::MAX)) as u64;
        bitrate_kbps = properties
            .audio_bitrate()
            .or_else(|| properties.overall_bitrate());
        sample_rate_hz = properties.sample_rate();
        channels = properties.channels();

        if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
            title = clean(tag.title().as_deref());
            artist = clean(tag.artist().as_deref());
            album = clean(tag.album().as_deref());
            genre = clean(tag.genre().as_deref());
            track_number = tag.track();
            disc_number = tag.disk();
        }
    }

    Track {
        path: path.to_string_lossy().into_owned(),
        file_name,
        title: title.unwrap_or(fallback_title),
        artist,
        album,
        genre,
        track_number,
        disc_number,
        duration_ms,
        bitrate_kbps,
        sample_rate_hz,
        channels,
        format,
        size_bytes,
    }
}

fn clean(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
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
}
