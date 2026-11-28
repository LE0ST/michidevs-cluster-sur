import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runTamperVerificationDemo } from "../../src/domain/labAudit";
import { validateCatalog, validateReferenceV1 } from "../../src/domain/validators";

async function loadRealSnapshot() {
  const dataDir = path.resolve(process.cwd(), "data");
  const [eventsText, refText] = await Promise.all([
    fs.readFile(path.join(dataDir, "events.json"), "utf-8"),
    fs.readFile(path.join(dataDir, "reference.json"), "utf-8"),
  ]);
  return {
    events: validateCatalog(JSON.parse(eventsText) as unknown),
    reference: validateReferenceV1(JSON.parse(refText) as unknown),
  };
}

describe("Auditoría interactiva de la Vista 3 (prueba de alteración SHA-256)", () => {
  it("demuestra que alterar +0.00001 en 1 registro cambia recordsHash e invalida la verificación", async () => {
    const { events, reference } = await loadRealSnapshot();
    const outcome = await runTamperVerificationDemo({
      committedRecords: events,
      plannedIds: events.map((e) => e.id),
      expectedReference: reference,
      referenceSource: "python-snapshot",
    });

    expect(outcome.mutatedEventId).toBe(events[0].id);
    expect(outcome.report.status).toBe("unverified");
    expect(outcome.report.computedRecordsHash).not.toBe(reference.integrity.recordsHash);
    expect(outcome.report.mismatches.some((m) => m.field === "integrity.recordsHash")).toBe(true);
  });
});