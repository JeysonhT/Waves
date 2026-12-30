import type { Track } from "../services/music-library.service";

export type SortKey =
  | "title"
  | "artist"
  | "album"
  | "format"
  | "duration"
  | "size";

export type SortDirection = "asc" | "desc";

export interface SortableColumn {
  key: SortKey;
  label: string;
  thClass: string;
}

/** Columnas ordenables de la tabla de pistas (clases completas para Tailwind). */
export const SORTABLE_COLUMNS: ReadonlyArray<SortableColumn> = [
  { key: "title", label: "Título", thClass: "w-auto text-left" },
  { key: "artist", label: "Artista", thClass: "w-[17%] text-left" },
  { key: "album", label: "Álbum", thClass: "w-[19%] text-left" },
  { key: "format", label: "Formato", thClass: "w-[88px] text-left" },
  { key: "duration", label: "Duración", thClass: "w-[88px] text-right" },
  { key: "size", label: "Tamaño", thClass: "w-[92px] text-right" },
];

/** Orden inicial al pulsar una columna: duración y tamaño empiezan de mayor a menor. */
export function defaultSortDirection(key: SortKey): SortDirection {
  return key === "duration" || key === "size" ? "desc" : "asc";
}

export function compareTracks(a: Track, b: Track, key: SortKey): number {
  switch (key) {
    case "duration":
      return a.durationMs - b.durationMs;
    case "size":
      return a.sizeBytes - b.sizeBytes;
    case "title":
      return compareText(a.title, b.title);
    case "artist":
      return compareText(a.artist, b.artist);
    case "album":
      return compareText(a.album, b.album);
    case "format":
      return compareText(a.format, b.format);
  }
}

function compareText(a: string | null, b: string | null): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });
}
