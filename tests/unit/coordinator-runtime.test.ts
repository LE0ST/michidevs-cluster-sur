import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CoordinatorToWorker, WorkerId, WorkerToCoordinator } from "../../src/workers/protocol";
import { createCoordinatorAdapter } from "../../src/coordinator/runtime";
import { computeAggregates } from "../../src/domain/canonical";
import { validateCatalog, validateReferenceV1 } from "../../src/domain/validators";

type MsgListener = (event: MessageEvent<unknown>) => void;

class MockSeismicWorker {
  public terminated = false;
  public readonly id: WorkerId;
  private readonly listeners = new Map<string, Set<MsgListener>>();
  private paused: Extract<CoordinatorToWorker, { type: "ASSIGN" }> | null = null;
  public lastAssignment: Extract<CoordinatorToWorker, { type: "ASSIGN" }> | null = null;

  constructor(id: WorkerId) {
    this.id = id;
  }

  addEventListener(type: string, listener: MsgListener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: MsgListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  terminate(): void {
    this.terminated = true;
    this.paused = null;
  }

  emitToCoordinator(payload: WorkerToCoordinator): void {
    const handlers = this.listeners.get("message");
    if (!handlers) return;
    for (const fn of handlers) {
      fn({ data: payload } as MessageEvent<unknown>);
    }
  }

  postMessage(message: CoordinatorToWorker): void {
    if (this.terminated) return;
    if (message.type === "ASSIGN") {
      this.lastAssignment = message;
      if (message.pauseAfterFirst && message.events.length > 0) {
        this.paused = message;
        queueMicrotask(() => {
          if (this.terminated) return;
          this.emitToCoordinator({
            runId: message.runId,
            chunkId: message.chunkId,
            workerId: message.workerId,
            attemptToken: message.attemptToken,
            type: "CHECKPOINT",
            processed: 1,
          });
        });
        return;
      }
      queueMicrotask(() => {
        if (this.terminated) return;
        this.emitToCoordinator({
          runId: message.runId,
          chunkId: message.chunkId,
          workerId: message.workerId,
          attemptToken: message.attemptToken,
          type: "RESULT",
          result: {
            records: message.events,
            aggregates: computeAggregates(message.events),
          },
        });
      });
      return;
    }

    if (message.type === "RESUME" && this.paused) {
      const assigned = this.paused;
      this.paused = null;
      queueMicrotask(() => {
        if (this.terminated) return;
        this.emitToCoordinator({
          runId: assigned.runId,
          chunkId: assigned.chunkId,
          workerId: assigned.workerId,
          attemptToken: assigned.attemptToken,
          type: "RESULT",
          result: {
            records: assigned.events,
            aggregates: computeAggregates(assigned.events),
          },
        });
      });
    }
  }
}

async function loadRealData() {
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

async function waitUntil(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timeout esperando condición en prueba del coordinador");
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("CoordinatorRuntime con 2 workers, terminación real y verificación SHA-256", () => {
  it("termina Worker B en pausa, reasigna con token #2 y verifica paridad exacta contra Python", async () => {
    const { events, reference } = await loadRealData();
    const workers: Partial<Record<WorkerId, MockSeismicWorker>> = {};

    const adapter = createCoordinatorAdapter((id) => {
      const mock = new MockSeismicWorker(id);
      workers[id] = mock;
      return mock as unknown as Worker;
    });

    adapter.start({
      selection: {
        label: "Catálogo completo auditado",
        isFullSnapshot: true,
        events,
        filterSummary: "Sin filtros",
      },
      pythonReference: reference,
      chunkSize: 250,
      demoDelayMs: 0,
      pauseWorkerBFirstChunk: true,
    });

    // Esperar a que Worker B quede pausado en CHECKPOINT mientras Worker A ya avanza.
    await waitUntil(() => {
      const snap = adapter.getSnapshot();
      const bChunk = snap.chunks.find(
        (c) => c.state.status === "assigned" && c.state.assignment.workerId === "B" && c.state.phase === "paused",
      );
      return Boolean(bChunk);
    });

    const bChunkBeforeKill = adapter.getSnapshot().chunks.find(
      (c) => c.state.status === "assigned" && c.state.assignment.workerId === "B",
    )!;

    // Desconexión real de Worker B.
    adapter.terminateWorker("B");
    expect(workers.B?.terminated).toBe(true);

    // Esperar finalización y verificación criptográfica completa.
    await waitUntil(() => {
      const st = adapter.getSnapshot().status;
      return st === "verified" || st === "failed";
    });

    const finalSnap = adapter.getSnapshot();
    expect(finalSnap.status).toBe("verified");
    expect(finalSnap.workers.B.state).toBe("terminated");
    expect(finalSnap.reassignedChunksCount).toBe(1);

    const recoveredChunk = finalSnap.chunks.find((c) => c.chunkId === bChunkBeforeKill.chunkId)!;
    expect(recoveredChunk.state.status).toBe("committed");
    expect(recoveredChunk.reassigned).toBe(true);
    expect(recoveredChunk.attempts).toBe(2);
    if (recoveredChunk.state.status === "committed") {
      expect(recoveredChunk.state.assignment.workerId).toBe("A");
      expect(recoveredChunk.state.assignment.attemptToken).toBe(2);
    }

    expect(finalSnap.verification?.status).toBe("verified");
    expect(finalSnap.verification?.missingIds).toEqual([]);
    expect(finalSnap.verification?.duplicateIds).toEqual([]);
    expect(finalSnap.verification?.computedRecordsHash).toBe(reference.integrity.recordsHash);
    expect(finalSnap.verification?.computedAggregatesHash).toBe(reference.integrity.aggregatesHash);

    adapter.dispose();
  });

  it("rechaza un resultado alterado por integridad antes de hacer commit", async () => {
    const { events, reference } = await loadRealData();
    const subset = events.slice(0, 20);

    const adapter = createCoordinatorAdapter((id) => {
      const mock = new MockSeismicWorker(id);
      if (id === "A") {
        mock.postMessage = (message: CoordinatorToWorker) => {
          if (message.type === "ASSIGN") {
            const tampered = message.events.map((ev, idx) => (idx === 0 ? { ...ev, mag: ev.mag + 0.1 } : ev));
            queueMicrotask(() => {
              mock.emitToCoordinator({
                runId: message.runId,
                chunkId: message.chunkId,
                workerId: message.workerId,
                attemptToken: message.attemptToken,
                type: "RESULT",
                result: {
                  records: tampered,
                  aggregates: computeAggregates(tampered),
                },
              });
            });
          }
        };
      }
      return mock as unknown as Worker;
    });

    adapter.start({
      selection: {
        label: "Subconjunto prueba integridad",
        isFullSnapshot: false,
        events: subset,
        filterSummary: "Primeros 20 eventos",
      },
      pythonReference: reference,
      chunkSize: 10,
      demoDelayMs: 0,
      pauseWorkerBFirstChunk: false,
    });

    await waitUntil(() => adapter.getSnapshot().status === "failed");
    const snap = adapter.getSnapshot();
    expect(snap.status).toBe("failed");
    expect(snap.failureReason).toContain("Registro alterado");
    adapter.dispose();
  });
});