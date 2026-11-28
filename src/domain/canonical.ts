import type { Aggregates, DepthBin, MagnitudeBin, ReferenceV1, SeismicEvent } from "./catalog";
import type { VerificationMismatch, VerificationReport } from "../types/app";
import { bigintRatioToFloat64 } from "./ratio";

export const MAGNITUDE_BINS: readonly MagnitudeBin[] = [
  "4.5-4.9",
  "5.0-5.9",
  "6.0-6.9",
  "7.0-7.9",
  "8.0+",
];

export const DEPTH_BINS: readonly DepthBin[] = ["shallow", "intermediate", "deep"];

const f64Buffer = new ArrayBuffer(8);
const f64View = new DataView(f64Buffer);

export function compareAsciiOrdinal(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function classifyMagnitude(mag: number): MagnitudeBin {
  if (!Number.isFinite(mag) || mag < 4.5) {
    throw new RangeError(`Magnitud fuera del rango autorizado (>= 4.5): ${String(mag)}`);
  }
  if (mag < 5) return "4.5-4.9";
  if (mag < 6) return "5.0-5.9";
  if (mag < 7) return "6.0-6.9";
  if (mag < 8) return "7.0-7.9";
  return "8.0+";
}

export function classifyDepth(depthKm: number): DepthBin {
  if (!Number.isFinite(depthKm)) {
    throw new RangeError(`Profundidad no finita: ${String(depthKm)}`);
  }
  if (depthKm < 70) return "shallow";
  if (depthKm < 300) return "intermediate";
  return "deep";
}

/** Descompone un binary64 finito en su fracción exacta num/den (den es potencia de 2). */
export function float64ToExactFraction(x: number): { num: bigint; den: bigint } {
  if (!Number.isFinite(x)) {
    throw new RangeError(`Número no finito: ${String(x)}`);
  }
  if (x === 0) return { num: 0n, den: 1n };

  f64View.setFloat64(0, x, false);
  const bits = f64View.getBigUint64(0, false);
  const sign = (bits >> 63n) === 1n ? -1n : 1n;
  const rawExp = Number((bits >> 52n) & 0x7ffn);
  const frac = bits & ((1n << 52n) - 1n);

  const mantissa = rawExp === 0 ? frac : (1n << 52n) + frac;
  const exp2 = rawExp === 0 ? -1074 : rawExp - 1075;
  const signedMantissa = sign * mantissa;

  if (exp2 >= 0) {
    return { num: signedMantissa << BigInt(exp2), den: 1n };
  }
  return { num: signedMantissa, den: 1n << BigInt(-exp2) };
}

/** Reproduce format(float(x), f".{decimals}f") de Python con redondeo mitad al par y -0 -> 0. */
export function formatFloat64Fixed(x: number, decimals: number): string {
  const { num, den } = float64ToExactFraction(x);
  const scale = 10n ** BigInt(decimals);
  const isNeg = num < 0n;
  const absNum = isNeg ? -num : num;
  const scaled = absNum * scale;

  let quotient = scaled / den;
  const remainder = scaled % den;
  const twiceRemainder = remainder * 2n;

  if (twiceRemainder > den || (twiceRemainder === den && (quotient & 1n) === 1n)) {
    quotient += 1n;
  }

  const digits = quotient.toString().padStart(decimals + 1, "0");
  const intPart = decimals === 0 ? digits : digits.slice(0, -decimals);
  const fracPart = decimals === 0 ? "" : `.${digits.slice(-decimals)}`;
  const prefix = isNeg && quotient > 0n ? "-" : "";
  return `${prefix}${intPart}${fracPart}`;
}

export function formatFloat64Fixed6(x: number): string {
  return formatFloat64Fixed(x, 6);
}

/** Suma exacta de valores binary64 manteniendo una única potencia de 2 en el denominador. */
export function exactSumFloat64(values: readonly number[]): { num: bigint; den: bigint } {
  let sumNum = 0n;
  let shift = 0;

  for (const x of values) {
    if (!Number.isFinite(x)) {
      throw new RangeError(`Valor no finito en suma exacta: ${String(x)}`);
    }
    if (x === 0) continue;

    f64View.setFloat64(0, x, false);
    const bits = f64View.getBigUint64(0, false);
    const sign = (bits >> 63n) === 1n ? -1n : 1n;
    const rawExp = Number((bits >> 52n) & 0x7ffn);
    const frac = bits & ((1n << 52n) - 1n);
    const mantissa = rawExp === 0 ? frac : (1n << 52n) + frac;
    const exp2 = rawExp === 0 ? -1074 : rawExp - 1075;
    const signed = sign * mantissa;

    if (exp2 >= 0) {
      sumNum += signed << BigInt(exp2 + shift);
    } else {
      const neededShift = -exp2;
      if (neededShift > shift) {
        sumNum = (sumNum << BigInt(neededShift - shift)) + signed;
        shift = neededShift;
      } else {
        sumNum += signed << BigInt(shift - neededShift);
      }
    }
  }

  return { num: sumNum, den: 1n << BigInt(shift) };
}

/** Reproduce round(statistics.mean(values), 4) de Python 3.13. */
export function exactMeanRounded4(values: readonly number[]): number {
  if (values.length === 0) {
    throw new RangeError("No se puede calcular la media de una lista vacía");
  }
  const { num, den } = exactSumFloat64(values);
  const exactMeanFloat = bigintRatioToFloat64(num, den * BigInt(values.length));
  return Number(formatFloat64Fixed(exactMeanFloat, 4));
}

export function computeAggregates(events: readonly SeismicEvent[]): Aggregates {
  const monthlyRaw: Record<string, number> = {};
  const magnitudeCounts: Record<MagnitudeBin, number> = {
    "4.5-4.9": 0,
    "5.0-5.9": 0,
    "6.0-6.9": 0,
    "7.0-7.9": 0,
    "8.0+": 0,
  };
  const depthCounts: Record<DepthBin, number> = {
    shallow: 0,
    intermediate: 0,
    deep: 0,
  };

  for (const event of events) {
    const month = event.timeUtc.slice(0, 7);
    monthlyRaw[month] = (monthlyRaw[month] ?? 0) + 1;
    magnitudeCounts[classifyMagnitude(event.mag)] += 1;
    depthCounts[classifyDepth(event.depthKm)] += 1;
  }

  const monthlyCounts: Record<string, number> = {};
  for (const month of Object.keys(monthlyRaw).sort(compareAsciiOrdinal)) {
    monthlyCounts[month] = monthlyRaw[month];
  }

  return {
    totalEvents: events.length,
    monthlyCounts,
    magnitudeCounts,
    depthCounts,
  };
}

export function mergeAggregates(partials: readonly Aggregates[]): Aggregates {
  let totalEvents = 0;
  const monthlyRaw: Record<string, number> = {};
  const magnitudeCounts: Record<MagnitudeBin, number> = {
    "4.5-4.9": 0,
    "5.0-5.9": 0,
    "6.0-6.9": 0,
    "7.0-7.9": 0,
    "8.0+": 0,
  };
  const depthCounts: Record<DepthBin, number> = {
    shallow: 0,
    intermediate: 0,
    deep: 0,
  };

  for (const partial of partials) {
    totalEvents += partial.totalEvents;
    for (const [month, count] of Object.entries(partial.monthlyCounts)) {
      if (count !== undefined) {
        monthlyRaw[month] = (monthlyRaw[month] ?? 0) + count;
      }
    }
    for (const bin of MAGNITUDE_BINS) {
      magnitudeCounts[bin] += partial.magnitudeCounts[bin];
    }
    for (const bin of DEPTH_BINS) {
      depthCounts[bin] += partial.depthCounts[bin];
    }
  }

  const monthlyCounts: Record<string, number> = {};
  for (const month of Object.keys(monthlyRaw).sort(compareAsciiOrdinal)) {
    monthlyCounts[month] = monthlyRaw[month];
  }

  return { totalEvents, monthlyCounts, magnitudeCounts, depthCounts };
}

export function computeStatistics(events: readonly SeismicEvent[]): ReferenceV1["statistics"] {
  if (events.length === 0) {
    throw new RangeError("No se pueden calcular estadísticas sobre un catálogo vacío");
  }
  let minMagnitude = Infinity;
  let maxMagnitude = -Infinity;
  let minDepthKm = Infinity;
  let maxDepthKm = -Infinity;
  const mags: number[] = [];
  const depths: number[] = [];

  for (const ev of events) {
    if (ev.mag < minMagnitude) minMagnitude = ev.mag;
    if (ev.mag > maxMagnitude) maxMagnitude = ev.mag;
    if (ev.depthKm < minDepthKm) minDepthKm = ev.depthKm;
    if (ev.depthKm > maxDepthKm) maxDepthKm = ev.depthKm;
    mags.push(ev.mag);
    depths.push(ev.depthKm);
  }

  return {
    minMagnitude,
    maxMagnitude,
    meanMagnitude: exactMeanRounded4(mags),
    minDepthKm,
    maxDepthKm,
    meanDepthKm: exactMeanRounded4(depths),
  };
}

export function canonicalizeRecord(event: SeismicEvent): readonly (string | null)[] {
  return [
    event.id,
    event.timeUtc,
    formatFloat64Fixed6(event.lat),
    formatFloat64Fixed6(event.lon),
    formatFloat64Fixed6(event.depthKm),
    formatFloat64Fixed6(event.mag),
    event.magType,
    event.place,
    event.type,
  ];
}

export function serializeCanonicalRecords(events: readonly SeismicEvent[]): string {
  const seen = new Set<string>();
  for (const ev of events) {
    if (seen.has(ev.id)) {
      throw new Error(`No se puede canonicalizar: ID duplicado "${ev.id}"`);
    }
    seen.add(ev.id);
  }
  const ordered = [...events].sort((a, b) => compareAsciiOrdinal(a.id, b.id));
  return JSON.stringify(ordered.map(canonicalizeRecord));
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort(compareAsciiOrdinal)) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) {
        sorted[key] = sortKeysDeep(entry);
      }
    }
    return sorted;
  }
  return value;
}

export function serializeCanonicalAggregates(aggregates: Aggregates): string {
  const canonicalObject = {
    totalEvents: aggregates.totalEvents,
    monthlyCounts: aggregates.monthlyCounts,
    magnitudeCounts: aggregates.magnitudeCounts,
    depthCounts: aggregates.depthCounts,
  };
  return JSON.stringify(sortKeysDeep(canonicalObject));
}

export async function sha256Hex(payload: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Web Crypto SHA-256 requiere contexto seguro (HTTPS o localhost)");
  }
  const encoded = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function computeRecordsHash(events: readonly SeismicEvent[]): Promise<string> {
  return sha256Hex(serializeCanonicalRecords(events));
}

export async function computeAggregatesHash(aggregates: Aggregates): Promise<string> {
  return sha256Hex(serializeCanonicalAggregates(aggregates));
}

/** Calcula una referencia completa v1.0 en navegador/Node con paridad Python. */
export async function buildClientReference(events: readonly SeismicEvent[]): Promise<ReferenceV1> {
  if (events.length === 0) {
    throw new RangeError("Catálogo vacío");
  }
  const aggregates = computeAggregates(events);
  const statistics = computeStatistics(events);
  const [recordsHash, aggregatesHash] = await Promise.all([
    computeRecordsHash(events),
    computeAggregatesHash(aggregates),
  ]);

  return {
    schemaVersion: "1.0",
    ...aggregates,
    statistics,
    integrity: {
      algorithm: "SHA-256",
      canonicalizationVersion: "1.0",
      recordsHash,
      aggregatesHash,
    },
  };
}

export async function verifyRunOutput(params: {
  readonly plannedIds: readonly string[];
  readonly returnedRecords: readonly SeismicEvent[];
  readonly mergedAggregates: Aggregates;
  readonly expectedReference: ReferenceV1;
  readonly referenceSource: "python-snapshot" | "sequential-subset";
}): Promise<VerificationReport> {
  const { plannedIds, returnedRecords, mergedAggregates, expectedReference, referenceSource } = params;
  const plannedSet = new Set(plannedIds);
  const seenCounts = new Map<string, number>();

  for (const record of returnedRecords) {
    seenCounts.set(record.id, (seenCounts.get(record.id) ?? 0) + 1);
  }

  const missingIds = plannedIds.filter((id) => !seenCounts.has(id));
  const unexpectedIds = Array.from(seenCounts.keys()).filter((id) => !plannedSet.has(id));
  const duplicateIds = Array.from(seenCounts.entries())
    .filter(([, count]) => count > 1)
    .map(([id]) => id);

  const mismatches: VerificationMismatch[] = [];
  const notes: string[] = [];

  if (mergedAggregates.totalEvents !== expectedReference.totalEvents) {
    mismatches.push({
      field: "totalEvents",
      expected: String(expectedReference.totalEvents),
      actual: String(mergedAggregates.totalEvents),
    });
  }

  for (const bin of MAGNITUDE_BINS) {
    const exp = expectedReference.magnitudeCounts[bin];
    const act = mergedAggregates.magnitudeCounts[bin];
    if (act !== exp) {
      mismatches.push({ field: `magnitudeCounts.${bin}`, expected: String(exp), actual: String(act) });
    }
  }

  for (const bin of DEPTH_BINS) {
    const exp = expectedReference.depthCounts[bin];
    const act = mergedAggregates.depthCounts[bin];
    if (act !== exp) {
      mismatches.push({ field: `depthCounts.${bin}`, expected: String(exp), actual: String(act) });
    }
  }

  const allMonths = new Set([
    ...Object.keys(expectedReference.monthlyCounts),
    ...Object.keys(mergedAggregates.monthlyCounts),
  ]);
  for (const month of Array.from(allMonths).sort(compareAsciiOrdinal)) {
    const exp = expectedReference.monthlyCounts[month] ?? 0;
    const act = mergedAggregates.monthlyCounts[month] ?? 0;
    if (act !== exp) {
      mismatches.push({ field: `monthlyCounts.${month}`, expected: String(exp), actual: String(act) });
    }
  }

  const computedStatistics = returnedRecords.length > 0 ? computeStatistics(returnedRecords) : null;
  if (computedStatistics) {
    const statFields = [
      "minMagnitude",
      "maxMagnitude",
      "meanMagnitude",
      "minDepthKm",
      "maxDepthKm",
      "meanDepthKm",
    ] as const;
    for (const key of statFields) {
      if (!Object.is(computedStatistics[key], expectedReference.statistics[key])) {
        mismatches.push({
          field: `statistics.${key}`,
          expected: String(expectedReference.statistics[key]),
          actual: String(computedStatistics[key]),
        });
      }
    }
  } else {
    mismatches.push({ field: "statistics", expected: "calculables", actual: "catálogo vacío" });
  }

  let computedRecordsHash: string | null = null;
  let computedAggregatesHash: string | null = null;
  let cryptoUnavailable = false;

  try {
    computedAggregatesHash = await computeAggregatesHash(mergedAggregates);
    if (computedAggregatesHash !== expectedReference.integrity.aggregatesHash) {
      mismatches.push({
        field: "integrity.aggregatesHash",
        expected: expectedReference.integrity.aggregatesHash,
        actual: computedAggregatesHash,
      });
    }

    if (duplicateIds.length === 0) {
      computedRecordsHash = await computeRecordsHash(returnedRecords);
      if (computedRecordsHash !== expectedReference.integrity.recordsHash) {
        mismatches.push({
          field: "integrity.recordsHash",
          expected: expectedReference.integrity.recordsHash,
          actual: computedRecordsHash,
        });
      }
    } else {
      mismatches.push({
        field: "integrity.recordsHash",
        expected: expectedReference.integrity.recordsHash,
        actual: "omitido por IDs duplicados",
      });
    }
  } catch (error) {
    cryptoUnavailable = true;
    notes.push(`SHA-256 no disponible en este entorno: ${String(error)}`);
  }

  const coverageClean = missingIds.length === 0 && unexpectedIds.length === 0 && duplicateIds.length === 0;
  let status: VerificationReport["status"];
  if (!coverageClean || mismatches.length > 0) {
    status = "unverified";
  } else if (cryptoUnavailable) {
    status = "partial";
  } else {
    status = "verified";
  }

  return {
    status,
    referenceSource,
    expectedTotal: plannedIds.length,
    returnedTotal: returnedRecords.length,
    uniqueReturnedIds: seenCounts.size,
    missingIds,
    unexpectedIds,
    duplicateIds,
    computedRecordsHash,
    expectedRecordsHash: expectedReference.integrity.recordsHash,
    computedAggregatesHash,
    expectedAggregatesHash: expectedReference.integrity.aggregatesHash,
    computedStatistics,
    expectedStatistics: expectedReference.statistics,
    mismatches,
    notes,
  };
}