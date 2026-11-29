import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildCatalogCuriosities,
  buildComparisonPresets,
  computeDepthBandBreakdown,
  computeEnergyComparison,
  computeMagnitudeComparison,
  computeMonthlyHistogram,
  EMERGENCY_KIT_ITEMS,
  EMERGENCY_KIT_STORAGE_KEY,
  findCatalogExtremes,
  formatEnergyRatio,
  loadEmergencyKitIds,
  saveEmergencyKitIds,
} from "../../src/domain/education";
import { validateCatalog } from "../../src/domain/validators";

async function loadRealEvents() {
  const file = path.resolve(process.cwd(), "data", "events.json");
  return validateCatalog(JSON.parse(await fs.readFile(file, "utf-8")) as unknown);
}

describe("Lógica educativa de la Vista 2 (magnitud, energía y profundidad)", () => {
  it("calcula 10^(1.5 × ΔM) con exactitud y detecta diferencias de magType", async () => {
    const events = await loadRealEvents();
    const base = events[0];
    const same = computeEnergyComparison(base, base);
    expect(same.deltaM).toBe(0);
    expect(same.energyRatio).toBe(1);
    expect(same.higher).toBe("equal");

    const oneUp = { ...base, id: "mock1", mag: base.mag + 1, magType: "mb" };
    const cmp1 = computeEnergyComparison(oneUp, base);
    expect(cmp1.higher).toBe("A");
    expect(cmp1.deltaM).toBeCloseTo(1, 10);
    expect(cmp1.energyRatio).toBeCloseTo(Math.pow(10, 1.5), 6);
    expect(cmp1.differentMagTypes).toBe(true);

    const twoUp = { ...base, id: "mock2", mag: base.mag + 2 };
    const cmp2 = computeEnergyComparison(base, twoUp);
    expect(cmp2.higher).toBe("B");
    expect(cmp2.energyRatio).toBeCloseTo(1000, 6);
    expect(formatEnergyRatio(1000)).toContain("1");
  });

  it("desglosa las tres bandas de profundidad sumando exactamente los 1,901 eventos reales", async () => {
    const events = await loadRealEvents();
    const breakdown = computeDepthBandBreakdown(events);
    expect(breakdown).toHaveLength(3);

    const total = breakdown.reduce((acc, b) => acc + b.count, 0);
    expect(total).toBe(1901);
    expect(breakdown.find((b) => b.bin === "shallow")?.count).toBe(1350);
    expect(breakdown.find((b) => b.bin === "intermediate")?.count).toBe(539);
    expect(breakdown.find((b) => b.bin === "deep")?.count).toBe(12);

    const presets = buildComparisonPresets(events);
    expect(presets).toHaveLength(3);

    const curiosities = buildCatalogCuriosities(events);
    expect(curiosities).toHaveLength(3);
    const ids = new Set(events.map((e) => e.id));
    expect(curiosities[0].linkedEventId && ids.has(curiosities[0].linkedEventId)).toBe(true);
    expect(curiosities[1].linkedEventId && ids.has(curiosities[1].linkedEventId)).toBe(true);
  });

  it("cubre todos los casos del comparador por sliders (0, 0.1, 1.0, 2.0, inversión, extremos y escala por área)", () => {
    const equal = computeMagnitudeComparison(6.0, 6.0);
    expect(equal.deltaM).toBe(0);
    expect(equal.higher).toBe("equal");
    expect(equal.energyRatio).toBe(1);
    expect(equal.amplitudeRatio).toBe(1);
    expect(equal.circleRadii.rA).toBe(equal.circleRadii.rB);
    expect(equal.circleRadii.clamped).toBe(false);

    const step01 = computeMagnitudeComparison(6.1, 6.0);
    expect(step01.deltaM).toBeCloseTo(0.1, 6);
    expect(step01.energyRatio).toBeCloseTo(Math.pow(10, 0.15), 6);
    expect(step01.amplitudeRatio).toBeCloseTo(Math.pow(10, 0.1), 6);
    expect((step01.circleRadii.rA / step01.circleRadii.rB) ** 2).toBeCloseTo(step01.energyRatio, 1);
    expect(step01.circleRadii.clamped).toBe(false);

    const step1 = computeMagnitudeComparison(7.0, 6.0);
    expect(step1.energyRatio).toBeCloseTo(Math.pow(10, 1.5), 6);
    expect(step1.amplitudeRatio).toBeCloseTo(10, 6);
    expect((step1.circleRadii.rA / step1.circleRadii.rB) ** 2).toBeCloseTo(step1.energyRatio, 0);
    expect(step1.circleRadii.clamped).toBe(false);

    const step2 = computeMagnitudeComparison(7.5, 5.5);
    expect(step2.energyRatio).toBeCloseTo(1000, 6);
    expect(step2.amplitudeRatio).toBeCloseTo(100, 6);
    expect(step2.circleRadii.clamped).toBe(true);
    expect(step2.circleRadii.rB).toBe(step2.circleRadii.minVisibleRadiusPx);

    const inverted = computeMagnitudeComparison(5.2, 6.2);
    expect(inverted.higher).toBe("B");
    expect(inverted.deltaM).toBeCloseTo(1.0, 6);
    expect(inverted.circleRadii.rB).toBeGreaterThan(inverted.circleRadii.rA);

    const extreme = computeMagnitudeComparison(4.5, 8.5);
    expect(extreme.higher).toBe("B");
    expect(extreme.deltaM).toBe(4);
    expect(extreme.energyRatio).toBeCloseTo(1_000_000, 3);
    expect(extreme.amplitudeRatio).toBeCloseTo(10_000, 3);
    expect(extreme.circleRadii.clamped).toBe(true);
    expect(extreme.spaghetti.mode).toBe("packs");
  });

  it("deriva histograma mensual y extremos reales desde el catálogo completo (1,901 eventos)", async () => {
    const events = await loadRealEvents();
    const histogram = computeMonthlyHistogram(events);
    expect(histogram.length).toBeGreaterThanOrEqual(22);
    expect(histogram.reduce((acc, b) => acc + b.count, 0)).toBe(1901);

    const extremes = findCatalogExtremes(events);
    expect(extremes).not.toBeNull();
    expect(extremes!.deepest.depthKm).toBeCloseTo(648.3, 1);
    expect(extremes!.strongest.mag).toBeGreaterThanOrEqual(7.5);
    expect(extremes!.minDateUtc).toBe("2025-01-01");
    expect(extremes!.maxDateUtc).toBe("2026-11-26");
  });

  it("inicia mochila vacía (0/8) y tolera almacenamiento corrupto o inaccesible", () => {
    expect(EMERGENCY_KIT_ITEMS).toHaveLength(8);
    expect(loadEmergencyKitIds(null)).toEqual([]);

    const brokenStorage = {
      getItem: () => {
        throw new Error("QuotaBlocked");
      },
      setItem: () => {
        throw new Error("QuotaBlocked");
      },
      removeItem: () => {
        throw new Error("QuotaBlocked");
      },
    };
    expect(loadEmergencyKitIds(brokenStorage)).toEqual([]);
    expect(() => saveEmergencyKitIds(brokenStorage, ["water"])).not.toThrow();

    const store = new Map<string, string>();
    store.set(EMERGENCY_KIT_STORAGE_KEY, JSON.stringify(["water", "invalid-id", 123, "water"]));
    const memStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    expect(loadEmergencyKitIds(memStorage)).toEqual(["water"]);
    saveEmergencyKitIds(memStorage, []);
    expect(loadEmergencyKitIds(memStorage)).toEqual([]);
  });
});