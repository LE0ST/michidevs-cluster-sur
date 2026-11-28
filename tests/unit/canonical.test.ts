import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildClientReference,
  computeAggregates,
  formatFloat64Fixed,
  formatFloat64Fixed6,
  verifyRunOutput,
} from "../../src/domain/canonical";
import { validateCatalog, validateReferenceV1 } from "../../src/domain/validators";

const dataDir = path.resolve(process.cwd(), "data");

async function readRealSnapshot() {
  const [eventsText, referenceText] = await Promise.all([
    fs.readFile(path.join(dataDir, "events.json"), "utf-8"),
    fs.readFile(path.join(dataDir, "reference.json"), "utf-8"),
  ]);
  return {
    events: validateCatalog(JSON.parse(eventsText) as unknown),
    reference: validateReferenceV1(JSON.parse(referenceText) as unknown),
  };
}

describe("Canonicalización v1.0 y paridad exacta Python <-> TypeScript", () => {
  it("reproduce redondeo half-to-even y normalización de -0", () => {
    expect(formatFloat64Fixed(0.125, 2)).toBe("0.12");
    expect(formatFloat64Fixed(0.375, 2)).toBe("0.38");
    expect(formatFloat64Fixed6(-0)).toBe("0.000000");
    expect(formatFloat64Fixed6(-1e-9)).toBe("0.000000");
    expect(formatFloat64Fixed6(14.529999999999999)).toBe("14.530000");
  });

  it("iguala conteos, estadísticas y ambos SHA-256 de data/reference.json sobre los 1,901 eventos reales", async () => {
    const { events, reference } = await readRealSnapshot();
    const rebuilt = await buildClientReference(events);

    expect(rebuilt.totalEvents).toBe(1901);
    expect(rebuilt.monthlyCounts).toEqual(reference.monthlyCounts);
    expect(rebuilt.magnitudeCounts).toEqual(reference.magnitudeCounts);
    expect(rebuilt.depthCounts).toEqual(reference.depthCounts);
    expect(rebuilt.statistics).toEqual(reference.statistics);
    expect(rebuilt.integrity.recordsHash).toBe(reference.integrity.recordsHash);
    expect(rebuilt.integrity.aggregatesHash).toBe(reference.integrity.aggregatesHash);

    const events2025 = events.filter((e) => e.timeUtc.startsWith("2025-"));
    const events2026 = events.filter((e) => e.timeUtc.startsWith("2026-"));
    expect(events2025.length).toBe(899);
    expect(events2026.length).toBe(1002);
  });

  it("detecta alteración de 1 registro en recordsHash y rechaza verificación", async () => {
    const { events, reference } = await readRealSnapshot();
    const tampered = events.map((ev, idx) => (idx === 0 ? { ...ev, mag: ev.mag + 0.00001 } : ev));
    const merged = computeAggregates(tampered);

    const report = await verifyRunOutput({
      plannedIds: events.map((e) => e.id),
      returnedRecords: tampered,
      mergedAggregates: merged,
      expectedReference: reference,
      referenceSource: "python-snapshot",
    });

    expect(report.status).toBe("unverified");
    expect(report.mismatches.some((m) => m.field === "integrity.recordsHash")).toBe(true);
  });

  it("calcula IDs faltantes y duplicados reales sobre los identificadores devueltos", async () => {
    const { events, reference } = await readRealSnapshot();
    const withLossAndDup = [events[0], events[0], ...events.slice(2)];
    const merged = computeAggregates(withLossAndDup);

    const report = await verifyRunOutput({
      plannedIds: events.map((e) => e.id),
      returnedRecords: withLossAndDup,
      mergedAggregates: merged,
      expectedReference: reference,
      referenceSource: "python-snapshot",
    });

    expect(report.status).toBe("unverified");
    expect(report.missingIds).toEqual([events[1].id]);
    expect(report.duplicateIds).toEqual([events[0].id]);
  });
});