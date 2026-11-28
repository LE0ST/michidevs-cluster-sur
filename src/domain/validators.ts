import type { Aggregates, DepthBin, MagnitudeBin, ReferenceV1, SeismicEvent } from "./catalog";
import type { CatalogManifest } from "../types/app";
import { validTimeUtc } from "./returned-records";

const EVENT_FIELDS = [
  "id",
  "timeUtc",
  "lat",
  "lon",
  "depthKm",
  "mag",
  "magType",
  "place",
  "type",
] as const;

const MAG_BINS: readonly MagnitudeBin[] = ["4.5-4.9", "5.0-5.9", "6.0-6.9", "7.0-7.9", "8.0+"];
const DEPTH_BINS: readonly DepthBin[] = ["shallow", "intermediate", "deep"];
const ASCII_NON_EMPTY = /^[\x20-\x7E]+$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const MONTH_KEY = /^\d{4}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSafeNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function assertWellFormedString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.isWellFormed()) {
    throw new Error(`Cadena inválida o con sustituto Unicode aislado en "${field}"`);
  }
  return value;
}

export function validateSeismicEvent(value: unknown, index?: number): SeismicEvent {
  const ctx = index === undefined ? "" : ` (índice ${index})`;
  if (!isRecord(value)) {
    throw new Error(`Evento inválido${ctx}: se esperaba un objeto`);
  }
  const ownKeys = Reflect.ownKeys(value);
  if (ownKeys.length !== EVENT_FIELDS.length || !EVENT_FIELDS.every((f) => Object.hasOwn(value, f))) {
    throw new Error(`Esquema inválido${ctx}: se requieren exactamente las 9 propiedades protegidas`);
  }

  const id = assertWellFormedString(value.id, "id");
  if (!ASCII_NON_EMPTY.test(id)) {
    throw new Error(`ID inválido${ctx}: debe ser ASCII no vacío`);
  }

  if (!validTimeUtc(value.timeUtc)) {
    throw new Error(`timeUtc inválido${ctx}: ${String(value.timeUtc)}`);
  }
  const timeUtc = value.timeUtc as string;

  const lat = value.lat;
  const lon = value.lon;
  const depthKm = value.depthKm;
  const mag = value.mag;

  if (typeof lat !== "number" || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new Error(`Latitud inválida${ctx}: ${String(lat)}`);
  }
  if (typeof lon !== "number" || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new Error(`Longitud inválida${ctx}: ${String(lon)}`);
  }
  if (typeof depthKm !== "number" || !Number.isFinite(depthKm)) {
    throw new Error(`depthKm inválido${ctx}: ${String(depthKm)}`);
  }
  if (typeof mag !== "number" || !Number.isFinite(mag) || mag < 4.5) {
    throw new Error(`Magnitud inválida${ctx}: ${String(mag)} (debe ser >= 4.5)`);
  }

  const magType = assertWellFormedString(value.magType, "magType");
  const type = assertWellFormedString(value.type, "type");
  const place = value.place === null ? null : assertWellFormedString(value.place, "place");

  return { id, timeUtc, lat, lon, depthKm, mag, magType, place, type };
}

export function validateCatalog(value: unknown): SeismicEvent[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Catálogo inválido: se esperaba un arreglo no vacío de eventos");
  }
  const seenIds = new Set<string>();
  const events: SeismicEvent[] = [];
  for (let i = 0; i < value.length; i++) {
    const ev = validateSeismicEvent(value[i], i);
    if (seenIds.has(ev.id)) {
      throw new Error(`ID duplicado en catálogo: ${ev.id}`);
    }
    seenIds.add(ev.id);
    events.push(ev);
  }
  return events;
}

export function validateAggregates(value: unknown): Aggregates {
  if (!isRecord(value)) {
    throw new Error("Aggregates inválido: se esperaba un objeto");
  }
  if (!isSafeNonNegativeInt(value.totalEvents)) {
    throw new Error("totalEvents inválido");
  }
  const totalEvents = value.totalEvents;

  if (!isRecord(value.monthlyCounts)) {
    throw new Error("monthlyCounts inválido");
  }
  let monthlySum = 0;
  const monthlyCounts: Record<string, number> = {};
  for (const [month, count] of Object.entries(value.monthlyCounts)) {
    if (!MONTH_KEY.test(month) || !isSafeNonNegativeInt(count)) {
      throw new Error(`Entrada monthlyCounts inválida: ${month}`);
    }
    monthlyCounts[month] = count;
    monthlySum += count;
  }

  if (!isRecord(value.magnitudeCounts)) {
    throw new Error("magnitudeCounts inválido");
  }
  let magSum = 0;
  const magnitudeCounts = {} as Record<MagnitudeBin, number>;
  if (Object.keys(value.magnitudeCounts).length !== MAG_BINS.length) {
    throw new Error("magnitudeCounts debe contener exactamente las 5 bandas definidas");
  }
  for (const bin of MAG_BINS) {
    const count = value.magnitudeCounts[bin];
    if (!isSafeNonNegativeInt(count)) {
      throw new Error(`Conteo inválido en magnitudeCounts["${bin}"]`);
    }
    magnitudeCounts[bin] = count;
    magSum += count;
  }

  if (!isRecord(value.depthCounts)) {
    throw new Error("depthCounts inválido");
  }
  let depthSum = 0;
  const depthCounts = {} as Record<DepthBin, number>;
  if (Object.keys(value.depthCounts).length !== DEPTH_BINS.length) {
    throw new Error("depthCounts debe contener exactamente las 3 bandas definidas");
  }
  for (const bin of DEPTH_BINS) {
    const count = value.depthCounts[bin];
    if (!isSafeNonNegativeInt(count)) {
      throw new Error(`Conteo inválido en depthCounts["${bin}"]`);
    }
    depthCounts[bin] = count;
    depthSum += count;
  }

  if (monthlySum !== totalEvents || magSum !== totalEvents || depthSum !== totalEvents) {
    throw new Error(
      `Inconsistencia interna en Aggregates: total=${totalEvents}, meses=${monthlySum}, mag=${magSum}, prof=${depthSum}`,
    );
  }

  return { totalEvents, monthlyCounts, magnitudeCounts, depthCounts };
}

export function validateReferenceV1(value: unknown): ReferenceV1 {
  if (!isRecord(value)) {
    throw new Error("reference.json inválido: se esperaba un objeto");
  }
  if (value.schemaVersion !== "1.0") {
    throw new Error(`schemaVersion no soportada en reference.json: ${String(value.schemaVersion)}`);
  }
  const aggregates = validateAggregates(value);

  if (!isRecord(value.statistics)) {
    throw new Error("statistics faltante en reference.json");
  }
  const statKeys = [
    "minMagnitude",
    "maxMagnitude",
    "meanMagnitude",
    "minDepthKm",
    "maxDepthKm",
    "meanDepthKm",
  ] as const;
  for (const key of statKeys) {
    const n = value.statistics[key];
    if (typeof n !== "number" || !Number.isFinite(n)) {
      throw new Error(`Estadística inválida en reference.json: ${key}`);
    }
  }

  if (!isRecord(value.integrity)) {
    throw new Error("integrity faltante en reference.json");
  }
  if (value.integrity.algorithm !== "SHA-256" || value.integrity.canonicalizationVersion !== "1.0") {
    throw new Error("Versión o algoritmo de integridad no soportado en reference.json");
  }
  if (
    typeof value.integrity.recordsHash !== "string" ||
    !SHA256_HEX.test(value.integrity.recordsHash) ||
    typeof value.integrity.aggregatesHash !== "string" ||
    !SHA256_HEX.test(value.integrity.aggregatesHash)
  ) {
    throw new Error("Hashes SHA-256 con formato inválido en reference.json");
  }

  return {
    schemaVersion: "1.0",
    ...aggregates,
    statistics: {
      minMagnitude: value.statistics.minMagnitude as number,
      maxMagnitude: value.statistics.maxMagnitude as number,
      meanMagnitude: value.statistics.meanMagnitude as number,
      minDepthKm: value.statistics.minDepthKm as number,
      maxDepthKm: value.statistics.maxDepthKm as number,
      meanDepthKm: value.statistics.meanDepthKm as number,
    },
    integrity: {
      algorithm: "SHA-256",
      canonicalizationVersion: "1.0",
      recordsHash: value.integrity.recordsHash,
      aggregatesHash: value.integrity.aggregatesHash,
    },
  };
}

export function validateManifest(value: unknown): CatalogManifest {
  if (!isRecord(value) || value.schemaVersion !== "1.0") {
    throw new Error("manifest.json inválido o schemaVersion distinto de 1.0");
  }
  if (value.hashAlgorithm !== "SHA-256") {
    throw new Error(`Algoritmo de manifiesto no soportado: ${String(value.hashAlgorithm)}`);
  }
  if (!isRecord(value.files) || !isRecord(value.source) || !isRecord(value.coverage) || !isRecord(value.quality)) {
    throw new Error("manifest.json incompleto: faltan secciones obligatorias");
  }
  for (const [fileName, meta] of Object.entries(value.files)) {
    if (
      !isRecord(meta) ||
      !isSafeNonNegativeInt(meta.sizeBytes) ||
      typeof meta.sha256 !== "string" ||
      !SHA256_HEX.test(meta.sha256)
    ) {
      throw new Error(`Digest inválido en manifest.files["${fileName}"]`);
    }
  }
  return value as unknown as CatalogManifest;
}