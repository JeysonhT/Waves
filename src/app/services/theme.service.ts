import { Injectable, computed, signal } from "@angular/core";
import type { ThemeId } from "./music-library.service";

const THEME_STORAGE_KEY = "waveview.theme";
const DEFAULT_THEME: ThemeId = "nothing";

export interface ThemeOption {
  id: ThemeId;
  name: string;
  description: string;
  /** Muestras [fondo, superficie, acento, acento fuerte] para la vista previa. */
  swatches: readonly string[];
}

export const THEMES: ReadonlyArray<ThemeOption> = [
  {
    id: "nothing",
    name: "Nothing",
    description: "Monocromo · rojo Glyph sobre negro",
    swatches: ["#050505", "#2e2e2e", "#ff3b30", "#f2f2f2"],
  },
  {
    id: "catppuccin",
    name: "Catppuccin",
    description: "Mocha · malva y rosa pastel",
    swatches: ["#1e1e2e", "#45475a", "#cba6f7", "#f5c2e7"],
  },
  {
    id: "gruvbox",
    name: "Gruvbox",
    description: "Dark · amarillo y naranja cálidos",
    swatches: ["#282828", "#504945", "#fabd2f", "#fe8019"],
  },
];

export function isThemeId(value: unknown): value is ThemeId {
  return value === "nothing" || value === "catppuccin" || value === "gruvbox";
}

/** Lee el tema que el script de index.html ya aplicó a <html>. */
function readInitialTheme(): ThemeId {
  if (typeof document === "undefined") return DEFAULT_THEME;
  const attribute = document.documentElement.dataset["theme"];
  return isThemeId(attribute) ? attribute : DEFAULT_THEME;
}

/**
 * Tema visual activo. Las paletas viven en variables CSS (--palette-*) y se
 * activan con data-theme en <html>; este servicio mantiene el signal, el menú
 * desplegable y la caché síncrona en localStorage para evitar parpadeos.
 */
@Injectable({ providedIn: "root" })
export class ThemeService {
  readonly themes = THEMES;
  readonly theme = signal<ThemeId>(readInitialTheme());
  readonly menuOpen = signal(false);
  readonly currentTheme = computed(
    () => THEMES.find((option) => option.id === this.theme()) ?? THEMES[0],
  );

  constructor() {
    this.applyToDom(this.theme());
  }

  toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  /** Cierra el menú; devuelve true si estaba abierto (para consumir Escape). */
  closeMenu(): boolean {
    if (!this.menuOpen()) return false;
    this.menuOpen.set(false);
    return true;
  }

  /** Cambia el tema; devuelve true solo si hubo un cambio real. */
  select(theme: ThemeId): boolean {
    this.menuOpen.set(false);
    if (this.theme() === theme) return false;
    this.theme.set(theme);
    this.applyToDom(theme);
    return true;
  }

  /** Aplica el tema restaurado de la sesión si es válido y distinto del actual. */
  restore(value: unknown): boolean {
    if (!isThemeId(value) || value === this.theme()) return false;
    this.theme.set(value);
    this.applyToDom(value);
    return true;
  }

  private applyToDom(theme: ThemeId): void {
    if (typeof document !== "undefined") {
      document.documentElement.dataset["theme"] = theme;
    }
    try {
      // Caché síncrona para pintar el tema antes de cargar la sesión de Rust.
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Sin localStorage el tema sigue guardándose en session.json.
    }
  }
}
