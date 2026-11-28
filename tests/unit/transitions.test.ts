import { expect, test, vi } from "vitest";
import { advancePhase, initialPhase, retireWorker, verifyCommittedRun } from "../../src/coordinator/transitions";
import type { Ledger, RunSlot } from "../../src/coordinator/transitions";
import { readAssignment } from "../../src/workers/envelope";
import { bindChannel } from "../../src/workers/channel";

function ledger(token = 1): Ledger {
  return {
    workers: { A: "busy", B: "idle" },
    chunks: new Map([[0, {
      status: "assigned", assignment: { runId: "r", workerId: "A", chunkId: 0, attemptToken: token },
      ...initialPhase(true),
    }]]),
  };
}

test("checkpoint, resume, duplicado y resultado incluso para lote unitario", () => {
  const start = initialPhase(true);
  expect(() => advancePhase(start, "RESULT")).toThrow("prematuro");
  const paused = advancePhase(start, "CHECKPOINT");
  expect(() => advancePhase(paused, "RESULT")).toThrow("prematuro");
  const resumed = advancePhase(paused, "RESUME");
  expect(advancePhase(resumed, "CHECKPOINT")).toBe(resumed);
  expect(advancePhase(resumed, "RESULT").phase).toBe("processing");
  expect(() => advancePhase(initialPhase(false), "CHECKPOINT")).toThrow("no solicitado");
});

test("messageerror físico revoca el intento una vez; message malformado llega al validador", () => {
  const target = Object.assign(new EventTarget(), { terminate: vi.fn() });
  const book = ledger();
  let protocolFailure: string | undefined;
  const validate = (data: unknown) => {
    try { readAssignment(data); } catch (error) { protocolFailure = String(error); }
  };
  const loss = vi.fn(() => retireWorker(book, "A"));
  bindChannel(target as unknown as Worker, validate, loss);
  target.dispatchEvent(new MessageEvent("message", { data: null }));
  expect(protocolFailure).toContain("Protocolo: mensaje sin identidad");
  expect(book.chunks.get(0)?.status).toBe("assigned");
  expect(loss).not.toHaveBeenCalled();
  target.dispatchEvent(new Event("messageerror"));
  target.dispatchEvent(new Event("error"));
  expect(loss).toHaveBeenCalledExactlyOnceWith("messageerror");
  expect(target.terminate).toHaveBeenCalledTimes(1);
  expect(book.chunks.get(0)).toEqual({ status: "queued", lastToken: 1 });
  expect(book.workers.A).toBe("terminated");
});

test("B libre cae, A puede terminar; sin trabajo se verifica incluso sin Workers", () => {
  const book = ledger();
  expect(retireWorker(book, "B")).toBe("continue");
  expect(book.workers.B).toBe("terminated");
  const active = book.chunks.get(0);
  if (active?.status !== "assigned") throw new Error("Se perdió la asignación de A");
  const result = { records: [], aggregates: {
    totalEvents: 0, monthlyCounts: {}, depthCounts: { shallow: 0, intermediate: 0, deep: 0 },
    magnitudeCounts: { "4.5-4.9": 0, "5.0-5.9": 0, "6.0-6.9": 0, "7.0-7.9": 0, "8.0+": 0 },
  }};
  const committed = { status: "committed" as const, assignment: active.assignment, result };
  book.chunks.set(0, committed);
  book.workers.A = "idle";
  expect(retireWorker(book, "A")).toBe("verify");
  expect(book.chunks.get(0)).toBe(committed);
});

test("pérdida de ambos Workers en cualquier orden y presupuesto agotado", () => {
  for (const first of ["A", "B"] as const) {
    const book = ledger();
    expect(retireWorker(book, first)).toBe("continue");
    expect(retireWorker(book, first === "A" ? "B" : "A")).toBe("fail");
  }
  const exhausted = ledger(2);
  expect(retireWorker(exhausted, "A")).toBe("fail");
  expect(exhausted.chunks.get(0)?.status).toBe("failed");
});

test.each([
  { runId: "old", generation: 2, rejectHash: true },
  { runId: "old", generation: 2, rejectHash: false },
  { runId: "new", generation: 1, rejectHash: true },
  { runId: "new", generation: 2, rejectHash: false },
])("hash diferido de corrida anterior $runId/$generation, rechazo=$rejectHash", async ({ runId, generation, rejectHash }) => {
  let slot: RunSlot = { runId: "old", generation: 1, status: "running" };
  const deferred = Promise.withResolvers<void>();
  const close = vi.fn();
  const publish = vi.fn();
  const task = verifyCommittedRun(() => slot, close, () => {
    expect(slot.status).toBe("verifying");
    expect(close).toHaveBeenCalledTimes(1);
    return deferred.promise;
  }, publish);
  slot = { runId, generation, status: "verifying" };
  if (rejectHash) deferred.reject(new Error("old")); else deferred.resolve();
  await task;
  expect(publish).not.toHaveBeenCalled();
  expect(slot).toEqual({ runId, generation, status: "verifying" });
});

test("verificación vigente informa éxito y fallo", async () => {
  for (const success of [true, false]) {
    const slot: RunSlot = { runId: "r", generation: 1, status: "running" };
    const publish = vi.fn();
    await verifyCommittedRun(() => slot, () => {}, async () => {
      if (!success) throw new Error("digest");
      return "resultado";
    }, publish);
    expect(slot.status).toBe("verifying");
    expect(publish).toHaveBeenCalledExactlyOnceWith(slot, success
      ? { status: "verified", result: "resultado" }
      : { status: "failed", failure: "Error: digest" });
  }
});

test.each(["verified", "failed"] as const)("la API de tres argumentos conserva la transición a %s", async status => {
  const slot: RunSlot = { runId: "m0.1", generation: 1, status: "running" };
  const close = vi.fn();
  const digest = Promise.withResolvers<void>();
  const task = verifyCommittedRun(() => slot, close, () => digest.promise);
  expect(slot.status).toBe("verifying");
  expect(close).toHaveBeenCalledTimes(1);
  if (status === "failed") digest.reject(new Error("digest"));
  else digest.resolve();
  await task;
  expect(slot.status).toBe(status);
  expect(slot.failure).toBe(status === "failed" ? "Error: digest" : undefined);
});

test("la API de tres argumentos respeta un estado terminal fijado durante la verificación", async () => {
  const slot: RunSlot = { runId: "m0.1", generation: 1, status: "running" };
  const digest = Promise.withResolvers<void>();
  const task = verifyCommittedRun(() => slot, () => {}, () => digest.promise);
  slot.status = "failed";
  slot.failure = "cancelada";
  digest.resolve();
  await task;
  expect(slot).toEqual({ runId: "m0.1", generation: 1, status: "failed", failure: "cancelada" });
});
