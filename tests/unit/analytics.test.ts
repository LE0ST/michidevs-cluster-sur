import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildObservatorySummary,
  createPresetFilters,
  DEFAULT_FILTERS,
  filterEvents,
} from "../../src/domain/analytics";
import { validateCatalog } from "../../src/domain/validators";

async function loadRealEvents() {
  const file = path.resolve(process.cwd(), "data", "events.json");
  return validateCatalog(JSON.parse(await fs.readFile(file, "utf-8")) as unknown);
}

describe("Filtros y narrativa periodística de la Vista 1", () => {
  it("aplica presets 2025 (899 eventos), 2026 (1,002 eventos) y catálogo completo (1,901)", async () => {
    const events = await loadRealEvents();
    expect(filterEvents(events, DEFAULT_FILTERS)).toHaveLength(1901);
    expect(filterEvents(events, createPresetFilters("2025", DEFAULT_FILTERS))).toHaveLength(899);
    expect(filterEvents(events, createPresetFilters("2026", DEFAULT_FILTERS))).toHaveLength(1002);
  });

  it("filtra simultáneamente por magnitud y bandas de profundidad", async () => {
    const events = await loadRealEvents();
    const deepStrong = filterEvents(events, {
      ...DEFAULT_FILTERS,
      minMag: 5.0,
      depths: { shallow: false, intermediate: false, deep: true },
    });
    expect(deepStrong.length).toBeGreaterThan(0);
    expect(deepStrong.every((e) => e.mag >= 5.0 && e.depthKm >= 300)).toBe(true);
  });

  it("calcula hallazgos periodísticos reales sobre la muestra activa y soporta selección vacía", async () => {
    const events = await loadRealEvents();
    const fullSummary = buildObservatorySummary(events);
    expect(fullSummary.count).toBe(1901);
    expect(fullSummary.findings).toHaveLength(4);
    expect(fullSummary.topEvents[0].mag).toBe(7.7);

    const emptySummary = buildObservatorySummary([]);
    expect(emptySummary.count).toBe(0);
    expect(emptySummary.stats).toBeNull();
    expect(emptySummary.findings).toEqual([]);
  });
});