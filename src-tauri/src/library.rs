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
mod tests;
