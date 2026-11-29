import type { Aggregates, DepthBin, MagnitudeBin, SeismicEvent } from "./catalog";
import type { DatePreset, FilterState } from "../types/app";
import { classifyDepth, compareAsciiOrdinal, computeAggregates, computeStatistics, MAGNITUDE_BINS } from "./canonical";

export const DEFAULT_FILTERS: FilterState = {
  preset: "all",
  startDate: "2025-01-01",
  endDate: "2026-11-26",
  minMag: 4.5,
  maxMag: 8.5,
  depths: {
    shallow: true,
    intermediate: true,
    deep: true,
  },
};

export function createPresetFilters(preset: Exclude<DatePreset, "custom">, current: FilterState): FilterState {
  if (preset === "2025") {
    return { ...current, preset: "2025", startDate: "2025-01-01", endDate: "2025-12-31" };
  }
  if (preset === "2026") {
    return { ...current, preset: "2026", startDate: "2026-01-01", endDate: "2026-11-26" };
  }
  return { ...current, preset: "all", startDate: "2025-01-01", endDate: "2026-11-26" };
}

export function filterEvents(events: readonly SeismicEvent[], filters: FilterState): SeismicEvent[] {
  const minMag = Math.min(filters.minMag, filters.maxMag);
  const maxMag = Math.max(filters.minMag, filters.maxMag);

  return events.filter((ev) => {
    const dayUtc = ev.timeUtc.slice(0, 10);
    if (filters.startDate && dayUtc < filters.startDate) return false;
    if (filters.endDate && dayUtc > filters.endDate) return false;
    if (ev.mag < minMag || ev.mag > maxMag) return false;
    const depthBin = classifyDepth(ev.depthKm);
    if (!filters.depths[depthBin]) return false;
    return true;
  });
}

export function describeFilterSelection(filters: FilterState, count: number, total: number): string {
  const activeDepths: string[] = [];
  if (filters.depths.shallow) activeDepths.push("superficial (<70 km)");
  if (filters.depths.intermediate) activeDepths.push("intermedia (70–300 km)");
  if (filters.depths.deep) activeDepths.push("profunda (≥300 km)");

  if (count === total) {
    return "Catálogo completo sin filtros · contraste directo contra reference.json (Python)";
  }

  return `UTC ${filters.startDate} a ${filters.endDate} · M ${filters.minMag.toFixed(1)}–${filters.maxMag.toFixed(1)} · Profundidad: ${activeDepths.join(", ") || "ninguna"}`;
}

export interface JournalisticFinding {
  readonly id: string;
  readonly tag: string;
  readonly headline: string;
  readonly metric: string;
  readonly detail: string;
  readonly linkedEventId?: string;
}

export interface ObservatorySummary {
  readonly count: number;
  readonly aggregates: Aggregates;
  readonly stats: {
    readonly minMagnitude: number;
    readonly maxMagnitude: number;
    readonly meanMagnitude: number;
    readonly minDepthKm: number;
    readonly maxDepthKm: number;
    readonly meanDepthKm: number;
  } | null;
  readonly topEvents: readonly SeismicEvent[];
  readonly findings: readonly JournalisticFinding[];
}

const DEPTH_LABELS: Readonly<Record<DepthBin, string>> = {
  shallow: "superficial (< 70 km)",
  intermediate: "intermedia (70–300 km)",
  deep: "profunda (≥ 300 km)",
};

function formatMonthLabel(ym: string): string {
  const [year, month] = ym.split("-");
  const names = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
  ];
  const idx = Number(month) - 1;
  return idx >= 0 && idx < 12 ? `${names[idx]} ${year}` : ym;
}

export function buildObservatorySummary(events: readonly SeismicEvent[]): ObservatorySummary {
  const aggregates = computeAggregates(events);

  if (events.length === 0) {
    return {
      count: 0,
      aggregates,
      stats: null,
      topEvents: [],
      findings: [],
    };
  }

  const stats = computeStatistics(events);
  const topEvents = [...events]
    .sort((a, b) => b.mag - a.mag || compareAsciiOrdinal(b.timeUtc, a.timeUtc))
    .slice(0, 5);

  const strongest = topEvents[0];

  // Mes con mayor actividad
  let peakMonth = "";
  let peakMonthCount = -1;
  for (const [month, count] of Object.entries(aggregates.monthlyCounts)) {
    if (count !== undefined && count > peakMonthCount) {
      peakMonthCount = count;
      peakMonth = month;
    }
  }

  // Profundidad predominante y porcentaje superficial
  const depthEntries: readonly [DepthBin, number][] = [
    ["shallow", aggregates.depthCounts.shallow],
    ["intermediate", aggregates.depthCounts.intermediate],
    ["deep", aggregates.depthCounts.deep],
  ];
  const [dominantDepth, dominantDepthCount] = [...depthEntries].sort((a, b) => b[1] - a[1])[0];
  const shallowPct = (aggregates.depthCounts.shallow / events.length) * 100;
  const dominantDepthPct = (dominantDepthCount / events.length) * 100;

  // Banda de magnitud dominante y conteo >= 6.0
  let dominantMagBin: MagnitudeBin = "4.5-4.9";
  let dominantMagCount = -1;
  for (const bin of MAGNITUDE_BINS) {
    if (aggregates.magnitudeCounts[bin] > dominantMagCount) {
      dominantMagCount = aggregates.magnitudeCounts[bin];
      dominantMagBin = bin;
    }
  }
  const dominantMagPct = (dominantMagCount / events.length) * 100;
  const strongCount =
    aggregates.magnitudeCounts["6.0-6.9"] +
    aggregates.magnitudeCounts["7.0-7.9"] +
    aggregates.magnitudeCounts["8.0+"];
  const strongPct = (strongCount / events.length) * 100;

  const findings: JournalisticFinding[] = [
    {
      id: "peak-month",
      tag: "Frecuencia temporal",
      headline: `Pico mensual en ${formatMonthLabel(peakMonth)}`,
      metric: `${peakMonthCount} eventos (${((peakMonthCount / events.length) * 100).toFixed(1)}%)`,
      detail: `Máxima concentración mensual registrada entre los ${events.length.toLocaleString("es-ES")} sismos de la selección.`,
    },
    {
      id: "max-event",
      tag: "Evento destacado",
      headline: `Magnitud máxima: M ${strongest.mag.toFixed(1)} (${strongest.magType})`,
      metric: strongest.place ?? "Ubicación sin descripción",
      detail: `Registrado el ${strongest.timeUtc.slice(0, 10)} a ${strongest.depthKm.toFixed(1)} km de profundidad. Haz clic para inspeccionarlo en el mapa.`,
      linkedEventId: strongest.id,
    },
    {
      id: "depth-profile",
      tag: "Perfil de profundidad",
      headline: `Predomina la sismicidad ${DEPTH_LABELS[dominantDepth]}`,
      metric: `${dominantDepthPct.toFixed(1)}% (${dominantDepthCount.toLocaleString("es-ES")} de ${events.length.toLocaleString("es-ES")})`,
      detail: `Los eventos superficiales (< 70 km) representan el ${shallowPct.toFixed(1)}% de la selección, con una profundidad media de ${stats.meanDepthKm.toFixed(1)} km.`,
    },
    {
      id: "mag-distribution",
      tag: "Distribución de magnitudes",
      headline: `Concentración principal en la banda M ${dominantMagBin}`,
      metric: `${dominantMagPct.toFixed(1)}% (${dominantMagCount.toLocaleString("es-ES")} eventos)`,
      detail: `Los eventos de magnitud M ≥ 6.0 suman ${strongCount} registros (${strongPct.toFixed(2)}% de los ${events.length.toLocaleString("es-ES")} sismos seleccionados), reflejando la disminución rápida de frecuencia a mayor magnitud.`,
    },
  ];

  return {
    count: events.length,
    aggregates,
    stats,
    topEvents,
    findings,
  };
}