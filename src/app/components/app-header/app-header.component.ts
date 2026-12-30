import { Component, input, output } from "@angular/core";
import { DotMatrixComponent } from "../dot-matrix/dot-matrix.component";
import { ThemePickerComponent } from "../theme-picker/theme-picker.component";

@Component({
  selector: "app-header",
  imports: [DotMatrixComponent, ThemePickerComponent],
  templateUrl: "./app-header.component.html",
})
export class AppHeaderComponent {
  readonly folder = input<string | null>(null);
  readonly scanning = input(false);
  readonly showQueue = input(false);
  readonly queueCount = input(0);
  readonly queueOpen = input(false);

  readonly chooseFolder = output<void>();
  readonly toggleQueue = output<void>();
  readonly themeMenuOpened = output<void>();
  readonly themeSelected = output<void>();

  protected queueButtonClass(): string {
    const base =
      "inline-flex h-10 items-center justify-center gap-2 rounded-full border px-3.5 font-mono text-[11px] font-bold tracking-[0.12em] whitespace-nowrap uppercase transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-progress disabled:opacity-65";
    return this.queueOpen()
      ? `${base} border-accent/50 bg-accent/10 text-accent`
      : `${base} border-line bg-panel/60 text-ink hover:border-surface hover:bg-surface/40`;
  }

  protected folderButtonClass(): string {
    return "inline-flex h-10 items-center justify-center gap-2 rounded-full border border-transparent bg-linear-to-r from-accent to-accent-strong px-4 font-mono text-[11px] font-bold tracking-[0.12em] whitespace-nowrap text-ink-dark uppercase shadow-[0_8px_18px_-10px_rgba(0,0,0,0.75)] transition hover:brightness-[1.06] active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-progress disabled:opacity-65";
  }
}
