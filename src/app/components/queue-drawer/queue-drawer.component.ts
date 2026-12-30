import { Component, input, output, signal } from "@angular/core";
import { formatDuration, formatTotalDuration } from "../../core/format";
import type {
  PlaybackStatus,
  QueueItem,
} from "../../services/music-library.service";
import { DotMatrixComponent } from "../dot-matrix/dot-matrix.component";

@Component({
  selector: "app-queue-drawer",
  imports: [DotMatrixComponent],
  templateUrl: "./queue-drawer.component.html",
})
export class QueueDrawerComponent {
  readonly open = input(false);
  readonly items = input.required<QueueItem[]>();
  readonly currentIndex = input<number | null>(null);
  readonly playbackStatus = input<PlaybackStatus>("stopped");
  readonly totalDurationMs = input(0);

  readonly close = output<void>();
  readonly play = output<number>();
  readonly remove = output<number>();
  readonly move = output<{ from: number; to: number }>();
  readonly clear = output<void>();

  protected readonly dragIndex = signal<number | null>(null);
  protected readonly dragOverIndex = signal<number | null>(null);

  protected readonly formatDuration = formatDuration;
  protected readonly formatTotalDuration = formatTotalDuration;

  protected readonly iconButtonClass =
    "grid size-7 flex-none place-items-center rounded-full border-0 bg-transparent p-0 text-muted transition-colors hover:bg-surface/60 hover:text-ink disabled:cursor-default disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  protected isPlaying(): boolean {
    return this.playbackStatus() === "playing";
  }

  protected isCurrent(index: number): boolean {
    return this.currentIndex() === index;
  }

  protected itemClass(index: number): string {
    const base =
      "group flex items-center gap-1 rounded-xl border px-2 py-2 transition-colors select-none";
    if (
      this.dragIndex() !== null &&
      this.dragOverIndex() === index &&
      this.dragIndex() !== index
    ) {
      return `${base} border-accent/70 bg-accent/15 ring-2 ring-accent/20`;
    }
    if (this.isCurrent(index)) {
      return `${base} border-accent/30 bg-accent/[0.08]`;
    }
    return `${base} border-line bg-surface/20 hover:border-surface hover:bg-surface/45`;
  }

  protected badgeClass(index: number): string {
    const base =
      "grid size-8 flex-none place-items-center rounded-lg text-[12.5px] font-semibold tabular-nums";
    return this.isCurrent(index)
      ? `${base} bg-accent/15 text-accent`
      : `${base} bg-surface/40 text-muted group-hover:bg-surface/70 group-hover:text-ink`;
  }

  protected dragHandleClass(): string {
    return this.dragIndex() !== null
      ? "material-icons flex-none cursor-grabbing text-[18px] text-accent"
      : "material-icons flex-none cursor-grab text-[18px] text-faint group-hover:text-muted";
  }

  protected onDragStart(event: DragEvent, index: number): void {
    this.dragIndex.set(index);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", String(index));
    }
  }

  protected onDragOver(event: DragEvent, index: number): void {
    if (this.dragIndex() === null) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    if (this.dragOverIndex() !== index) this.dragOverIndex.set(index);
  }

  protected onDragLeave(index: number): void {
    if (this.dragOverIndex() === index) this.dragOverIndex.set(null);
  }

  protected onDrop(event: DragEvent, index: number): void {
    event.preventDefault();
    // Solo se aceptan arrastres iniciados dentro de la cola.
    const data = event.dataTransfer?.getData("text/plain") ?? "";
    const fallback = data === "" ? NaN : Number(data);
    const from = this.dragIndex() ?? fallback;
    this.onDragEnd();
    if (Number.isInteger(from) && from !== index) {
      this.move.emit({ from, to: index });
    }
  }

  protected onDragEnd(): void {
    this.dragIndex.set(null);
    this.dragOverIndex.set(null);
  }
}
