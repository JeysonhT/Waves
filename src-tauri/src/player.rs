use std::fs::File;
use std::path::Path;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender, SyncSender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use rodio::{Decoder, DeviceSinkBuilder, MixerDeviceSink, Player, Source};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

/// Evento que Rust envía a Angular cada vez que cambia el estado de reproducción.
pub const EVENT_PLAYBACK_STATE: &str = "playback-state";

/// Cada cuánto se actualiza la posición mientras suena una pista.
const TICK: Duration = Duration::from_millis(200);
const COMMAND_TIMEOUT: Duration = Duration::from_secs(5);
const DEFAULT_VOLUME: f32 = 0.8;

/// Formatos que el decodificador nativo (Symphonia vía rodio) puede abrir.
const PLAYBACK_EXTENSIONS: &[&str] = &[
    "mp3", "flac", "wav", "wave", "ogg", "oga", "m4a", "m4b", "mp4", "aac", "aiff", "aif",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PlaybackStatus {
    Stopped,
    Playing,
    Paused,
    Ended,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackState {
    pub status: PlaybackStatus,
    pub track_path: Option<String>,
    pub position_ms: u64,
    pub duration_ms: u64,
    pub volume: f32,
}

impl Default for PlaybackState {
    fn default() -> Self {
        Self {
            status: PlaybackStatus::Stopped,
            track_path: None,
            position_ms: 0,
            duration_ms: 0,
            volume: DEFAULT_VOLUME,
        }
    }
}

enum PlayerCommand {
    Play {
        path: String,
        duration_ms: u64,
        reply: SyncSender<Result<(), String>>,
    },
    Restore {
        path: String,
        duration_ms: u64,
        position_ms: u64,
        volume: f32,
        reply: SyncSender<Result<(), String>>,
    },
    Pause(SyncSender<Result<(), String>>),
    Resume(SyncSender<Result<(), String>>),
    Stop(SyncSender<Result<(), String>>),
    Seek {
        position_ms: u64,
        reply: SyncSender<Result<(), String>>,
    },
    SetVolume {
        volume: f32,
        reply: SyncSender<Result<(), String>>,
    },
}

/// Manejador del reproductor que Tauri guarda como estado global.
///
/// El `OutputStream` de rodio no es `Send`, así que vive en un hilo dedicado
/// (`waves-audio`). Este tipo solo guarda el canal para enviarle órdenes y
/// una copia del último estado para consultarlo desde cualquier comando.
#[derive(Clone)]
pub struct AudioPlayer {
    commands: Sender<PlayerCommand>,
    shared: Arc<Mutex<PlaybackState>>,
    init_error: Option<String>,
}

impl AudioPlayer {
    pub fn new(app: AppHandle) -> Self {
        Self::spawn(move |state| {
            let _ = app.emit(EVENT_PLAYBACK_STATE, state);
        })
    }

    fn spawn<F>(notify: F) -> Self
    where
        F: Fn(&PlaybackState) + Send + 'static,
    {
        let (commands_tx, commands_rx) = mpsc::channel();
        let shared = Arc::new(Mutex::new(PlaybackState::default()));
        let (init_tx, init_rx) = mpsc::sync_channel::<Result<(), String>>(0);

        let thread_shared = Arc::clone(&shared);
        let spawned = thread::Builder::new()
            .name("waves-audio".into())
            .spawn(move || audio_thread(thread_shared, commands_rx, init_tx, notify));

        let init_error = match spawned {
            Ok(_) => match init_rx.recv_timeout(COMMAND_TIMEOUT) {
                Ok(Ok(())) => None,
                Ok(Err(error)) => Some(error),
                Err(_) => Some("El dispositivo de audio no respondió a tiempo.".to_owned()),
            },
            Err(error) => Some(format!("No se pudo crear el hilo de audio: {error}")),
        };

        Self {
            commands: commands_tx,
            shared,
            init_error,
        }
    }

    fn request(
        &self,
        build: impl FnOnce(SyncSender<Result<(), String>>) -> PlayerCommand,
    ) -> Result<(), String> {
        if let Some(error) = &self.init_error {
            return Err(error.clone());
        }
        let (reply_tx, reply_rx) = mpsc::sync_channel(1);
        self.commands
            .send(build(reply_tx))
            .map_err(|_| "El reproductor de audio no está disponible.".to_owned())?;
        reply_rx
            .recv_timeout(COMMAND_TIMEOUT)
            .map_err(|_| "El reproductor de audio no respondió a tiempo.".to_owned())?
    }

    fn play(&self, path: &str, duration_ms: u64) -> Result<(), String> {
        let path = path.to_owned();
        self.request(|reply| PlayerCommand::Play {
            path,
            duration_ms,
            reply,
        })
    }

    fn restore(
        &self,
        path: &str,
        duration_ms: u64,
        position_ms: u64,
        volume: f32,
    ) -> Result<(), String> {
        let path = path.to_owned();
        self.request(|reply| PlayerCommand::Restore {
            path,
            duration_ms,
            position_ms,
            volume,
            reply,
        })
    }

    fn pause(&self) -> Result<(), String> {
        self.request(PlayerCommand::Pause)
    }

    fn resume(&self) -> Result<(), String> {
        self.request(PlayerCommand::Resume)
    }

    fn stop(&self) -> Result<(), String> {
        self.request(PlayerCommand::Stop)
    }

    fn seek(&self, position_ms: u64) -> Result<(), String> {
        self.request(|reply| PlayerCommand::Seek { position_ms, reply })
    }

    fn set_volume(&self, volume: f32) -> Result<(), String> {
        self.request(|reply| PlayerCommand::SetVolume { volume, reply })
    }

    pub fn snapshot(&self) -> PlaybackState {
        self.shared
            .lock()
            .map(|state| state.clone())
            .unwrap_or_default()
    }
}

fn audio_thread<F>(
    shared: Arc<Mutex<PlaybackState>>,
    commands: Receiver<PlayerCommand>,
    init: SyncSender<Result<(), String>>,
    notify: F,
) where
    F: Fn(&PlaybackState),
{
    let mut device = match DeviceSinkBuilder::open_default_sink() {
        Ok(device) => device,
        Err(error) => {
            let _ = init.send(Err(format!(
                "No se pudo abrir el dispositivo de audio: {error}"
            )));
            return;
        }
    };
    // Evita el mensaje informativo de rodio al cerrar la app.
    device.log_on_drop(false);
    let _ = init.send(Ok(()));

    let mut state = PlaybackState::default();
    let mut player: Option<Player> = None;

    loop {
        // Mientras suena algo esperamos como máximo un TICK para refrescar la
        // posición y detectar el final. En cualquier otro estado dormimos hasta
        // que llegue una orden (cero consumo de CPU en reposo).
        let command = if state.status == PlaybackStatus::Playing {
            match commands.recv_timeout(TICK) {
                Ok(command) => Some(command),
                Err(RecvTimeoutError::Timeout) => None,
                Err(RecvTimeoutError::Disconnected) => break,
            }
        } else {
            match commands.recv() {
                Ok(command) => Some(command),
                Err(_) => break,
            }
        };

        let mut changed = false;

        match command {
            Some(PlayerCommand::Play {
                path,
                duration_ms,
                reply,
            }) => {
                let result = load_track(
                    &device,
                    &mut player,
                    &mut state,
                    &path,
                    duration_ms,
                    None,
                    None,
                );
                changed = result.is_ok();
                let _ = reply.send(result);
            }
            Some(PlayerCommand::Restore {
                path,
                duration_ms,
                position_ms,
                volume,
                reply,
            }) => {
                let result = load_track(
                    &device,
                    &mut player,
                    &mut state,
                    &path,
                    duration_ms,
                    Some(position_ms),
                    Some(volume),
                );
                changed = result.is_ok();
                let _ = reply.send(result);
            }
            Some(PlayerCommand::Pause(reply)) => {
                let result = match (player.as_ref(), state.status) {
                    (Some(active), PlaybackStatus::Playing) => {
                        active.pause();
                        state.position_ms = clamp_position(active.get_pos(), state.duration_ms);
                        state.status = PlaybackStatus::Paused;
                        changed = true;
                        Ok(())
                    }
                    (_, PlaybackStatus::Paused) => Ok(()),
                    _ => Err("No hay reproducción activa para pausar.".to_owned()),
                };
                let _ = reply.send(result);
            }
            Some(PlayerCommand::Resume(reply)) => {
                let result = match (player.as_ref(), state.status) {
                    (Some(active), PlaybackStatus::Paused) => {
                        active.play();
                        state.status = PlaybackStatus::Playing;
                        changed = true;
                        Ok(())
                    }
                    (_, PlaybackStatus::Playing) => Ok(()),
                    _ => Err("No hay una pista en pausa para reanudar.".to_owned()),
                };
                let _ = reply.send(result);
            }
            Some(PlayerCommand::Stop(reply)) => {
                // Al soltar el Player anterior, rodio detiene el audio al instante.
                let had_player = player.take().is_some();
                if had_player || state.status != PlaybackStatus::Stopped {
                    state.status = PlaybackStatus::Stopped;
                    state.position_ms = 0;
                    changed = true;
                }
                let _ = reply.send(Ok(()));
            }
            Some(PlayerCommand::Seek { position_ms, reply }) => {
                let result = match (player.as_ref(), state.status) {
                    (Some(active), PlaybackStatus::Playing | PlaybackStatus::Paused) => {
                        let target = if state.duration_ms > 0 {
                            position_ms.min(state.duration_ms)
                        } else {
                            position_ms
                        };
                        active
                            .try_seek(Duration::from_millis(target))
                            .map_err(|error| format!("No se pudo mover la posición: {error}"))
                            .map(|()| {
                                state.position_ms = target;
                                changed = true;
                            })
                    }
                    _ => Err("No hay una pista activa para avanzar o retroceder.".to_owned()),
                };
                let _ = reply.send(result);
            }
            Some(PlayerCommand::SetVolume { volume, reply }) => {
                let volume = volume.clamp(0.0, 1.0);
                if let Some(active) = player.as_ref() {
                    active.set_volume(volume);
                }
                state.volume = volume;
                changed = true;
                let _ = reply.send(Ok(()));
            }
            None => {
                // Tick mientras suena: si la cola quedó vacía, la pista terminó.
                if player.as_ref().is_none_or(Player::empty) {
                    state.status = PlaybackStatus::Ended;
                    state.position_ms = state.duration_ms;
                }
                changed = true;
            }
        }

        if changed
            && state.status == PlaybackStatus::Playing
            && let Some(active) = player.as_ref()
        {
            state.position_ms = clamp_position(active.get_pos(), state.duration_ms);
        }

        if changed {
            if let Ok(mut guard) = shared.lock() {
                *guard = state.clone();
            }
            notify(&state);
        }
    }
}

/// Carga una pista en un reproductor nuevo.
///
/// - `paused_at` en `None` inicia la reproducción desde el principio.
/// - `paused_at` con `Some(ms)` deja la pista cargada en pausa en esa posición,
///   lista para reanudarse (se usa al restaurar la sesión anterior).
/// - `volume` en `None` conserva el volumen actual.
fn load_track(
    device: &MixerDeviceSink,
    player: &mut Option<Player>,
    state: &mut PlaybackState,
    path: &str,
    duration_ms: u64,
    paused_at: Option<u64>,
    volume: Option<f32>,
) -> Result<(), String> {
    let file_path = Path::new(path);
    ensure_playable(file_path)?;

    // Todo se valida antes de tocar el reproductor actual: si el archivo falla,
    // la pista que estuviera sonando continúa sin interrupción.
    let file = File::open(file_path)
        .map_err(|error| format!("No se pudo abrir «{}»: {error}", file_label(file_path)))?;
    let decoder = Decoder::try_from(file).map_err(|error| {
        format!(
            "No se pudo decodificar «{}»: {error}",
            file_label(file_path)
        )
    })?;

    let detected_duration_ms = decoder
        .total_duration()
        .map(|duration| duration.as_millis().min(u128::from(u64::MAX)) as u64)
        .filter(|duration| *duration > 0);
    let duration_ms = detected_duration_ms.unwrap_or(duration_ms);
    let volume = volume
        .map(|level| level.clamp(0.0, 1.0))
        .unwrap_or(state.volume);

    let new_player = Player::connect_new(device.mixer());
    new_player.set_volume(volume);

    let target_position = paused_at.map(|position| {
        if duration_ms > 0 {
            position.min(duration_ms)
        } else {
            position
        }
    });

    if let Some(target) = target_position {
        // Pausar antes de añadir la fuente evita que suene un instante antes
        // de colocarla en la posición guardada.
        new_player.pause();
        new_player.append(decoder);
        if target > 0 {
            new_player
                .try_seek(Duration::from_millis(target))
                .map_err(|error| format!("No se pudo restaurar la posición: {error}"))?;
        }
    } else {
        new_player.append(decoder);
    }

    // Asignar el nuevo reproductor libera el anterior, deteniendo la pista previa.
    *player = Some(new_player);

    state.track_path = Some(path.to_owned());
    state.duration_ms = duration_ms;
    state.position_ms = target_position.unwrap_or(0);
    state.volume = volume;
    state.status = if target_position.is_some() {
        PlaybackStatus::Paused
    } else {
        PlaybackStatus::Playing
    };
    Ok(())
}

fn ensure_playable(path: &Path) -> Result<(), String> {
    let Some(extension) = path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase)
    else {
        return Err(format!(
            "«{}» no tiene una extensión de audio reconocible.",
            file_label(path)
        ));
    };

    if PLAYBACK_EXTENSIONS
        .iter()
        .any(|allowed| allowed.eq_ignore_ascii_case(&extension))
    {
        return Ok(());
    }

    Err(format!(
        "El formato {} todavía no se puede reproducir de forma nativa. Formatos compatibles: MP3, FLAC, WAV, OGG, M4A/AAC y AIFF.",
        extension.to_uppercase()
    ))
}

fn clamp_position(position: Duration, duration_ms: u64) -> u64 {
    let position_ms = position.as_millis().min(u128::from(u64::MAX)) as u64;
    if duration_ms > 0 {
        position_ms.min(duration_ms)
    } else {
        position_ms
    }
}

fn file_label(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

// ── Comandos de Tauri ───────────────────────────────────────────────────────

async fn run_blocking<F>(job: F) -> Result<(), String>
where
    F: FnOnce() -> Result<(), String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|error| format!("La operación de audio se interrumpió: {error}"))?
}

#[tauri::command]
pub async fn play_track(
    player: State<'_, AudioPlayer>,
    path: String,
    duration_ms: u64,
) -> Result<(), String> {
    let player = player.inner().clone();
    run_blocking(move || player.play(&path, duration_ms)).await
}

#[tauri::command]
pub async fn restore_track(
    player: State<'_, AudioPlayer>,
    path: String,
    duration_ms: u64,
    position_ms: u64,
    volume: f32,
) -> Result<(), String> {
    let player = player.inner().clone();
    run_blocking(move || player.restore(&path, duration_ms, position_ms, volume)).await
}

#[tauri::command]
pub async fn pause_track(player: State<'_, AudioPlayer>) -> Result<(), String> {
    let player = player.inner().clone();
    run_blocking(move || player.pause()).await
}

#[tauri::command]
pub async fn resume_track(player: State<'_, AudioPlayer>) -> Result<(), String> {
    let player = player.inner().clone();
    run_blocking(move || player.resume()).await
}

#[tauri::command]
pub async fn stop_track(player: State<'_, AudioPlayer>) -> Result<(), String> {
    let player = player.inner().clone();
    run_blocking(move || player.stop()).await
}

#[tauri::command]
pub async fn seek_track(player: State<'_, AudioPlayer>, position_ms: u64) -> Result<(), String> {
    let player = player.inner().clone();
    run_blocking(move || player.seek(position_ms)).await
}

#[tauri::command]
pub async fn set_volume(player: State<'_, AudioPlayer>, volume: f32) -> Result<(), String> {
    let player = player.inner().clone();
    run_blocking(move || player.set_volume(volume)).await
}

#[tauri::command]
pub fn get_playback_state(player: State<'_, AudioPlayer>) -> PlaybackState {
    player.snapshot()
}

#[cfg(test)]
mod tests;
