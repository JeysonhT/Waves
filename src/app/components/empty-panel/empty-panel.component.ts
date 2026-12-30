import { Component, input } from "@angular/core";

/** Panel vacío reutilizable para estados sin pistas o sin resultados. */
@Component({
  selector: "app-empty-panel",
  template: `
    <section
      class="flex flex-1 flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-line bg-panel/50 px-6 py-12 text-center"
    >
      <span
        class="grid size-14 place-items-center rounded-2xl border border-line bg-panel text-faint"
        aria-hidden="true"
      >
        <span class="material-icons text-[28px]">{{ icon() }}</span>
      </span>
      <h2 class="text-lg font-semibold tracking-[-0.01em]">{{ title() }}</h2>
      <p class="max-w-[48ch] text-sm leading-relaxed text-muted">
        <ng-content></ng-content>
      </p>
    </section>
  `,
})
export class EmptyPanelComponent {
  readonly icon = input.required<string>();
  readonly title = input.required<string>();
}
