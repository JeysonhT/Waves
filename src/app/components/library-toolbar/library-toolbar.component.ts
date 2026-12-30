import { Component, input, model, output } from "@angular/core";

@Component({
  selector: "app-library-toolbar",
  templateUrl: "./library-toolbar.component.html",
})
export class LibraryToolbarComponent {
  /** Búsqueda en dos direcciones con el contenedor (`[(query)]`). */
  readonly query = model("");
  readonly visibleCount = input(0);
  readonly totalCount = input(0);
  readonly scanning = input(false);
  readonly rescan = output<void>();

  protected onSearch(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  protected clearSearch(): void {
    this.query.set("");
  }
}
