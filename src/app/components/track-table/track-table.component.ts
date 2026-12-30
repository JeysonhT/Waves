import { Component, input, output } from "@angular/core";
import {
  formatBytes,
  formatDetails,
  formatDuration,
  isLossless,
} from "../../core/format";
import {
  SORTABLE_COLUMNS,
  type SortDirection,
  type SortKey,
} from "../../core/tracks";
import type {
  PlaybackStatus,
  Track,
} from "../../services/music-library.service";
import { DotMatrixComponent } from "../dot-matrix/dot-matrix.component";

@Component({
  selector: "app-track-table",
  imports: [DotMatrixComponent],
  templateUrl: "./track-table.component.html",
})
export class TrackTableComponent {
  readonly tracks = input.required<Track[]>();
  readonly nowPlayingPath = input<string | null>(null);
  readonly playbackStatus = input<PlaybackStatus>("stopped");
  readonly sortKey = input.required<SortKey>();
  readonly sortDirection = input.required<SortDirection>();

  readonly activate = output<Track>();
  readonly sort = output<SortKey>();
  readonly addToQueue = output<Track>();

  protected readonly columns = SORTABLE_COLUMNS;
  protected readonly rowClass =
    "group cursor-pointer outline-none transition-colors hover:bg-surface/50 focus-visible:bg-surface/70 focus-visible:shadow-[inset_2px_0_0_var(--palette-accent)]";
  protected readonly activeRowClass =
    "group cursor-pointer outline-none transition-colors bg-accent/[0.07] hover:bg-accent/10 focus-visible:bg-accent/10 focus-visible:shadow-[inset_2px_0_0_var(--palette-accent)]";

  protected readonly formatDuration = formatDuration;
  protected readonly formatBytes = formatBytes;
  protected readonly formatDetails = formatDetails;

  protected isCurrent(track: Track): boolean {
    return this.nowPlayingPath() === track.path;
  }

  protected isPlaying(): boolean {
    return this.playbackStatus() === "playing";
  }

  protected ariaSort(key: SortKey): "ascending" | "descending" | "none" {
    if (this.sortKey() !== key) return "none";
    return this.sortDirection() === "asc" ? "ascending" : "descending";
  }

  /** Nombre del icono de Material Icons que indica el orden de la columna. */
  protected indicator(key: SortKey): string {
    if (this.sortKey() !== key) return "unfold_more";
    return this.sortDirection() === "asc" ? "arrow_drop_up" : "arrow_drop_down";
  }

  protected onRowKeydown(event: KeyboardEvent, track: Track): void {
    // Ignora las teclas originadas en botones internos de la fila.
    if (event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    this.activate.emit(track);
  }

  protected onAddToQueue(event: Event, track: Track): void {
    event.stopPropagation();
    this.addToQueue.emit(track);
  }

  protected formatChipClass(format: string): string {
    const base =
      "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold tracking-[0.08em] uppercase";
    return isLossless(format)
      ? `${base} border-accent/40 bg-accent/10 text-accent`
      : `${base} border-line bg-surface/30 text-muted`;
  }
}
