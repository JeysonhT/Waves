import {
  Component,
  DestroyRef,
  OnInit,
  inject,
  output,
  signal,
} from "@angular/core";
import { isTauri } from "@tauri-apps/api/core";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow, type Window } from "@tauri-apps/api/window";
import { DotMatrixComponent } from "../dot-matrix/dot-matrix.component";

type ResizeDirection =
  | "East"
  | "North"
  | "NorthEast"
  | "NorthWest"
  | "South"
  | "SouthEast"
  | "SouthWest"
  | "West";

interface ResizeHandle {
  direction: ResizeDirection;
  /** Clases completas (Tailwind las detecta como literales en el TS). */
  class: string;
}

/**
 * Barra de título propia: la ventana nativa va sin marco (`decorations: false`),
 * así que esta franja arrastra la ventana, aloja los botones de minimizar,
 * maximizar (solo si la ventana es maximizable) y cerrar, y unos tiradores
 * invisibles en bordes y esquinas permiten redimensionarla.
 */
@Component({
  selector: "app-title-bar",
  imports: [DotMatrixComponent],
  templateUrl: "./title-bar.component.html",
  host: { class: "contents" },
})
export class TitleBarComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly window: Window | null = isTauri() ? getCurrentWindow() : null;
  private unlistenResized: UnlistenFn | null = null;
  private destroyed = false;

  /** Fuera de Tauri (vista previa en navegador) no hay controles de ventana. */
  /** Pide al contenedor cambiar a la vista compacta (widget). */
  readonly widgetModeToggle = output<void>();

  protected readonly available = signal(this.window !== null);
  protected readonly maximizable = signal(false);
  protected readonly maximized = signal(false);

  protected readonly resizeHandles: ReadonlyArray<ResizeHandle> = [
    {
      direction: "North",
      class: "fixed top-0 right-2 left-2 z-[70] h-1 cursor-ns-resize",
    },
    {
      direction: "South",
      class: "fixed right-2 bottom-0 left-2 z-[70] h-1 cursor-ns-resize",
    },
    {
      direction: "West",
      class: "fixed top-2 bottom-2 left-0 z-[70] w-1 cursor-ew-resize",
    },
    {
      direction: "East",
      class: "fixed top-2 right-0 bottom-2 z-[70] w-1 cursor-ew-resize",
    },
    {
      direction: "NorthWest",
      class: "fixed top-0 left-0 z-[80] size-2.5 cursor-nwse-resize",
    },
    {
      direction: "NorthEast",
      class: "fixed top-0 right-0 z-[80] size-2.5 cursor-nesw-resize",
    },
    {
      direction: "SouthWest",
      class: "fixed bottom-0 left-0 z-[80] size-2.5 cursor-nesw-resize",
    },
    {
      direction: "SouthEast",
      class: "fixed right-0 bottom-0 z-[80] size-2.5 cursor-nwse-resize",
    },
  ];

  ngOnInit(): void {
    const win = this.window;
    if (!win) return;

    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.unlistenResized?.();
    });

    void this.syncWindowState(win);
  }

  protected minimize(): void {
    void this.runWindowAction((win) => win.minimize());
  }

  protected close(): void {
    void this.runWindowAction((win) => win.close());
  }

  protected toggleMaximize(): void {
    if (!this.window || !this.maximizable()) return;
    void this.runWindowAction(async (win) => {
      await win.toggleMaximize();
      const maximized = await win.isMaximized();
      if (!this.destroyed) this.maximized.set(maximized);
    });
  }

  protected onBarDoubleClick(event: MouseEvent): void {
    if (event.target !== event.currentTarget) return;
    this.toggleMaximize();
  }

  protected startResize(direction: ResizeDirection, event: MouseEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    void this.runWindowAction((win) => win.startResizeDragging(direction));
  }

  private async syncWindowState(win: Window): Promise<void> {
    try {
      const [maximizable, maximized] = await Promise.all([
        win.isMaximizable(),
        win.isMaximized(),
      ]);
      if (this.destroyed) return;
      this.maximizable.set(maximizable);
      this.maximized.set(maximized);
      if (!maximizable) return;

      // Solo hace falta seguir el estado si la ventana puede maximizarse.
      this.unlistenResized = await win.onResized(() => {
        void win
          .isMaximized()
          .then((value) => {
            if (!this.destroyed) this.maximized.set(value);
          })
          .catch(() => {
            // Sin permiso para consultar el estado; se conserva el último.
          });
      });
      if (this.destroyed) this.unlistenResized?.();
    } catch {
      // Permisos no concedidos o entorno sin ventana nativa.
    }
  }

  private async runWindowAction(
    action: (win: Window) => Promise<void>,
  ): Promise<void> {
    const win = this.window;
    if (!win) return;
    try {
      await action(win);
    } catch {
      // Sin permisos de ventana la acción simplemente no se ejecuta.
    }
  }
}
