import { Component, DestroyRef, inject, input, output, signal } from "@angular/core";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow, type Window } from "@tauri-apps/api/window";
import { formatClock } from "../../core/format";
import type {
  PlaybackStatus,
  Track,
} from "../../services/music-library.service";
import { DotMatrixComponent } from "../dot-matrix/dot-matrix.component";

/**
 * Vista compacta (widget): una caja con lo que suena y los controles
 * esenciales. Se muestra dentro de la misma ventana, encogida, sin cambiar
 * la identidad visual de la app (panel, puntos y acento).
 */
@Component({
  selector: "app-widget-player",
  imports: [DotMatrixComponent],
  templateUrl: "./widget-player.component.html",
  host: { class: "contents" },
})
export class WidgetPlayerComponent {
  readonly track = input<Track | null>(null);
  readonly status = input<PlaybackStatus>("stopped");
  readonly statusLabel = input("");
  readonly playButtonLabel = input("Reproducir");
  readonly positionMs = input(0);
  readonly durationMs = input(0);
  readonly seekFill = input("0%");
  readonly canSeek = input(false);
  readonly hasPrevious = input(false);
  readonly hasNext = input(false);

  readonly togglePlayback = output<void>();
  readonly previous = output<void>();
  readonly next = output<void>();
  readonly seekInput = output<Event>();
  readonly seekCommit = output<Event>();
  readonly restore = output<void>();

  private readonly window: Window | null = isTauri() ? getCurrentWindow() : null;
  private readonly destroyRef = inject(DestroyRef);

  protected readonly available = this.window !== null;
  protected readonly pinned = signal(false);
  protected readonly formatClock = formatClock;

  constructor() {
    const win = this.window;
    if (win) {
      win
        .isAlwaysOnTop()
        .then((value) => this.pinned.set(value))
        .catch(() => {
          // Sin permiso de ventana se queda desanclado.
        });
      // Al salir del modo widget se quita el anclaje.
      this.destroyRef.onDestroy(() => {
        if (this.pinned()) {
          win.setAlwaysOnTop(false).catch(() => {
            // Sin permiso de ventana no hay nada que revertir.
          });
        }
      });
    }
  }

  protected togglePin(): void {
    const win = this.window;
    if (!win) return;
    const next = !this.pinned();
    this.pinned.set(next);
    win.setAlwaysOnTop(next).catch(() => this.pinned.set(!next));
  }

  protected readonly iconButtonClass =
    "grid size-8 flex-none place-items-center rounded-full border border-transparent bg-transparent text-muted transition-colors hover:border-line hover:bg-surface/60 hover:text-ink disabled:cursor-default disabled:opacity-30 disabled:hover:border-transparent disabled:hover:bg-transparent disabled:hover:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  protected close(): void {
    const win = this.window;
    if (!win) return;
    win.close().catch(() => {
      // Sin permiso de ventana la acción no se ejecuta.
    });
  }
}
