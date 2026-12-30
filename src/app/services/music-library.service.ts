import { Injectable } from "@angular/core";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";

export interface Track {
  path: string;
  fileName: string;
  title: string;
  artist: string | null;
  album: string | null;
  genre: string | null;
  trackNumber: number | null;
  discNumber: number | null;
  durationMs: number;
  bitrateKbps: number | null;
  sampleRateHz: number | null;
  channels: number | null;
  format: string;
  sizeBytes: number;
}

export interface ScanResult {
  folder: string;
  tracks: Track[];
  elapsedMs: number;
}

export type PlaybackStatus = "stopped" | "playing" | "paused" | "ended";

export interface PlaybackState {
  status: PlaybackStatus;
  trackPath: string | null;
  positionMs: number;
  durationMs: number;
  volume: number;
}

/** Entrada de la cola de reproducción; el id distingue copias de una pista. */
export interface QueueItem {
  id: string;
  track: Track;
}

/** Temas visuales disponibles en la aplicación. */
export type ThemeId = "nothing" | "catppuccin" | "gruvbox";

/** Sesión persistida en disco por Rust entre arranques de la aplicación. */
export interface PlayerSession {
  folder: string | null;
  queue: QueueItem[];
  currentIndex: number | null;
  track: Track | null;
  positionMs: number;
  volume: number;
  theme: ThemeId;
}

const PLAYBACK_EVENT = "playback-state";

@Injectable({ providedIn: "root" })
export class MusicLibraryService {
  /** Abre el diálogo nativo del sistema y devuelve la carpeta elegida. */
  async pickFolder(): Promise<string | null> {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Elige tu carpeta de música",
    });
    return typeof selected === "string" ? selected : null;
  }

  /** Pide a Rust que recorra la carpeta y extraiga los metadatos. */
  scanFolder(folder: string): Promise<ScanResult> {
    return invoke<ScanResult>("scan_music_folder", { folder });
  }

  // ── Reproducción nativa (rodio) ──────────────────────────────────────────

  playTrack(path: string, durationMs: number): Promise<void> {
    return invoke<void>("play_track", { path, durationMs });
  }

  /** Carga una pista en pausa en la posición guardada (restaurar sesión). */
  restoreTrack(
    path: string,
    durationMs: number,
    positionMs: number,
    volume: number,
  ): Promise<void> {
    return invoke<void>("restore_track", {
      path,
      durationMs,
      positionMs,
      volume,
    });
  }

  pauseTrack(): Promise<void> {
    return invoke<void>("pause_track");
  }

  resumeTrack(): Promise<void> {
    return invoke<void>("resume_track");
  }

  stopTrack(): Promise<void> {
    return invoke<void>("stop_track");
  }

  seekTrack(positionMs: number): Promise<void> {
    return invoke<void>("seek_track", { positionMs });
  }

  setVolume(volume: number): Promise<void> {
    return invoke<void>("set_volume", { volume });
  }

  getPlaybackState(): Promise<PlaybackState> {
    return invoke<PlaybackState>("get_playback_state");
  }

  /** Escucha los cambios de estado que Rust emite desde el hilo de audio. */
  onPlaybackState(handler: (state: PlaybackState) => void): Promise<UnlistenFn> {
    return listen<PlaybackState>(PLAYBACK_EVENT, (event) =>
      handler(event.payload),
    );
  }

  // ── Sesión persistente ───────────────────────────────────────────────────

  loadSession(): Promise<PlayerSession | null> {
    return invoke<PlayerSession | null>("load_player_session");
  }

  saveSession(session: PlayerSession): Promise<void> {
    return invoke<void>("save_player_session", { session });
  }
}
