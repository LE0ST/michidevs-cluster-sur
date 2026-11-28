import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { SeismicEvent } from "../../src/domain/catalog";
import {
  aggregateEvents,
  buildReference,
  combineAggregates,
  formatBinary64Fixed,
  verifyReference,
} from "../../src/domain/scientific-engine";
import parityFixture from "../parity_fixture.json";
import edgeFixture from "../edge_cases_fixture.json";
import reference from "../../data/reference.json";

const catalog = JSON.parse(
  readFileSync(new URL("../../data/events.json", import.meta.url), "utf8"),
) as SeismicEvent[];

test("reproduce bit a bit la referencia del fixture de paridad", async () => {
  expect(await buildReference(parityFixture.events)).toEqual(parityFixture.expected);
});

test("reproduce bit a bit el fixture de bordes, incluidos Unicode, null y cero negativo", async () => {
  expect(await buildReference(edgeFixture.events)).toEqual(edgeFixture.expected);
});

test("reproduce los 1.901 eventos, las seis estadísticas y ambos SHA-256", async () => {
  expect(await buildReference(catalog)).toEqual(reference);
});

test("la canonicalización decimal usa empate al par y normaliza el cero negativo", () => {
  expect(formatBinary64Fixed(0.0078125, 6)).toBe("0.007812");
  expect(formatBinary64Fixed(0.0234375, 6)).toBe("0.023438");
  expect(formatBinary64Fixed(-0, 6)).toBe("0.000000");
  expect(formatBinary64Fixed(-0.0000001, 6)).toBe("0.000000");
  expect(() => formatBinary64Fixed(1, -1)).toThrow();
});

test("los agregados son invariantes al tamaño y orden de los lotes", () => {
  const expected = aggregateEvents(catalog);
  for (const size of [1, 128, 1901, 2500]) {
    const parts = [];
    for (let start = 0; start < catalog.length; start += size) {
      parts.push(aggregateEvents(catalog.slice(start, start + size)));
    }
    expect(combineAggregates(parts)).toEqual(expected);
    expect(combineAggregates([...parts].reverse())).toEqual(expected);
  }
});

test("una modificación de place cambia recordsHash aunque no cambie ningún agregado", async () => {
  const original = await buildReference(catalog);
  const altered = [...catalog];
  altered[0] = { ...altered[0], place: (altered[0].place ?? "") + " [cambio]" };
  const changed = await buildReference(altered);
  expect(changed.integrity.recordsHash).not.toBe(original.integrity.recordsHash);
  expect(changed.integrity.aggregatesHash).toBe(original.integrity.aggregatesHash);
  expect(changed.totalEvents).toBe(original.totalEvents);
});

test("el verificador identifica el campo exacto que no coincide", async () => {
  const expected = JSON.parse(JSON.stringify(reference)) as Record<string, unknown>;
  const statistics = expected.statistics as Record<string, unknown>;
  statistics.meanMagnitude = 99;
  const result = await verifyReference(catalog, expected);
  expect(result.verified).toBe(false);
  expect(result.differences).toContainEqual({
    path: "statistics.meanMagnitude",
    expected: 99,
    actual: reference.statistics.meanMagnitude,
  });
});

test("rechaza IDs duplicados, fechas inválidas, magnitudes fuera de rango y valores no finitos", async () => {
  const first = catalog[0];
  await expect(buildReference([first, first])).rejects.toThrow("ID duplicado");
  await expect(buildReference([{ ...first, timeUtc: "2025-02-30T00:00:00.000Z" }])).rejects.toThrow("timeUtc");
  await expect(buildReference([{ ...first, mag: 4.499999 }])).rejects.toThrow("inferior a 4.5");
  await expect(buildReference([{ ...first, lat: Number.NaN }])).rejects.toThrow("número finito");
});

test("el agregado vacío conserva todas las categorías en cero", () => {
  expect(aggregateEvents([])).toEqual({
    totalEvents: 0,
    monthlyCounts: {},
    magnitudeCounts: { "4.5-4.9": 0, "5.0-5.9": 0, "6.0-6.9": 0, "7.0-7.9": 0, "8.0+": 0 },
    depthCounts: { shallow: 0, intermediate: 0, deep: 0 },
  });
});
