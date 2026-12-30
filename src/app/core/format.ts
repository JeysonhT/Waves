import type { Track } from "../services/music-library.service";

const LOSSLESS_FORMATS = new Set([
  "FLAC",
  "WAV",
  "WAVE",
  "AIFF",
  "AIF",
  "APE",
  "WV",
  "DSF",
  "DFF",
]);

/** Indica si el formato de la pista es sin pérdida. */
export function isLossless(format: string): boolean {
  return LOSSLESS_FORMATS.has(format);
}

/** Convierte milisegundos a `m:ss` o `h:mm:ss`. */
export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const ss = String(seconds).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${minutes}:${ss}`;
}

/** Duración de una pista; muestra una raya cuando se desconoce. */
export function formatDuration(ms: number): string {
  return ms > 0 ? formatClock(ms) : "—";
}

/** Duración legible para resúmenes (por ejemplo «1 h 12 min»). */
export function formatTotalDuration(ms: number): string {
  if (ms <= 0) return "0 min";
  const totalMinutes = Math.round(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${totalMinutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

/** Tamaño en bytes con unidad binaria y decimales según la magnitud. */
export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** exponent;
  const decimals = exponent === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[exponent]}`;
}

/** Resumen técnico de una pista para el `title` del chip de formato. */
export function formatDetails(track: Track): string {
  const details: string[] = [track.format];
  if (track.bitrateKbps) details.push(`${track.bitrateKbps} kbps`);
  if (track.sampleRateHz) {
    const khz = track.sampleRateHz / 1000;
    const formatted = Number.isInteger(khz)
      ? String(khz)
      : khz.toFixed(1).replace(".", ",");
    details.push(`${formatted} kHz`);
  }
  if (track.channels === 1) details.push("mono");
  else if (track.channels === 2) details.push("estéreo");
  else if (track.channels) details.push(`${track.channels} canales`);
  if (track.fileName) details.push(track.fileName);
  return details.join(" · ");
}
