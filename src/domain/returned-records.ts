import type { SeismicEvent } from "./catalog";

const fields = ["id", "timeUtc", "lat", "lon", "depthKm", "mag", "magType", "place", "type"] as const;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function validTimeUtc(value: unknown): boolean {
  if (typeof value !== "string" || !timestamp.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString() === value;
}

// originals contiene el lote validado e inmutable, indexado por ID.
export function assertReturnedRecords(originals: ReadonlyMap<string, SeismicEvent>, rows: readonly unknown[]): void {
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object" || Reflect.ownKeys(row).length !== fields.length
      || !fields.every(field => Object.hasOwn(row, field))) throw new Error("Propiedades inválidas");
    const record = row as Record<keyof SeismicEvent, unknown>;
    if (!validTimeUtc(record.timeUtc)) throw new Error("timeUtc inválido");
    if (typeof record.id !== "string" || seen.has(record.id)) throw new Error("ID inválido o duplicado");
    const original = originals.get(record.id);
    if (!original) throw new Error("ID ajeno a la asignación");
    for (const field of fields) {
      if (!Object.is(record[field], original[field])) throw new Error("Registro alterado · " + field);
    }
    seen.add(record.id);
  }
  if (seen.size !== originals.size) throw new Error("Faltan registros del lote");
}
