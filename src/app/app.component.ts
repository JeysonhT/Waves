import {
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from "@angular/core";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import {
  LogicalPosition,
  LogicalSize,
  PhysicalPosition,
  PhysicalSize,
  getCurrentWindow,
  type Window,
} from "@tauri-apps/api/window";
import { AppHeaderComponent } from "./components/app-header/app-header.component";
import { EmptyPanelComponent } from "./components/empty-panel/empty-panel.component";
import { LibraryOverviewComponent } from "./components/library-overview/library-overview.component";
import { LibraryToolbarComponent } from "./components/library-toolbar/library-toolbar.component";
import { PlayerBarComponent } from "./components/player-bar/player-bar.component";
import { QueueDrawerComponent } from "./components/queue-drawer/queue-drawer.component";
import { ScanProgressComponent } from "./components/scan-progress/scan-progress.component";
import { TitleBarComponent } from "./components/title-bar/title-bar.component";
import { TrackTableComponent } from "./components/track-table/track-table.component";
import { WelcomeScreenComponent } from "./components/welcome-screen/welcome-screen.component";
import { WidgetPlayerComponent } from "./components/widget-player/widget-player.component";
import {
  compareTracks,
  defaultSortDirection,
  type SortDirection,
  type SortKey,
} from "./core/tracks";
import {
  MusicLibraryService,
  type PlaybackState,
  type PlaybackStatus,
  type PlayerSession,
  type QueueItem,
  type ScanResult,
  type Track,
} from "./services/music-library.service";
import { ThemeService } from "./services/theme.service";

const DEFAULT_VOLUME = 0.8;
const PERSIST_INTERVAL_MS = 3_000;
const PERSIST_DEBOUNCE_MS = 250;

// Ventana completa (coincide con tauri.conf.json) y ventana compacta (widget).
const FULL_MIN_WIDTH = 820;
const FULL_MIN_HEIGHT = 560;
const FULL_MAX_WIDTH = 1200;
const FULL_MAX_HEIGHT = 800;
const FULL_DEFAULT_WIDTH = 1100;
const FULL_DEFAULT_HEIGHT = 720;
const WIDGET_WIDTH = 250;
const WIDGET_HEIGHT = 250;
const WIDGET_MARGIN = 16;

let queueIdCounter = 0;

function createQueueId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  queueIdCounter += 1;
  return `queue-${Date.now().toString(36)}-${queueIdCounter}`;
}

/**
 * Contenedor inteligente: concentra el estado (biblioteca, reproductor, cola y
 * sesión) y delega la presentación en los componentes de `components/`.
 */
@Component({
  selector: "app-root",
  imports: [
    AppHeaderComponent,
    EmptyPanelComponent,
    LibraryOverviewComponent,
    LibraryToolbarComponent,
    PlayerBarComponent,
    QueueDrawerComponent,
    ScanProgressComponent,
    TitleBarComponent,
    TrackTableComponent,
    WelcomeScreenComponent,
    WidgetPlayerComponent,
  ],
  templateUrl: "./app.component.html",
  host: { "(document:keydown.escape)": "onEscape()" },
})
export class AppComponent {
  private readonly library = inject(MusicLibraryService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly theme = inject(ThemeService);

  // ── Biblioteca ───────────────────────────────────────────────────────────
  readonly folder = signal<string | null>(null);
  readonly tracks = signal<Track[]>([]);
  readonly elapsedMs = signal<number | null>(null);
  readonly scanning = signal(false);
  readonly error = signal<string | null>(null);
  readonly query = signal("");
  readonly sortKey = signal<SortKey>("title");
  readonly sortDirection = signal<SortDirection>("asc");

  // ── Reproductor ──────────────────────────────────────────────────────────
  readonly playback = signal<PlaybackState | null>(null);
  readonly nowPlaying = signal<Track | null>(null);
  readonly playbackError = signal<string | null>(null);
  readonly seekPreviewMs = signal<number | null>(null);

  // ── Cola de reproducción ─────────────────────────────────────────────────
  readonly queue = signal<QueueItem[]>([]);
  readonly queueIndex = signal<number | null>(null);
  readonly queueOpen = signal(false);

  // ── Vista compacta (widget) ──────────────────────────────────────────────
  readonly widgetMode = signal(false);
  private readonly window: Window | null = isTauri() ? getCurrentWindow() : null;
  private fullWindowBounds: {
    width: number;
    height: number;
    x: number;
    y: number;
  } | null = null;

  private unlistenPlayback: UnlistenFn | null = null;
  private destroyed = false;
  private lastAudibleVolume = DEFAULT_VOLUME;
  private sessionReady = false;
  private restoringSession = false;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private persistInterval: ReturnType<typeof setInterval> | null = null;
  private saveInFlight = false;
  private savePending = false;

  readonly folderName = computed(() => {
    const folder = this.folder();
    if (!folder) return "";
    const parts = folder.split(/[\\/]+/).filter(Boolean);
    return parts.at(-1) ?? folder;
  });

  /** Toda la biblioteca ordenada según la columna activa (sin filtro de búsqueda). */
  private readonly sortedTracks = computed(() => {
    const key = this.sortKey();
    const direction = this.sortDirection() === "asc" ? 1 : -1;
    return [...this.tracks()].sort(
      (a, b) => direction * compareTracks(a, b, key),
    );
  });

  readonly visibleTracks = computed(() => {
    const query = this.query().trim().toLocaleLowerCase();
    const sorted = this.sortedTracks();
    if (!query) return sorted;
    return sorted.filter((track) =>
      [
        track.title,
        track.artist,
        track.album,
        track.fileName,
        track.genre,
      ].some((value) => value?.toLocaleLowerCase().includes(query)),
    );
  });

  readonly totalDurationMs = computed(() =>
    this.tracks().reduce((total, track) => total + track.durationMs, 0),
  );

  readonly totalSizeBytes = computed(() =>
    this.tracks().reduce((total, track) => total + track.sizeBytes, 0),
  );

  readonly playbackStatus = computed<PlaybackStatus>(
    () => this.playback()?.status ?? "stopped",
  );

  readonly volume = computed(() => this.playback()?.volume ?? DEFAULT_VOLUME);

  readonly volumePercent = computed(() =>
    Math.round(this.clamp01(this.volume()) * 100),
  );

  readonly durationMs = computed(() => {
    const fromPlayer = this.playback()?.durationMs ?? 0;
    if (fromPlayer > 0) return fromPlayer;
    return Math.round(this.nowPlaying()?.durationMs ?? 0);
  });

  readonly positionMs = computed(() => {
    const preview = this.seekPreviewMs();
    const raw = preview ?? this.playback()?.positionMs ?? 0;
    const duration = this.durationMs();
    return duration > 0 ? Math.min(Math.max(raw, 0), duration) : Math.max(raw, 0);
  });

  readonly seekFill = computed(() => {
    const duration = this.durationMs();
    if (duration <= 0) return "0%";
    return `${Math.min(100, (this.positionMs() / duration) * 100)}%`;
  });

  readonly volumeFill = computed(() => `${this.volumePercent()}%`);

  readonly canSeek = computed(
    () =>
      this.playbackStatus() === "playing" ||
      this.playbackStatus() === "paused",
  );

  readonly playButtonLabel = computed(() => {
    switch (this.playbackStatus()) {
      case "playing":
        return "Pausar";
      case "paused":
        return "Reanudar";
      case "ended":
        return "Volver a reproducir";
      default:
        return "Reproducir";
    }
  });

  readonly statusLabel = computed(() => {
    switch (this.playbackStatus()) {
      case "playing":
        return "Reproduciendo";
      case "paused":
        return "En pausa";
      case "ended":
        return "Finalizada";
      default:
        return "Detenida";
    }
  });

  readonly showQueueButton = computed(
    () => this.folder() !== null || this.queue().length > 0,
  );

  readonly queueDurationMs = computed(() =>
    this.queue().reduce((total, item) => total + item.track.durationMs, 0),
  );

  private readonly previousQueueIndex = computed(() => {
    const index = this.queueIndex();
    return index !== null && index > 0 && index < this.queue().length
      ? index - 1
      : null;
  });

  private readonly nextQueueIndex = computed(() => {
    const index = this.queueIndex();
    const queue = this.queue();
    return index !== null && index >= 0 && index < queue.length - 1
      ? index + 1
      : null;
  });

  readonly previousTrack = computed(() => {
    const index = this.previousQueueIndex();
    return index !== null ? (this.queue()[index]?.track ?? null) : null;
  });

  readonly nextTrack = computed(() => {
    const index = this.nextQueueIndex();
    return index !== null ? (this.queue()[index]?.track ?? null) : null;
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.unlistenPlayback?.();
      if (this.persistTimer !== null) clearTimeout(this.persistTimer);
      if (this.persistInterval !== null) clearInterval(this.persistInterval);
      // Último intento de guardar la posición al cerrar la ventana.
      void this.flushSession();
    });

    this.library
      .onPlaybackState((state) => this.onPlaybackState(state))
      .then((unlisten) => {
        if (this.destroyed) unlisten();
        else this.unlistenPlayback = unlisten;
      })
      .catch(() => {
        // Fuera de Tauri (por ejemplo `pnpm start` en el navegador) no hay eventos.
      });

    // Mientras suena, guardamos la posición cada pocos segundos para poder
    // continuar donde se quedó aunque la aplicación se cierre de golpe.
    this.persistInterval = setInterval(() => {
      if (
        !this.destroyed &&
        this.sessionReady &&
        !this.restoringSession &&
        this.playbackStatus() === "playing"
      ) {
        void this.flushSession();
      }
    }, PERSIST_INTERVAL_MS);

    void this.bootstrap();
  }

  // ── Biblioteca ───────────────────────────────────────────────────────────

  async chooseFolder(): Promise<void> {
    if (this.scanning()) return;
    this.error.set(null);
    try {
      const folder = await this.library.pickFolder();
      if (folder) await this.load(folder);
    } catch (error) {
      this.error.set(this.describeError(error));
    }
  }

  async rescan(): Promise<void> {
    const folder = this.folder();
    if (folder) await this.load(folder);
  }

  toggleSort(key: SortKey): void {
    if (this.sortKey() === key) {
      this.sortDirection.update((direction) =>
        direction === "asc" ? "desc" : "asc",
      );
      return;
    }
    this.sortKey.set(key);
    this.sortDirection.set(defaultSortDirection(key));
  }

  // ── Reproductor ──────────────────────────────────────────────────────────

  /** Clic o Enter/Espacio sobre una fila: alterna pausa si ya suena, o la inicia. */
  async onTrackActivated(track: Track): Promise<void> {
    const state = this.playback();
    const isActive =
      this.nowPlaying()?.path === track.path && state?.trackPath === track.path;

    if (isActive && (state.status === "playing" || state.status === "paused")) {
      await this.togglePlayback();
      return;
    }
    await this.playFromLibrary(track);
  }

  /** Reproduce una pista elegida en la biblioteca, apoyándose en la cola. */
  private async playFromLibrary(track: Track): Promise<void> {
    const previousQueue = this.queue();
    const previousIndex = this.queueIndex();
    const previousTrack = this.nowPlaying();

    let queue = previousQueue;
    let targetIndex = queue.findIndex(
      (item) => item.track.path === track.path,
    );

    if (queue.length === 0) {
      // Primera reproducción: la cola arranca con toda la biblioteca en el
      // orden actual de la tabla, con la pista elegida como actual.
      const items = this.sortedTracks().map((candidate) => ({
        id: createQueueId(),
        track: candidate,
      }));
      targetIndex = items.findIndex((item) => item.track.path === track.path);
      if (targetIndex === -1) {
        items.push({ id: createQueueId(), track });
        targetIndex = items.length - 1;
      }
      queue = items;
    } else if (targetIndex === -1) {
      // Pista nueva: suena justo después de la actual (o al inicio si la cola
      // todavía no tiene una pista activa).
      const insertAt =
        previousIndex !== null &&
        previousIndex >= 0 &&
        previousIndex < queue.length
          ? previousIndex + 1
          : 0;
      const item: QueueItem = { id: createQueueId(), track };
      queue = [
        ...queue.slice(0, insertAt),
        item,
        ...queue.slice(insertAt),
      ];
      targetIndex = insertAt;
    }

    this.queue.set(queue);
    this.queueIndex.set(targetIndex);

    const ok = await this.startTrack(track);
    if (!ok) {
      this.queue.set(previousQueue);
      this.queueIndex.set(previousIndex);
      this.nowPlaying.set(previousTrack);
      return;
    }
    this.schedulePersist(120);
  }

  async togglePlayback(): Promise<void> {
    const state = this.playback();
    const track = this.nowPlaying();
    if (!state || !track) return;

    this.playbackError.set(null);
    try {
      if (state.status === "playing") {
        await this.library.pauseTrack();
        this.schedulePersist(100);
      } else if (state.status === "paused") {
        await this.library.resumeTrack();
        this.schedulePersist(150);
      } else {
        // Detenida o finalizada: volver a empezar la pista actual.
        const index = this.queueIndex();
        if (index !== null && this.queue()[index]) {
          await this.startQueueIndex(index);
        } else {
          await this.startTrack(track);
        }
      }
    } catch (error) {
      this.playbackError.set(this.describeError(error));
    }
  }

  async stopPlayback(): Promise<void> {
    this.playbackError.set(null);
    try {
      await this.library.stopTrack();
      this.schedulePersist(100);
    } catch (error) {
      this.playbackError.set(this.describeError(error));
    }
  }

  async playPrevious(): Promise<void> {
    const index = this.previousQueueIndex();
    if (index !== null) await this.startQueueIndex(index);
  }

  async playNext(): Promise<void> {
    const index = this.nextQueueIndex();
    if (index !== null) await this.startQueueIndex(index);
  }

  async playQueueItem(index: number): Promise<void> {
    const item = this.queue()[index];
    if (!item) return;
    const state = this.playback();
    const isActive =
      this.queueIndex() === index && state?.trackPath === item.track.path;
    if (isActive && (state.status === "playing" || state.status === "paused")) {
      await this.togglePlayback();
      return;
    }
    await this.startQueueIndex(index);
  }

  onSeekInput(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(value)) this.seekPreviewMs.set(value);
  }

  async onSeekCommit(event: Event): Promise<void> {
    const value = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(value) || !this.canSeek()) {
      this.seekPreviewMs.set(null);
      return;
    }

    const target = Math.round(value);
    this.playbackError.set(null);
    try {
      await this.library.seekTrack(target);
      const state = this.playback();
      if (state) this.playback.set({ ...state, positionMs: target });
      this.schedulePersist(200);
    } catch (error) {
      this.playbackError.set(this.describeError(error));
    } finally {
      this.seekPreviewMs.set(null);
    }
  }

  onVolumeInput(event: Event): void {
    const percent = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(percent)) return;
    this.applyVolume(this.clamp01(percent / 100));
  }

  toggleMute(): void {
    const current = this.volume();
    if (current > 0) {
      this.lastAudibleVolume = current;
      this.applyVolume(0);
    } else {
      this.applyVolume(this.lastAudibleVolume || DEFAULT_VOLUME);
    }
  }

  // ── Cola de reproducción ─────────────────────────────────────────────────

  toggleQueue(): void {
    this.theme.closeMenu();
    this.queueOpen.update((open) => !open);
  }

  onEscape(): void {
    if (this.widgetMode()) {
      void this.toggleWidgetMode();
      return;
    }
    if (this.theme.closeMenu()) return;
    if (this.queueOpen()) this.queueOpen.set(false);
  }

  // ── Vista compacta (widget) ──────────────────────────────────────────────

  /** Alterna entre la vista completa y el widget con un solo clic. */
  async toggleWidgetMode(): Promise<void> {
    const next = !this.widgetMode();
    if (next) {
      this.theme.closeMenu();
      this.queueOpen.set(false);
    }
    this.widgetMode.set(next);
    await this.applyWindowMode(next);
  }

  /** Encoge la ventana al tamaño del widget y la devuelve a su tamaño y sitio. */
  private async applyWindowMode(widget: boolean): Promise<void> {
    const win = this.window;
    if (!win) return;
    try {
      if (widget) {
        const [size, position] = await Promise.all([
          win.outerSize(),
          win.outerPosition(),
        ]);
        this.fullWindowBounds = {
          width: size.width,
          height: size.height,
          x: position.x,
          y: position.y,
        };
        await win.setMinSize(new LogicalSize(WIDGET_WIDTH, WIDGET_HEIGHT));
        await win.setMaxSize(new LogicalSize(WIDGET_WIDTH, WIDGET_HEIGHT));
        await win.setSize(new LogicalSize(WIDGET_WIDTH, WIDGET_HEIGHT));
        // El área disponible de la pantalla excluye la barra de tareas.
        const screen = window.screen as Screen & {
          availLeft?: number;
          availTop?: number;
        };
        const availLeft = screen.availLeft ?? 0;
        const availTop = screen.availTop ?? 0;
        if (
          screen.availWidth >= WIDGET_WIDTH &&
          screen.availHeight >= WIDGET_HEIGHT
        ) {
          const x =
            availLeft + screen.availWidth - WIDGET_WIDTH - WIDGET_MARGIN;
          const y =
            availTop + screen.availHeight - WIDGET_HEIGHT - WIDGET_MARGIN;
          await win.setPosition(
            new LogicalPosition(Math.round(x), Math.round(y)),
          );
        } else {
          await win.center();
        }
        return;
      }

      await win.setMinSize(new LogicalSize(FULL_MIN_WIDTH, FULL_MIN_HEIGHT));
      await win.setMaxSize(new LogicalSize(FULL_MAX_WIDTH, FULL_MAX_HEIGHT));
      const bounds = this.fullWindowBounds;
      if (bounds) {
        await win.setSize(new PhysicalSize(bounds.width, bounds.height));
        await win.setPosition(new PhysicalPosition(bounds.x, bounds.y));
      } else {
        await win.setSize(
          new LogicalSize(FULL_DEFAULT_WIDTH, FULL_DEFAULT_HEIGHT),
        );
        await win.center();
      }
    } catch {
      // Sin permisos de ventana la app cambia de vista sin redimensionar.
    }
  }

  /** Al abrir el selector de temas se cierra la cola para evitar solapes. */
  onThemeMenuOpened(): void {
    this.queueOpen.set(false);
  }

  /** Persiste el tema elegido en session.json (la caché local ya la aplica el servicio). */
  onThemeChanged(): void {
    this.schedulePersist(120);
  }

  /** Añade una copia de la pista al final de la cola. */
  addToQueue(track: Track): void {
    this.queue.update((items) => [...items, { id: createQueueId(), track }]);
    this.schedulePersist(120);
  }

  async removeQueueItem(index: number): Promise<void> {
    const list = this.queue();
    if (index < 0 || index >= list.length) return;

    const current = this.queueIndex();
    const removingCurrent = current === index;
    this.queue.set(list.filter((_, position) => position !== index));

    if (removingCurrent) {
      this.queueIndex.set(null);
      this.nowPlaying.set(null);
      this.playbackError.set(null);
      try {
        await this.library.stopTrack();
      } catch (error) {
        this.playbackError.set(this.describeError(error));
      }
    } else if (current !== null && index < current) {
      this.queueIndex.set(current - 1);
    }
    this.schedulePersist(120);
  }

  async clearQueue(): Promise<void> {
    if (this.queue().length === 0) return;
    const hadActive = this.queueIndex() !== null || this.nowPlaying() !== null;

    this.queue.set([]);
    this.queueIndex.set(null);
    this.nowPlaying.set(null);

    if (hadActive) {
      this.playbackError.set(null);
      try {
        await this.library.stopTrack();
      } catch (error) {
        this.playbackError.set(this.describeError(error));
      }
    }
    this.schedulePersist(120);
  }

  /** Mueve una entrada de la cola (desde/hacia índices de la lista actual). */
  moveQueueItem(from: number, to: number): void {
    const list = this.queue();
    if (
      from === to ||
      from < 0 ||
      to < 0 ||
      from >= list.length ||
      to >= list.length
    ) {
      return;
    }

    const reordered = [...list];
    const [moved] = reordered.splice(from, 1);
    reordered.splice(to, 0, moved);
    this.queue.set(reordered);

    // Mantener el índice de la pista actual apuntando a la misma entrada.
    const current = this.queueIndex();
    if (current !== null) {
      let updated = current;
      if (current === from) updated = to;
      else if (from < current && to >= current) updated = current - 1;
      else if (from > current && to <= current) updated = current + 1;
      this.queueIndex.set(updated);
    }
    this.schedulePersist(120);
  }

  // ── Sesión persistente ───────────────────────────────────────────────────

  private async bootstrap(): Promise<void> {
    let session: PlayerSession | null = null;
    try {
      session = await this.library.loadSession();
    } catch {
      session = null;
    }

    this.restoringSession = true;
    try {
      if (session) this.restoreSessionState(session);
      this.sessionReady = true;

      if (session) {
        // Restaurar la pista y escanear la última carpeta en paralelo para que
        // el reproductor esté listo cuanto antes.
        const restoringPlayback = this.restoreNativePlayback(session);
        if (session.folder) await this.load(session.folder);
        await restoringPlayback;
      } else {
        try {
          this.onPlaybackState(await this.library.getPlaybackState());
        } catch {
          // Sin backend (por ejemplo vista previa en navegador).
        }
      }
    } finally {
      this.restoringSession = false;
    }

    if (session) this.schedulePersist(300);
  }

  private restoreSessionState(session: PlayerSession): void {
    this.theme.restore(session.theme);

    const queue: QueueItem[] = Array.isArray(session.queue)
      ? session.queue
          .filter((item) => Boolean(item?.track?.path))
          .map((item) => ({
            id: item.id || createQueueId(),
            track: item.track,
          }))
      : [];

    let index =
      typeof session.currentIndex === "number" &&
      session.currentIndex >= 0 &&
      session.currentIndex < queue.length
        ? session.currentIndex
        : null;
    let track =
      session.track ?? (index !== null ? (queue[index]?.track ?? null) : null);

    if (track) {
      if (index === null || queue[index]?.track.path !== track.path) {
        const found = queue.findIndex(
          (item) => item.track.path === track.path,
        );
        if (found >= 0) {
          index = found;
        } else {
          queue.push({ id: createQueueId(), track });
          index = queue.length - 1;
        }
      }
    } else {
      index = null;
    }

    this.queue.set(queue);
    this.queueIndex.set(track ? index : null);
    this.nowPlaying.set(track && index !== null ? queue[index].track : null);

    const level = this.clamp01(
      typeof session.volume === "number" ? session.volume : DEFAULT_VOLUME,
    );
    if (level > 0) this.lastAudibleVolume = level;
    this.playback.set({
      status: "stopped",
      trackPath: track?.path ?? null,
      positionMs: 0,
      durationMs: track ? Math.round(track.durationMs) : 0,
      volume: level,
    });
  }

  private async restoreNativePlayback(session: PlayerSession): Promise<void> {
    const track = this.nowPlaying();
    const level = this.volume();

    if (!track) {
      try {
        await this.library.setVolume(level);
        this.onPlaybackState(await this.library.getPlaybackState());
      } catch {
        // Si no hay dispositivo de audio, el error aparecerá al reproducir.
      }
      return;
    }

    const duration = Math.round(track.durationMs);
    const rawPosition = Number.isFinite(session.positionMs)
      ? Math.max(0, session.positionMs)
      : 0;
    const clamped =
      duration > 0 ? Math.min(rawPosition, duration) : rawPosition;
    // Si se cerró con la pista terminada, se restaura desde el inicio.
    const position = duration > 0 && clamped >= duration ? 0 : clamped;

    this.playbackError.set(null);
    try {
      await this.library.restoreTrack(
        track.path,
        duration,
        Math.round(position),
        level,
      );
      this.onPlaybackState(await this.library.getPlaybackState());
    } catch (error) {
      this.playbackError.set(this.describeError(error));
      try {
        await this.library.setVolume(level);
        this.onPlaybackState(await this.library.getPlaybackState());
      } catch {
        // Sin backend de audio disponible.
      }
    }
  }

  private buildSession(): PlayerSession {
    const playback = this.playback();
    const status = playback?.status ?? "stopped";
    const keepPosition = status === "playing" || status === "paused";
    return {
      folder: this.folder(),
      queue: this.queue(),
      currentIndex: this.queueIndex(),
      track: this.nowPlaying(),
      positionMs: keepPosition
        ? Math.max(0, Math.round(playback?.positionMs ?? 0))
        : 0,
      volume: this.volume(),
      theme: this.theme.theme(),
    };
  }

  private schedulePersist(delay = PERSIST_DEBOUNCE_MS): void {
    if (!this.sessionReady || this.restoringSession || this.destroyed) return;
    if (this.persistTimer !== null) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushSession();
    }, delay);
  }

  private async flushSession(): Promise<void> {
    if (!this.sessionReady || this.restoringSession) return;
    if (this.saveInFlight) {
      this.savePending = true;
      return;
    }
    this.saveInFlight = true;
    try {
      do {
        this.savePending = false;
        const session = this.buildSession();
        try {
          await this.library.saveSession(session);
        } catch {
          // La persistencia es best-effort (por ejemplo fuera de Tauri).
        }
      } while (this.savePending);
    } finally {
      this.saveInFlight = false;
    }
  }

  // ── Internos ─────────────────────────────────────────────────────────────

  private async load(folder: string): Promise<void> {
    this.scanning.set(true);
    this.error.set(null);
    try {
      const result: ScanResult = await this.library.scanFolder(folder);
      this.folder.set(result.folder);
      this.tracks.set(result.tracks);
      this.elapsedMs.set(result.elapsedMs);
      this.query.set("");
      this.schedulePersist(200);
    } catch (error) {
      this.error.set(this.describeError(error));
    } finally {
      this.scanning.set(false);
    }
  }

  private onPlaybackState(state: PlaybackState): void {
    const previous = this.playback();
    this.playback.set(state);

    // Si el estado viene de fuera (recarga en caliente, por ejemplo),
    // recuperamos la pista activa. Solo cuando hay una entrada activa en la
    // cola: al quitarla o vaciarla, un evento de "detenido" con la ruta antigua
    // no debe volver a mostrar la pista en el reproductor.
    if (state.trackPath && this.queueIndex() !== null) {
      const known = this.nowPlaying();
      if (known?.path !== state.trackPath) {
        const queued = this.queue()[this.queueIndex() ?? -1]?.track;
        const found =
          queued?.path === state.trackPath
            ? queued
            : this.tracks().find((track) => track.path === state.trackPath);
        if (found) this.nowPlaying.set(found);
      }
    }

    const statusChanged = previous?.status !== state.status;
    const trackChanged = previous?.trackPath !== state.trackPath;
    const volumeChanged = previous?.volume !== state.volume;

    if (statusChanged || trackChanged) {
      this.schedulePersist(150);
    } else if (volumeChanged && previous) {
      this.schedulePersist(400);
    }

    if (
      state.status === "ended" &&
      previous?.status !== "ended" &&
      state.trackPath
    ) {
      void this.advanceAfterEnded();
    }
  }

  private async advanceAfterEnded(): Promise<void> {
    const next = this.nextQueueIndex();
    if (next !== null) await this.startQueueIndex(next);
  }

  private async startQueueIndex(index: number): Promise<void> {
    const item = this.queue()[index];
    if (!item) return;

    const previousIndex = this.queueIndex();
    const previousTrack = this.nowPlaying();
    this.queueIndex.set(index);

    const ok = await this.startTrack(item.track);
    if (!ok) {
      this.queueIndex.set(previousIndex);
      this.nowPlaying.set(previousTrack);
      return;
    }
    this.schedulePersist(120);
  }

  private async startTrack(track: Track): Promise<boolean> {
    this.playbackError.set(null);
    try {
      await this.library.playTrack(track.path, Math.round(track.durationMs));
      this.nowPlaying.set(track);
      this.schedulePersist(150);
      return true;
    } catch (error) {
      this.playbackError.set(this.describeError(error));
      return false;
    }
  }

  private applyVolume(volume: number): void {
    const level = this.clamp01(volume);
    if (level > 0) this.lastAudibleVolume = level;

    const state = this.playback();
    if (state) this.playback.set({ ...state, volume: level });

    this.library.setVolume(level).catch((error) => {
      this.playbackError.set(this.describeError(error));
    });
    this.schedulePersist(400);
  }

  private clamp01(value: number): number {
    return Math.min(1, Math.max(0, value));
  }

  private describeError(error: unknown): string {
    if (typeof error === "string") return error;
    if (error instanceof Error) return error.message;
    return "No se pudo completar la operación. Inténtalo de nuevo.";
  }
}
