import { expect, test } from "vitest";
import { assertReturnedRecords, validTimeUtc } from "../../src/domain/returned-records";
import fixture from "../edge_cases_fixture.json";

test("coincidencia exacta por ID antes de confirmar", () => {
  const rows = fixture.events;
  const originals = new Map(rows.map(row => [row.id, row]));
  expect(() => assertReturnedRecords(originals, [...rows].reverse())).not.toThrow();
  const row = rows[0];
  const { place, ...missing } = row;
  const corrupt = [{ ...row, lat: row.lat + 1e-9 }, { ...row, extra: true }, missing,
    { ...row, timeUtc: "2025-02-29T00:00:00.000Z" }, { ...row, place: place + " " }, rows[1]];
  for (const bad of corrupt) {
    expect(() => assertReturnedRecords(originals, [bad, ...rows.slice(1)])).toThrow();
  }
  expect(() => assertReturnedRecords(originals, rows.slice(1))).toThrow();
  expect(validTimeUtc("2024-02-29T00:00:00.000Z")).toBe(true);
  expect(validTimeUtc("2024-01-01T00:00:00Z")).toBe(false);
});
