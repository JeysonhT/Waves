import { Component, input } from "@angular/core";

/** Barra superior de análisis: una cinta de puntos que recorre la pantalla. */
@Component({
  selector: "app-scan-progress",
  template: `
    <div class="scan-track" [class.is-active]="active()" aria-hidden="true">
      <div class="scan-marquee"></div>
    </div>
  `,
  styles: `
    .scan-track {
      pointer-events: none;
      position: fixed;
      top: var(--titlebar-height, 0px);
      right: 0;
      left: 0;
      z-index: 60;
      height: 3px;
      overflow: hidden;
      opacity: 0;
      transition: opacity 0.2s ease;
    }

    .scan-track.is-active {
      opacity: 1;
    }

    .scan-marquee {
      position: absolute;
      inset-block: 0;
      left: 0;
      width: 34%;
      background: repeating-linear-gradient(
        to right,
        var(--palette-accent) 0 6px,
        transparent 6px 12px
      );
      animation: scan-slide 1.05s linear infinite;
    }

    @keyframes scan-slide {
      from {
        transform: translateX(-100%);
      }
      to {
        transform: translateX(400%);
      }
    }
  `,
})
export class ScanProgressComponent {
  readonly active = input(false);
}
