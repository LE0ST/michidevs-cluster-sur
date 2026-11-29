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