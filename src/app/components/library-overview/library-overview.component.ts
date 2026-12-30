import { Component, computed, input } from "@angular/core";
import { formatBytes, formatTotalDuration } from "../../core/format";

interface OverviewStat {
  label: string;
  value: string;
  accent: boolean;
  hint: string | null;
}

@Component({
  selector: "app-library-overview",
  templateUrl: "./library-overview.component.html",
})
export class LibraryOverviewComponent {
  readonly folder = input.required<string>();
  readonly name = input.required<string>();
  readonly trackCount = input(0);
  readonly totalDurationMs = input(0);
  readonly totalSizeBytes = input(0);
  readonly elapsedMs = input<number | null>(null);

  protected readonly stats = computed<ReadonlyArray<OverviewStat>>(() => [
    {
      label: "Pistas",
      value: String(this.trackCount()),
      accent: false,
      hint: null,
    },
    {
      label: "Duración",
      value: formatTotalDuration(this.totalDurationMs()),
      accent: false,
      hint: null,
    },
    {
      label: "Tamaño",
      value: formatBytes(this.totalSizeBytes()),
      accent: false,
      hint: null,
    },
    {
      label: "Análisis",
      value: this.elapsedMs() === null ? "—" : `${this.elapsedMs()} ms`,
      accent: true,
      hint: "Tiempo que tardó Rust en recorrer y analizar la carpeta",
    },
  ]);

  protected statCardClass(accent: boolean): string {
    const base = "min-w-[108px] rounded-xl border px-3.5 py-2.5";
    return accent
      ? `${base} border-accent/40 bg-accent/10`
      : `${base} border-line bg-panel/70`;
  }
}
