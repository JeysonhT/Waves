import { Component, computed, input } from "@angular/core";

/**
 * Matriz de puntos estilo Glyph de Nothing. En reposo dibuja una silueta de
 * ecualizador determinista; con `active` los puntos parpadean en cascada.
 */
@Component({
  selector: "app-dot-matrix",
  template: `
    <span
      class="matrix"
      [class.is-active]="active()"
      [style.--cols]="columns()"
      [style.--dot]="dot() + 'px'"
      [style.--gap]="gap() + 'px'"
      aria-hidden="true"
    >
      @for (r of rowList(); track r) {
        @for (c of colList(); track c) {
          <i
            class="dot"
            [style.--c]="c"
            [style.--r]="r"
            [style.--base]="baseOpacity(c, r)"
            [style.--lo]="lowOpacity(c, r)"
            [style.--hi]="highOpacity(c, r)"
          ></i>
        }
      }
    </span>
  `,
  styles: `
    :host {
      display: inline-flex;
      line-height: 0;
      color: inherit;
    }

    .matrix {
      display: grid;
      grid-template-columns: repeat(var(--cols), var(--dot));
      grid-auto-rows: var(--dot);
      gap: var(--gap);
    }

    .dot {
      display: block;
      width: var(--dot);
      height: var(--dot);
      border-radius: 999px;
      background: currentColor;
      opacity: var(--base);
    }

    .matrix.is-active .dot {
      animation: dot-shimmer 0.9s ease-in-out infinite alternate;
      animation-delay: calc((var(--c) * 0.13s + var(--r) * 0.07s) * -1);
    }

    @keyframes dot-shimmer {
      from {
        opacity: var(--lo);
        transform: scale(0.82);
      }
      to {
        opacity: var(--hi);
        transform: scale(1);
      }
    }
  `,
})
export class DotMatrixComponent {
  readonly columns = input(5);
  readonly rows = input(4);
  readonly dot = input(3);
  readonly gap = input(2);
  readonly active = input(false);

  protected readonly colList = computed(() =>
    Array.from({ length: Math.max(1, Math.round(this.columns())) }, (_, i) => i),
  );

  protected readonly rowList = computed(() =>
    Array.from({ length: Math.max(1, Math.round(this.rows())) }, (_, i) => i),
  );

  /** Silueta de ecualizador determinista para el estado en reposo. */
  private isLit(c: number, r: number): boolean {
    const cols = this.colList().length;
    const rows = this.rowList().length;
    const level = Math.max(
      1,
      Math.round(
        (0.35 + 0.65 * Math.abs(Math.sin((c + 1) * 1.9 + cols * 0.35))) * rows,
      ),
    );
    return r >= rows - level;
  }

  protected baseOpacity(c: number, r: number): number {
    return this.isLit(c, r) ? 0.95 : 0.18;
  }

  protected lowOpacity(c: number, r: number): number {
    return this.isLit(c, r) ? 0.45 : 0.08;
  }

  protected highOpacity(c: number, r: number): number {
    return this.isLit(c, r) ? 1 : 0.5;
  }
}
