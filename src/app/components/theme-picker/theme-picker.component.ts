import { Component, inject, output } from "@angular/core";
import type { ThemeId } from "../../services/music-library.service";
import { ThemeService } from "../../services/theme.service";

@Component({
  selector: "app-theme-picker",
  templateUrl: "./theme-picker.component.html",
  host: { "(document:click)": "onDocumentClick($event)" },
})
export class ThemePickerComponent {
  protected readonly themeStore = inject(ThemeService);

  /** Se emite al abrir el menú para que el contenedor cierre la cola. */
  readonly menuOpened = output<void>();
  /** Se emite cuando el usuario elige un tema distinto. */
  readonly selected = output<void>();

  protected toggleMenu(): void {
    this.themeStore.toggleMenu();
    if (this.themeStore.menuOpen()) this.menuOpened.emit();
  }

  protected select(id: ThemeId): void {
    if (this.themeStore.select(id)) this.selected.emit();
  }

  /** Cierra el selector de temas al hacer clic fuera de él. */
  protected onDocumentClick(event: MouseEvent): void {
    if (!this.themeStore.menuOpen()) return;
    const target = event.target;
    if (target instanceof Element && target.closest("[data-theme-menu]")) return;
    this.themeStore.closeMenu();
  }

  protected buttonClass(): string {
    const base =
      "inline-flex h-10 items-center justify-center gap-1.5 rounded-full border px-3.5 font-mono text-[11px] font-bold tracking-[0.12em] whitespace-nowrap uppercase transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
    return this.themeStore.menuOpen()
      ? `${base} border-accent/50 bg-accent/10 text-accent`
      : `${base} border-line bg-panel/60 text-ink hover:border-surface hover:bg-surface/40`;
  }

  protected optionClass(id: ThemeId): string {
    const base =
      "flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent";
    return this.themeStore.theme() === id
      ? `${base} border-accent/40 bg-accent/10`
      : `${base} border-transparent bg-transparent hover:bg-surface/40`;
  }
}
