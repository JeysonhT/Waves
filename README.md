# WaveView

Reproductor de archivos multimedia de escritorio construido con **Tauri 2 (Rust) + Angular 22 + Tailwind CSS v4**.

## Estado actual

### Bloque 01 — Biblioteca de música

- Selección de carpeta mediante el diálogo nativo del sistema (`tauri-plugin-dialog`).
- Escaneo recursivo y en paralelo con Rust (`walkdir` + `rayon`): comando `scan_music_folder`.
- Lectura de metadatos con `lofty`: título, artista, álbum, género, duración, bitrate, frecuencia de muestreo y canales.
- Listado con búsqueda instantánea, orden por columnas y resumen de la carpeta (pistas, duración total, tamaño y tiempo de análisis).

### Bloque 02 — Reproducción nativa

- Motor de audio en Rust con `rodio` + Symphonia, en un hilo dedicado (`waveview-audio`).
- Formatos reproducibles: MP3, FLAC, WAV, OGG Vorbis, M4A/MP4/AAC, AIFF y ALAC.
- Controles: reproducir/pausar, anterior, siguiente, detener, barra de progreso con búsqueda de posición y volumen con silencio.
- Auto-avance a la siguiente pista de la cola al terminar una canción.
- Estado de reproducción enviado a Angular mediante el evento `playback-state`.

### Cola de reproducción y sesión persistente

- Panel lateral de **cola**: añadir pistas desde la biblioteca, reproducir cualquier entrada, quitar, vaciar y **reordenar arrastrando y soltando** o con los botones de subir/bajar (también accesibles por teclado).
- La primera vez que se reproduce una pista, la cola se llena con la biblioteca en el orden actual de la tabla; las pistas añadidas o quitadas después definen el orden de reproducción y el auto-avance.
- **Sesión persistente** en `session.json` dentro de la carpeta de datos de la app (Rust): última carpeta, cola completa, pista activa, posición, volumen y tema visual.
- Al abrir WaveView se vuelve a escanear la última carpeta y la última pista queda cargada **en pausa en el punto donde se dejó**, lista para continuar.

### Interfaz, temas y línea de diseño Nothing

- Estilizada con **Tailwind CSS v4** (`@tailwindcss/postcss`) y tokens de color semánticos (`canvas`, `panel`, `surface`, `line`, `ink`, `muted`, `faint`, `accent`, `accent-strong`, `ink-dark`, `danger`) definidos en `src/styles.css`.
- **Línea de diseño Nothing** (la de los puntitos) aplicada en toda la app: trama de puntos solo en el panel de bienvenida y en la carátula del reproductor (la lista de pistas y el fondo quedan lisos), separadores `dot-rule`, tipografía de matriz de puntos **Doto** (variable, incluida localmente en el bundle) para marca, titulares, cifras y relojes, etiquetas técnicas en monoespaciada mayúscula (`.tech`), chips y botones tipo píldora, sliders segmentados en puntitos, y glifos de matriz de puntos (`app-dot-matrix`) que dibujan un ecualizador en la marca, la pista activa, el reproductor, la cola y la pantalla de bienvenida.
- Tres temas oscuros seleccionables desde la cabecera, con cambio instantáneo sin recargar:
  - **Nothing** — por defecto; monocromo negro/blanco con rojo Glyph (`#ff3b30`).
  - **Catppuccin (Mocha)** — malva y rosa pastel sobre azul grisáceo.
  - **Gruvbox (Dark)** — amarillo y naranja cálidos sobre marrón oscuro.
- Cada tema redefine las variables `--palette-*` en `:root[data-theme="…"]`; las utilidades se generan con `@theme inline` para que también los modificadores de opacidad (`bg-accent/10`, `border-line/60`, etc.) sigan el tema en tiempo de ejecución.
- El tema se guarda en `session.json` y se replica en `localStorage` como caché síncrona para pintar el tema correcto antes de cargar la sesión (sin parpadeo).
- Iconografía con **Material Icons** (`material-icons`, fuente incluida localmente en el bundle para funcionar sin conexión).
- Ventana de escritorio limitada a un tamaño máximo de **1200 × 800** (mínimo 820 × 560), sin marco nativo (`decorations: false`): la barra de título es propia (`app-title-bar`), con zona de arrastre, botones de minimizar/cerrar (y maximizar solo si la ventana es maximizable) y tiradores invisibles en bordes y esquinas para redimensionar; conserva la sombra nativa.

### Arquitectura del frontend (Angular 22 con signals)

- `src/app/app.component.ts` / `.html` — contenedor inteligente: estado de biblioteca, reproductor, cola y sesión; delega toda la vista en componentes presentacionales.
- `src/app/services/` — `music-library.service.ts` (puente con los comandos Tauri) y `theme.service.ts` (tema activo, menú, paletas y caché en `localStorage`).
- `src/app/core/` — `format.ts` (duraciones, tamaños, detalles de pista) y `tracks.ts` (tipos y comparadores de ordenación).
- `src/app/components/` — componentes standalone con `input()` / `output()` / `model()`:
  - `app-title-bar` (barra de título propia y tiradores de redimensionado), `app-header` (marca, selector de tema, cola y carpeta), `theme-picker`, `dot-matrix`, `scan-progress`.
  - `library-overview`, `library-toolbar`, `track-table`, `empty-panel`, `welcome-screen`.
  - `player-bar` (transporte, progreso y volumen) y `queue-drawer` (cola con arrastrar/soltar).
- Estilos globales y tokens en `src/styles.css`; cada componente solo lleva su plantilla (y estilos propios cuando son específicos, como la matriz de puntos o la barra de escaneo).

## Desarrollo

```bash
pnpm install
pnpm tauri dev
```

## Pruebas

```bash
cd src-tauri
cargo test

# Prueba de reproducción real (requiere dispositivo de audio):
cargo test -- --ignored
```
