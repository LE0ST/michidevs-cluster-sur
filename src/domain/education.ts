import type { DepthBin, SeismicEvent } from "./catalog";
import { classifyDepth, compareAsciiOrdinal, exactMeanRounded4 } from "./canonical";

export interface EnergyComparison {
  readonly eventA: SeismicEvent;
  readonly eventB: SeismicEvent;
  readonly higher: "A" | "B" | "equal";
  readonly deltaM: number;
  readonly energyRatio: number;
  readonly differentMagTypes: boolean;
}

export interface DepthBandStats {
  readonly bin: DepthBin;
  readonly label: string;
  readonly rangeLabel: string;
  readonly count: number;
  readonly percentage: number;
  readonly minDepthKm: number | null;
  readonly maxDepthKm: number | null;
  readonly meanDepthKm: number | null;
  readonly strongestEvent: SeismicEvent | null;
}

export interface ComparisonPreset {
  readonly id: string;
  readonly label: string;
  readonly eventAId: string;
  readonly eventBId: string;
}

export interface RealWorldAnalogy {
  readonly headline: string;
  readonly spaghettiText: string;
}

export interface CatalogCuriosity {
  readonly id: string;
  readonly tag: string;
  readonly headline: string;
  readonly value: string;
  readonly detail: string;
  readonly linkedEventId?: string;
}

export function computeEnergyComparison(eventA: SeismicEvent, eventB: SeismicEvent): EnergyComparison {
  const diff = eventA.mag - eventB.mag;
  const deltaM = Math.abs(diff);
  const energyRatio = Math.pow(10, 1.5 * deltaM);
  const higher: "A" | "B" | "equal" = diff > 0 ? "A" : diff < 0 ? "B" : "equal";

  return {
    eventA,
    eventB,
    higher,
    deltaM,
    energyRatio,
    differentMagTypes: eventA.magType.toLowerCase() !== eventB.magType.toLowerCase(),
  };
}

export function formatEnergyRatio(ratio: number): string {
  if (!Number.isFinite(ratio)) return "—";
  if (ratio < 10) return `${ratio.toFixed(2)}×`;
  if (ratio < 100) return `${ratio.toFixed(1)}×`;
  return `${Math.round(ratio).toLocaleString("es-ES")}×`;
}

/** Traduce la razón energética a la analogía didáctica de USGS (quebrar espaguetis). */
export function describeEnergyAnalogy(comparison: EnergyComparison): RealWorldAnalogy {
  const { energyRatio, higher } = comparison;
  if (higher === "equal" || energyRatio < 1.05) {
    return {
      headline: "Misma escala energética (1 a 1)",
      spaghettiText:
        "En la analogía clásica de USGS: si el Evento B equivale a quebrar 1 espagueti seco, el Evento A también equivale a 1 espagueti.",
    };
  }

  const count = energyRatio < 10 ? energyRatio.toFixed(1) : Math.round(energyRatio).toLocaleString("es-ES");
  const lowerLabel = higher === "A" ? "Evento B" : "Evento A";
  const higherLabel = higher === "A" ? "Evento A" : "Evento B";

  let bundleNote = "";
  if (energyRatio >= 25_000) {
    bundleNote = ` (más de ${Math.round(energyRatio / 400).toLocaleString("es-ES")} paquetes completos de pasta a la vez).`;
  } else if (energyRatio >= 400) {
    bundleNote = ` (aproximadamente ${(energyRatio / 400).toFixed(1)} paquetes completos de pasta a la vez).`;
  } else if (energyRatio >= 20) {
    bundleNote = " (un puñado entero quebrado al mismo tiempo).";
  } else {
    bundleNote = ".";
  }

  return {
    headline: `Analogía cotidiana: 1 espagueti vs. ${count} espaguetis`,
    spaghettiText: `Si el ${lowerLabel} equivaliera a quebrar 1 solo espagueti, el ${higherLabel} equivaldría a quebrar ${count} espaguetis al mismo tiempo${bundleNote}`,
  };
}

/** Calcula 3 datos curiosos reales directamente desde el catálogo auditado. */
export function buildCatalogCuriosities(events: readonly SeismicEvent[]): readonly CatalogCuriosity[] {
  if (events.length === 0) return [];

  let strongest = events[0];
  let deepest = events[0];
  let minTime = events[0].timeUtc;
  let maxTime = events[0].timeUtc;

  for (const ev of events) {
    if (ev.mag > strongest.mag) strongest = ev;
    if (ev.depthKm > deepest.depthKm) deepest = ev;
    if (ev.timeUtc < minTime) minTime = ev.timeUtc;
    if (ev.timeUtc > maxTime) maxTime = ev.timeUtc;
  }

  const everestRatio = deepest.depthKm / 8.849;
  const marianaRatio = deepest.depthKm / 10.984;
  const m45Equivalent = Math.round(Math.pow(10, 1.5 * (strongest.mag - 4.5)));

  const spanMs = Math.max(1, new Date(maxTime).getTime() - new Date(minTime).getTime());
  const weeks = Math.max(1, spanMs / (1000 * 60 * 60 * 24 * 7));
  const perWeek = events.length / weeks;

  return [
    {
      id: "deepest-everest",
      tag: "Escala vertical real",
      headline: `El sismo más profundo ocurrió a ${deepest.depthKm.toFixed(1)} km bajo tierra`,
      value: `≈ ${Math.round(everestRatio)}× la altura del Everest (8.85 km)`,
      detail: `Referencia espacial (no equivalencia física): ~${Math.round(marianaRatio)} veces la profundidad de la Fosa de las Marianas (10.98 km) y muy por debajo de la altitud de crucero de un avión comercial (~10–12 km). Evento: ${deepest.place ?? deepest.id} (${deepest.timeUtc.slice(0, 10)}).`,
      linkedEventId: deepest.id,
    },
    {
      id: "strongest-vs-m45",
      tag: "Salto logarítmico del catálogo",
      headline: `El evento máximo (M ${strongest.mag.toFixed(1)}) frente a un sismo M 4.5`,
      value: `≈ ${m45Equivalent.toLocaleString("es-ES")} sismos M 4.5 juntos`,
      detail: `Aproximación energética 10^(1.5 × ΔM) para el evento ${strongest.place ?? strongest.id} (${strongest.timeUtc.slice(0, 10)}). Describe energía radiada estimada, no intensidad ni daños en superficie.`,
      linkedEventId: strongest.id,
    },
    {
      id: "weekly-pace",
      tag: "Frecuencia observada",
      headline: "Ritmo promedio en la ventana latinoamericana",
      value: `${perWeek.toFixed(1)} eventos M ≥ 4.5 / semana`,
      detail: `Calculado sobre los ${events.length.toLocaleString("es-ES")} registros auditados entre ${minTime.slice(0, 10)} y ${maxTime.slice(0, 10)} UTC (catálogo histórico completo).`,
    },
  ];
}

export function computeDepthBandBreakdown(events: readonly SeismicEvent[]): readonly DepthBandStats[] {
  const total = events.length;
  const buckets: Record<DepthBin, SeismicEvent[]> = {
    shallow: [],
    intermediate: [],
    deep: [],
  };

  for (const ev of events) {
    buckets[classifyDepth(ev.depthKm)].push(ev);
  }

  const meta: readonly { bin: DepthBin; label: string; rangeLabel: string }[] = [
    { bin: "shallow", label: "Superficiales", rangeLabel: "< 70 km" },
    { bin: "intermediate", label: "Intermedios", rangeLabel: "70 – 300 km" },
    { bin: "deep", label: "Profundos", rangeLabel: "≥ 300 km" },
  ];

  return meta.map(({ bin, label, rangeLabel }) => {
    const list = buckets[bin];
    if (list.length === 0) {
      return {
        bin,
        label,
        rangeLabel,
        count: 0,
        percentage: 0,
        minDepthKm: null,
        maxDepthKm: null,
        meanDepthKm: null,
        strongestEvent: null,
      };
    }

    let minDepth = Infinity;
    let maxDepth = -Infinity;
    let strongest = list[0];
    const depths: number[] = [];

    for (const ev of list) {
      if (ev.depthKm < minDepth) minDepth = ev.depthKm;
      if (ev.depthKm > maxDepth) maxDepth = ev.depthKm;
      if (ev.mag > strongest.mag || (ev.mag === strongest.mag && compareAsciiOrdinal(ev.timeUtc, strongest.timeUtc) > 0)) {
        strongest = ev;
      }
      depths.push(ev.depthKm);
    }

    return {
      bin,
      label,
      rangeLabel,
      count: list.length,
      percentage: total > 0 ? (list.length / total) * 100 : 0,
      minDepthKm: minDepth,
      maxDepthKm: maxDepth,
      meanDepthKm: exactMeanRounded4(depths),
      strongestEvent: strongest,
    };
  });
}

export function buildComparisonPresets(events: readonly SeismicEvent[]): readonly ComparisonPreset[] {
  if (events.length < 2) return [];
  const byMagDesc = [...events].sort((a, b) => b.mag - a.mag || compareAsciiOrdinal(b.timeUtc, a.timeUtc));
  const strongest = byMagDesc[0];
  const weakest = byMagDesc[byMagDesc.length - 1];

  const findClosestTo = (targetMag: number, excludeId: string, preferredMagType?: string): SeismicEvent => {
    let best = byMagDesc.find((e) => e.id !== excludeId) ?? weakest;
    let bestScore = Infinity;
    for (const ev of byMagDesc) {
      if (ev.id === excludeId) continue;
      const typePenalty = preferredMagType && ev.magType.toLowerCase() !== preferredMagType.toLowerCase() ? 0.35 : 0;
      const score = Math.abs(ev.mag - targetMag) + typePenalty;
      if (score < bestScore) {
        bestScore = score;
        best = ev;
      }
    }
    return best;
  };

  const oneUnitRef = findClosestTo(6.0, strongest.id);
  const oneUnitLower = findClosestTo(oneUnitRef.mag - 1.0, oneUnitRef.id, oneUnitRef.magType);
  const twoUnitsLower = findClosestTo(strongest.mag - 2.0, strongest.id, strongest.magType);

  return [
    {
      id: "delta-2",
      label: "Salto ~2 unidades (~1,000×)",
      eventAId: strongest.id,
      eventBId: twoUnitsLower.id,
    },
    {
      id: "delta-1",
      label: "Salto ~1 unidad (~32×)",
      eventAId: oneUnitRef.id,
      eventBId: oneUnitLower.id,
    },
    {
      id: "extremes",
      label: "Extremos del catálogo",
      eventAId: strongest.id,
      eventBId: weakest.id,
    },
  ];
}

export function sampleDepthSchematicEvents(events: readonly SeismicEvent[], maxPoints = 180): readonly SeismicEvent[] {
  if (events.length <= maxPoints) return events;

  const deep = events.filter((e) => classifyDepth(e.depthKm) === "deep");
  const intermediate = events.filter((e) => classifyDepth(e.depthKm) === "intermediate");
  const shallow = events.filter((e) => classifyDepth(e.depthKm) === "shallow");

  const picked = new Map<string, SeismicEvent>();
  for (const ev of deep) {
    picked.set(ev.id, ev);
  }

  const pickStride = (source: readonly SeismicEvent[], quota: number) => {
    if (source.length === 0 || quota <= 0) return;
    const sorted = [...source].sort((a, b) => a.depthKm - b.depthKm || compareAsciiOrdinal(a.id, b.id));
    const step = Math.max(1, sorted.length / quota);
    for (let i = 0; i < quota && i * step < sorted.length; i++) {
      const ev = sorted[Math.floor(i * step)];
      picked.set(ev.id, ev);
    }
  };

  const remaining = Math.max(0, maxPoints - picked.size);
  const interQuota = Math.round(remaining * 0.42);
  const shallowQuota = Math.max(0, remaining - interQuota);

  pickStride(intermediate, interQuota);
  pickStride(shallow, shallowQuota);

  return Array.from(picked.values());
}

export interface MagnitudeComparisonResult {
  readonly magA: number;
  readonly magB: number;
  readonly deltaM: number;
  readonly higher: "A" | "B" | "equal";
  readonly energyRatio: number;
  readonly amplitudeRatio: number;
  readonly circleRadii: {
    readonly rA: number;
    readonly rB: number;
    readonly maxRadiusPx: number;
    readonly minVisibleRadiusPx: number;
    readonly clamped: boolean;
  };
  readonly spaghetti: {
    readonly equivalentStrands: number;
    readonly packsOf400: number;
    readonly bundlesOf32: number;
    readonly mode: "single" | "strands" | "bundles" | "packs";
  };
}

/**
 * Compara dos magnitudes continuas usando área proporcional para energía relativa (10^(1.5 × ΔM))
 * y separa explícitamente energía radiada frente a amplitud de onda (10^ΔM).
 */
export function computeMagnitudeComparison(magA: number, magB: number): MagnitudeComparisonResult {
  const safeA = Number(Math.max(4.5, Math.min(9.5, magA)).toFixed(1));
  const safeB = Number(Math.max(4.5, Math.min(9.5, magB)).toFixed(1));
  const rawDiff = safeA - safeB;
  const deltaM = Number(Math.abs(rawDiff).toFixed(2));
  const higher: "A" | "B" | "equal" = Math.abs(rawDiff) < 1e-6 ? "equal" : rawDiff > 0 ? "A" : "B";
  const energyRatio = higher === "equal" ? 1 : Math.pow(10, 1.5 * deltaM);
  const amplitudeRatio = higher === "equal" ? 1 : Math.pow(10, deltaM);

  const maxRadiusPx = 56;
  const minVisibleRadiusPx = 4;
  const idealSmallRadius = energyRatio > 0 ? maxRadiusPx / Math.sqrt(energyRatio) : maxRadiusPx;
  const clamped = higher !== "equal" && idealSmallRadius < minVisibleRadiusPx;
  const smallRadius = higher === "equal" ? maxRadiusPx : Math.max(minVisibleRadiusPx, Number(idealSmallRadius.toFixed(2)));

  const rA = higher === "B" ? smallRadius : maxRadiusPx;
  const rB = higher === "A" ? smallRadius : maxRadiusPx;

  const equivalentStrands = higher === "equal" ? 1 : Math.max(1, Math.round(energyRatio));
  const packsOf400 = Number((energyRatio / 400).toFixed(1));
  const bundlesOf32 = Number((energyRatio / 32).toFixed(1));
  const mode: "single" | "strands" | "bundles" | "packs" =
    higher === "equal" || energyRatio < 1.05
      ? "single"
      : energyRatio < 32
        ? "strands"
        : energyRatio < 400
          ? "bundles"
          : "packs";

  return {
    magA: safeA,
    magB: safeB,
    deltaM,
    higher,
    energyRatio,
    amplitudeRatio,
    circleRadii: {
      rA,
      rB,
      maxRadiusPx,
      minVisibleRadiusPx,
      clamped,
    },
    spaghetti: {
      equivalentStrands,
      packsOf400,
      bundlesOf32,
      mode,
    },
  };
}

export interface MonthlyHistogramBucket {
  readonly yearMonth: string;
  readonly labelShort: string;
  readonly count: number;
  readonly maxMag: number;
  readonly strongestEvent: SeismicEvent;
}

const MONTH_SHORT_ES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"] as const;

export function computeMonthlyHistogram(events: readonly SeismicEvent[]): readonly MonthlyHistogramBucket[] {
  if (events.length === 0) return [];
  const map = new Map<string, { count: number; strongest: SeismicEvent }>();

  for (const ev of events) {
    const ym = ev.timeUtc.slice(0, 7);
    const prev = map.get(ym);
    if (!prev) {
      map.set(ym, { count: 1, strongest: ev });
    } else {
      const stronger =
        ev.mag > prev.strongest.mag ||
        (ev.mag === prev.strongest.mag && compareAsciiOrdinal(ev.timeUtc, prev.strongest.timeUtc) > 0)
          ? ev
          : prev.strongest;
      map.set(ym, { count: prev.count + 1, strongest: stronger });
    }
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => compareAsciiOrdinal(a, b))
    .map(([yearMonth, entry]) => {
      const [year, month] = yearMonth.split("-");
      const mIdx = Number(month) - 1;
      const monthName = mIdx >= 0 && mIdx < 12 ? MONTH_SHORT_ES[mIdx] : month;
      return {
        yearMonth,
        labelShort: `${monthName} ${year.slice(2)}`,
        count: entry.count,
        maxMag: entry.strongest.mag,
        strongestEvent: entry.strongest,
      };
    });
}

export interface CatalogExtremes {
  readonly strongest: SeismicEvent;
  readonly deepest: SeismicEvent;
  readonly shallowest: SeismicEvent;
  readonly minDateUtc: string;
  readonly maxDateUtc: string;
  readonly eventsPerWeek: number;
}

export function findCatalogExtremes(events: readonly SeismicEvent[]): CatalogExtremes | null {
  if (events.length === 0) return null;
  let strongest = events[0];
  let deepest = events[0];
  let shallowest = events[0];
  let minTime = events[0].timeUtc;
  let maxTime = events[0].timeUtc;

  for (const ev of events) {
    if (ev.mag > strongest.mag || (ev.mag === strongest.mag && compareAsciiOrdinal(ev.timeUtc, strongest.timeUtc) > 0)) {
      strongest = ev;
    }
    if (ev.depthKm > deepest.depthKm || (ev.depthKm === deepest.depthKm && compareAsciiOrdinal(ev.timeUtc, deepest.timeUtc) > 0)) {
      deepest = ev;
    }
    if (ev.depthKm < shallowest.depthKm || (ev.depthKm === shallowest.depthKm && compareAsciiOrdinal(ev.timeUtc, shallowest.timeUtc) > 0)) {
      shallowest = ev;
    }
    if (ev.timeUtc < minTime) minTime = ev.timeUtc;
    if (ev.timeUtc > maxTime) maxTime = ev.timeUtc;
  }

  const spanMs = Math.max(1, new Date(maxTime).getTime() - new Date(minTime).getTime());
  const weeks = Math.max(1, spanMs / (1000 * 60 * 60 * 24 * 7));

  return {
    strongest,
    deepest,
    shallowest,
    minDateUtc: minTime.slice(0, 10),
    maxDateUtc: maxTime.slice(0, 10),
    eventsPerWeek: events.length / weeks,
  };
}

export interface EmergencyKitItem {
  readonly id: string;
  readonly name: string;
  readonly category: "Agua y alimentos" | "Salud e higiene" | "Comunicación y luz" | "Documentos y abrigo";
  readonly detail: string;
}

export const EMERGENCY_KIT_STORAGE_KEY = "cluster_sur_emergency_kit_v1";

export const EMERGENCY_KIT_ITEMS: readonly EmergencyKitItem[] = [
  {
    id: "water",
    name: "Agua embotellada sin gas",
    category: "Agua y alimentos",
    detail: "Mínimo 2 litros por persona para las primeras 24 horas.",
  },
  {
    id: "food",
    name: "Alimentos no perecibles",
    category: "Agua y alimentos",
    detail: "Conservas con abre fácil, barras de cereal y galletas.",
  },
  {
    id: "first-aid",
    name: "Botiquín y medicación personal",
    category: "Salud e higiene",
    detail: "Vendas, gasas, alcohol en gel, mascarillas y recetas crónicas.",
  },
  {
    id: "hygiene",
    name: "Artículos básicos de higiene",
    category: "Salud e higiene",
    detail: "Papel higiénico, toallas húmedas, jabón y bolsas cerradas.",
  },
  {
    id: "flashlight",
    name: "Linterna con pilas de repuesto",
    category: "Comunicación y luz",
    detail: "Evita usar velas o fósforos por riesgo de fugas de gas.",
  },
  {
    id: "radio-whistle",
    name: "Radio portátil a pilas y silbato",
    category: "Comunicación y luz",
    detail: "Para seguir avisos oficiales sin depender de datos móviles.",
  },
  {
    id: "warmth",
    name: "Manta o abrigo liviano",
    category: "Documentos y abrigo",
    detail: "Protección térmica si toca esperar en zona segura externa.",
  },
  {
    id: "docs-cash",
    name: "Copias de documentos, efectivo y llaves",
    category: "Documentos y abrigo",
    detail: "DNI/documentos en bolsa hermética, monedas y duplicado de llaves.",
  },
];

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function loadEmergencyKitIds(
  storage: StorageLike | null | undefined,
  validIds: readonly string[] = EMERGENCY_KIT_ITEMS.map((item) => item.id),
): readonly string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(EMERGENCY_KIT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const allowed = new Set(validIds);
    const clean: string[] = [];
    for (const entry of parsed) {
      if (typeof entry === "string" && allowed.has(entry) && !clean.includes(entry)) {
        clean.push(entry);
      }
    }
    return clean;
  } catch {
    return [];
  }
}

export function saveEmergencyKitIds(storage: StorageLike | null | undefined, ids: readonly string[]): void {
  if (!storage) return;
  try {
    if (ids.length === 0) {
      storage.removeItem(EMERGENCY_KIT_STORAGE_KEY);
    } else {
      storage.setItem(EMERGENCY_KIT_STORAGE_KEY, JSON.stringify(ids));
    }
  } catch {
    // Modo sin almacenamiento disponible (privacidad/cuota): la interfaz sigue operando en memoria.
  }
}