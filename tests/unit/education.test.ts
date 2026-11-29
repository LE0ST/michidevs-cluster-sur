import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildCatalogCuriosities,
  buildComparisonPresets,
  computeDepthBandBreakdown,
  computeEnergyComparison,
  formatEnergyRatio,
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
});