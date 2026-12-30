import { Component, input, output } from "@angular/core";
import { formatClock } from "../../core/format";
import type {
  PlaybackStatus,
  Track,
} from "../../services/music-library.service";
import { DotMatrixComponent } from "../dot-matrix/dot-matrix.component";

@Component({
  selector: "app-player-bar",
  imports: [DotMatrixComponent],
  templateUrl: "./player-bar.component.html",
})
export class PlayerBarComponent {
  readonly track = input<Track | null>(null);
  readonly error = input<string | null>(null);
  readonly status = input<PlaybackStatus>("stopped");
  readonly statusLabel = input("");
  readonly playButtonLabel = input("Reproducir");
  readonly positionMs = input(0);
  readonly durationMs = input(0);
  readonly seekFill = input("0%");
  readonly volume = input(0.8);
  readonly volumePercent = input(80);
  readonly volumeFill = input("80%");
  readonly canSeek = input(false);
  readonly hasPrevious = input(false);
  readonly hasNext = input(false);

  readonly togglePlayback = output<void>();
  readonly previous = output<void>();
  readonly next = output<void>();
  readonly stop = output<void>();
  readonly toggleMute = output<void>();
  readonly seekInput = output<Event>();
  readonly seekCommit = output<Event>();
  readonly volumeInput = output<Event>();
  readonly dismissError = output<void>();

  protected readonly formatClock = formatClock;

  protected readonly iconButtonClass =
    "grid size-[34px] flex-none place-items-center rounded-full border border-transparent bg-transparent text-muted transition-colors hover:border-line hover:bg-surface/60 hover:text-ink disabled:cursor-default disabled:opacity-30 disabled:hover:border-transparent disabled:hover:bg-transparent disabled:hover:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
}
