import type {
  Aggregates,
  DepthBin,
  MagnitudeBin,
  ReferenceV1,
  SeismicEvent,
} from "./catalog";
import { bigintRatioToFloat64 } from "./ratio";
import { validTimeUtc } from "./returned-records";

const MAGNITUDE_BINS: readonly MagnitudeBin[] = [
  "4.5-4.9", "5.0-5.9", "6.0-6.9", "7.0-7.9", "8.0+",
];
const DEPTH_BINS: readonly DepthBin[] = ["shallow", "intermediate", "deep"];
const EVENT_FIELDS = [
  "id", "timeUtc", "lat", "lon", "depthKm", "mag", "magType", "place", "type",
] as const;
const NUMERIC_FIELDS = ["lat", "lon", "depthKm", "mag"] as const;
const FRACTION_DENOMINATOR = 1n << 1074n;
const TWO_TO_52 = 1n << 52n;
const FRACTION_MASK = TWO_TO_52 - 1n;

export interface ReferenceDifference {
  readonly path: string;
  readonly expected: unknown;
  readonly actual: unknown;
}

export interface ReferenceVerification {
  readonly verified: boolean;
  readonly actual: ReferenceV1;
  readonly differences: readonly ReferenceDifference[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function validateEvent(value: unknown, index: number): asserts value is SeismicEvent {
  const label = "Evento " + index;
  if (!isObject(value)) throw new TypeError(label + ": se esperaba un objeto");
  const keys = Reflect.ownKeys(value);
  if (keys.length !== EVENT_FIELDS.length || !EVENT_FIELDS.every(field => Object.hasOwn(value, field))) {
    throw new TypeError(label + ": propiedades distintas del esquema v1.0");
  }

  if (typeof value.id !== "string" || value.id.length === 0 || !/^[\x00-\x7f]+$/.test(value.id)) {
    throw new TypeError(label + ": ID vacío o no ASCII");
  }
  if (typeof value.timeUtc !== "string" || !validTimeUtc(value.timeUtc)) {
    throw new TypeError(label + ": timeUtc inválido");
  }
  for (const field of NUMERIC_FIELDS) {
    const number = value[field];
    if (typeof number !== "number" || !Number.isFinite(number)) {
      throw new TypeError(label + ": " + field + " debe ser un número finito");
    }
  }
  if ((value.mag as number) < 4.5) {
    throw new RangeError(label + ": magnitud inferior a 4.5");
  }
  if (typeof value.magType !== "string" || typeof value.type !== "string") {
    throw new TypeError(label + ": magType y type deben ser cadenas");
  }
  if (value.place !== null && typeof value.place !== "string") {
    throw new TypeError(label + ": place debe ser una cadena o null");
  }

  for (const field of ["timeUtc", "magType", "type", "place"] as const) {
    const text = value[field];
    if (typeof text === "string" && hasLoneSurrogate(text)) {
      throw new TypeError(label + ": texto Unicode mal formado en " + field);
    }
  }
}

function validateEvents(input: unknown, requireNonEmpty: boolean): readonly SeismicEvent[] {
  if (!Array.isArray(input)) throw new TypeError("El catálogo debe ser un array");
  if (requireNonEmpty && input.length === 0) throw new TypeError("Catálogo vacío");
  const ids = new Set<string>();
  input.forEach((row: unknown, index: number) => {
    validateEvent(row, index);
    if (ids.has(row.id)) throw new TypeError("ID duplicado: " + row.id);
    ids.add(row.id);
  });
  return input as readonly SeismicEvent[];
}

/** Valida el esquema completo y la unicidad de IDs del catálogo. */
export function validateCatalog(input: unknown): asserts input is readonly SeismicEvent[] {
  validateEvents(input, true);
}

/** Convierte un binary64 a unidades enteras de 2^-1074, sin pérdida. */
function binary64ScaledInteger(value: number): bigint {
  if (!Number.isFinite(value)) throw new RangeError("No se puede canonicalizar un número no finito");
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value, false);
  const bits = view.getBigUint64(0, false);
  const negative = (bits >> 63n) === 1n;
  const exponent = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & FRACTION_MASK;
  const magnitude = exponent === 0
    ? fraction
    : ((TWO_TO_52 | fraction) << BigInt(exponent - 1));
  return negative ? -magnitude : magnitude;
}

/**
 * Equivale a format(value, ".Nf") de Python para el binary64 recibido:
 * redondeo decimal al más cercano, empate al par y cero negativo normalizado.
 */
export function formatBinary64Fixed(value: number, decimalPlaces: number): string {
  if (!Number.isInteger(decimalPlaces) || decimalPlaces < 0 || decimalPlaces > 20) {
    throw new RangeError("Precisión decimal fuera de rango");
  }
  const units = binary64ScaledInteger(value);
  const negative = units < 0n;
  const scale = 10n ** BigInt(decimalPlaces);
  const scaled = (negative ? -units : units) * scale;
  let quotient = scaled / FRACTION_DENOMINATOR;
  const remainder = scaled % FRACTION_DENOMINATOR;
  const twiceRemainder = remainder * 2n;
  if (
    twiceRemainder > FRACTION_DENOMINATOR ||
    (twiceRemainder === FRACTION_DENOMINATOR && quotient % 2n === 1n)
  ) {
    quotient++;
  }

  const digits = quotient.toString().padStart(decimalPlaces + 1, "0");
  const sign = negative && quotient !== 0n ? "-" : "";
  if (decimalPlaces === 0) return sign + digits;
  return sign + digits.slice(0, -decimalPlaces) + "." + digits.slice(-decimalPlaces);
}

function compareAscii(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalRecord(event: SeismicEvent): readonly (string | null)[] {
  return [
    event.id,
    event.timeUtc,
    formatBinary64Fixed(event.lat, 6),
    formatBinary64Fixed(event.lon, 6),
    formatBinary64Fixed(event.depthKm, 6),
    formatBinary64Fixed(event.mag, 6),
    event.magType,
    event.place,
    event.type,
  ];
}

function sortedJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedJsonValue);
  if (isObject(value)) {
    const entries = Object.entries(value).sort(([left], [right]) => compareAscii(left, right));
    return Object.fromEntries(entries.map(([key, child]) => [key, sortedJsonValue(child)]));
  }
  return value;
}

function compactJson(value: unknown): string {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new TypeError("Valor no serializable");
  return serialized;
}

async function sha256Hex(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Web Crypto requiere un contexto seguro (HTTPS o localhost)");
  }
  const bytes = new TextEncoder().encode(value);
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Hash de los nueve campos protegidos, ordenados por ID ASCII. */
export async function hashRecords(events: readonly SeismicEvent[]): Promise<string> {
  const validated = validateEvents(events, true);
  const ordered = [...validated].sort((left, right) => compareAscii(left.id, right.id));
  return sha256Hex(compactJson(ordered.map(canonicalRecord)));
}

function magnitudeCategory(magnitude: number): MagnitudeBin {
  if (magnitude < 4.5) throw new RangeError("Magnitud fuera del rango");
  if (magnitude < 5) return "4.5-4.9";
  if (magnitude < 6) return "5.0-5.9";
  if (magnitude < 7) return "6.0-6.9";
  if (magnitude < 8) return "7.0-7.9";
  return "8.0+";
}

function depthCategory(depth: number): DepthBin {
  if (depth < 70) return "shallow";
  if (depth < 300) return "intermediate";
  return "deep";
}

function emptyMagnitudeCounts(): Record<MagnitudeBin, number> {
  return { "4.5-4.9": 0, "5.0-5.9": 0, "6.0-6.9": 0, "7.0-7.9": 0, "8.0+": 0 };
}

function emptyDepthCounts(): Record<DepthBin, number> {
  return { shallow: 0, intermediate: 0, deep: 0 };
}

function safeCount(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(label + " debe ser un entero seguro no negativo");
  }
  return value;
}

function addCount(left: number, right: number, label: string): number {
  const sum = left + right;
  if (!Number.isSafeInteger(sum)) throw new RangeError("Desbordamiento de conteo: " + label);
  return sum;
}

/** Calcula los conteos de un lote. Admite un lote vacío para facilitar las pruebas. */
export function aggregateEvents(input: readonly SeismicEvent[]): Aggregates {
  const events = validateEvents(input, false);
  const monthly: Record<string, number> = {};
  const magnitudeCounts = emptyMagnitudeCounts();
  const depthCounts = emptyDepthCounts();

  for (const event of events) {
    const month = event.timeUtc.slice(0, 7);
    monthly[month] = addCount(monthly[month] ?? 0, 1, month);
    const magnitudeBin = magnitudeCategory(event.mag);
    const depthBin = depthCategory(event.depthKm);
    magnitudeCounts[magnitudeBin] = addCount(magnitudeCounts[magnitudeBin], 1, magnitudeBin);
    depthCounts[depthBin] = addCount(depthCounts[depthBin], 1, depthBin);
  }

  const monthlyCounts = Object.fromEntries(
    Object.entries(monthly).sort(([left], [right]) => compareAscii(left, right)),
  );
  return { totalEvents: events.length, monthlyCounts, magnitudeCounts, depthCounts };
}

/** Combina conteos parciales sin promediar estadísticas ni hashes de los lotes. */
export function combineAggregates(parts: readonly Aggregates[]): Aggregates {
  let totalEvents = 0;
  const monthly: Record<string, number> = {};
  const magnitudeCounts = emptyMagnitudeCounts();
  const depthCounts = emptyDepthCounts();

  for (const [index, part] of parts.entries()) {
    if (!isObject(part) || !isObject(part.monthlyCounts) ||
        !isObject(part.magnitudeCounts) || !isObject(part.depthCounts)) {
      throw new TypeError("Agregado parcial inválido en posición " + index);
    }
    totalEvents = addCount(totalEvents, safeCount(part.totalEvents, "totalEvents"), "totalEvents");

    const magnitudeKeys = Object.keys(part.magnitudeCounts).sort(compareAscii);
    if (magnitudeKeys.join("|") !== [...MAGNITUDE_BINS].sort(compareAscii).join("|")) {
      throw new TypeError("Claves de magnitudeCounts incompatibles");
    }
    for (const key of MAGNITUDE_BINS) {
      magnitudeCounts[key] = addCount(
        magnitudeCounts[key],
        safeCount(part.magnitudeCounts[key], "magnitudeCounts." + key),
        key,
      );
    }

    const depthKeys = Object.keys(part.depthCounts).sort(compareAscii);
    if (depthKeys.join("|") !== [...DEPTH_BINS].sort(compareAscii).join("|")) {
      throw new TypeError("Claves de depthCounts incompatibles");
    }
    for (const key of DEPTH_BINS) {
      depthCounts[key] = addCount(
        depthCounts[key],
        safeCount(part.depthCounts[key], "depthCounts." + key),
        key,
      );
    }

    for (const [month, count] of Object.entries(part.monthlyCounts)) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        throw new TypeError("Mes inválido: " + month);
      }
      monthly[month] = addCount(monthly[month] ?? 0, safeCount(count, "monthlyCounts." + month), month);
    }
  }

  const monthlyCounts = Object.fromEntries(
    Object.entries(monthly).sort(([left], [right]) => compareAscii(left, right)),
  );
  return { totalEvents, monthlyCounts, magnitudeCounts, depthCounts };
}

/** Hash del objeto de agregados con claves recursivamente ordenadas. */
export async function hashAggregates(aggregates: Aggregates): Promise<string> {
  return sha256Hex(compactJson(sortedJsonValue(aggregates)));
}

function exactMean(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError("No se puede calcular la media de un conjunto vacío");
  let sum = 0n;
  for (const value of values) sum += binary64ScaledInteger(value);
  const denominator = FRACTION_DENOMINATOR * BigInt(values.length);
  return bigintRatioToFloat64(sum, denominator);
}

function collectDifferences(
  expected: unknown,
  actual: unknown,
  path: string,
  output: ReferenceDifference[],
): void {
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const length = Math.max(expected.length, actual.length);
    for (let index = 0; index < length; index++) {
      if (index >= expected.length || index >= actual.length) {
        output.push({
          path: path + "[" + index + "]",
          expected: index < expected.length ? expected[index] : "(ausente)",
          actual: index < actual.length ? actual[index] : "(ausente)",
        });
      } else {
        collectDifferences(expected[index], actual[index], path + "[" + index + "]", output);
      }
    }
    return;
  }
  if (isObject(expected) && isObject(actual)) {
    const keys = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort(compareAscii);
    for (const key of keys) {
      if (!Object.hasOwn(expected, key) || !Object.hasOwn(actual, key)) {
        output.push({
          path: path ? path + "." + key : key,
          expected: Object.hasOwn(expected, key) ? expected[key] : "(ausente)",
          actual: Object.hasOwn(actual, key) ? actual[key] : "(ausente)",
        });
      } else {
        collectDifferences(expected[key], actual[key], path ? path + "." + key : key, output);
      }
    }
    return;
  }
  if (!Object.is(expected, actual)) {
    output.push({ path: path || "$", expected, actual });
  }
}

/** Construye la referencia científica completa sobre el catálogo validado. */
export async function buildReference(input: unknown): Promise<ReferenceV1> {
  validateCatalog(input);
  const events = input;
  const aggregates = aggregateEvents(events);
  const magnitudes = events.map(event => event.mag);
  const depths = events.map(event => event.depthKm);
  const meanMagnitude = exactMean(magnitudes);
  const meanDepth = exactMean(depths);

  return {
    schemaVersion: "1.0",
    ...aggregates,
    statistics: {
      minMagnitude: Math.min(...magnitudes),
      maxMagnitude: Math.max(...magnitudes),
      meanMagnitude: Number(formatBinary64Fixed(meanMagnitude, 4)),
      minDepthKm: Math.min(...depths),
      maxDepthKm: Math.max(...depths),
      meanDepthKm: Number(formatBinary64Fixed(meanDepth, 4)),
    },
    integrity: {
      algorithm: "SHA-256",
      canonicalizationVersion: "1.0",
      recordsHash: await hashRecords(events),
      aggregatesHash: await hashAggregates(aggregates),
    },
  };
}

/** Compara todos los campos de la referencia e informa las rutas divergentes. */
export async function verifyReference(
  events: unknown,
  expected: unknown,
): Promise<ReferenceVerification> {
  const actual = await buildReference(events);
  const differences: ReferenceDifference[] = [];
  collectDifferences(expected, actual, "", differences);
  return { verified: differences.length === 0, actual, differences };
}
