import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CoordinatorToWorker, WorkerId, WorkerToCoordinator } from "../../src/workers/protocol";
import { createCoordinatorAdapter } from "../../src/coordinator/runtime";
import { computeAggregates } from "../../src/domain/canonical";
import { validateCatalog, validateReferenceV1 } from "../../src/domain/validators";

type MsgListener = (event: MessageEvent<unknown>) => void;

class ControlledWorker {
  public terminated = false;
  public readonly id: WorkerId;
  private readonly listeners = new Map<string, Set<MsgListener>>();
  private paused: Extract<CoordinatorToWorker, { type: "ASSIGN" }> | null = null;
  public sentResults: Extract<WorkerToCoordinator, { type: "RESULT" }>[] = [];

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

  emit(payload: WorkerToCoordinator): void {
    const handlers = this.listeners.get("message");
    if (!handlers) return;
    for (const fn of handlers) {
      fn({ data: payload } as MessageEvent<unknown>);
    }
  }

  postMessage(message: CoordinatorToWorker): void {
    if (this.terminated) return;
    if (message.type === "ASSIGN") {
      if (message.pauseAfterFirst && message.events.length > 0) {
        this.paused = message;
        queueMicrotask(() => {
          if (this.terminated) return;
          this.emit({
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
        const resultMsg: Extract<WorkerToCoordinator, { type: "RESULT" }> = {
          runId: message.runId,
          chunkId: message.chunkId,
          workerId: message.workerId,
          attemptToken: message.attemptToken,
          type: "RESULT",
          result: {
            records: message.events,
            aggregates: computeAggregates(message.events),
          },
        };
        this.sentResults.push(resultMsg);
        this.emit(resultMsg);
      });
      return;
    }

    if (message.type === "RESUME" && this.paused) {
      const assigned = this.paused;
      this.paused = null;
      queueMicrotask(() => {
        if (this.terminated) return;
        const resultMsg: Extract<WorkerToCoordinator, { type: "RESULT" }> = {
          runId: assigned.runId,
          chunkId: assigned.chunkId,
          workerId: assigned.workerId,
          attemptToken: assigned.attemptToken,
          type: "RESULT",
          result: {
            records: assigned.events,
            aggregates: computeAggregates(assigned.events),
          },
        };
        this.sentResults.push(resultMsg);
        this.emit(resultMsg);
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

async function waitUntil(predicate: () => boolean, timeoutMs = 2500): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timeout esperando condición en prueba de borde");
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("Casos límite del coordinador (mensajes tardíos, doble caída y corte 2025)", () => {
  it("descarta un RESULT duplicado/obsoleto sin contaminar el commit ni duplicar registros", async () => {
    const { events, reference } = await loadRealData();
    const subset = events.slice(0, 60);
    const workers: Partial<Record<WorkerId, ControlledWorker>> = {};

    const adapter = createCoordinatorAdapter((id) => {
      const w = new ControlledWorker(id);
      workers[id] = w;
      return w as unknown as Worker;
    });

    adapter.start({
      selection: {
        label: "Prueba idempotencia",
        isFullSnapshot: false,
        events: subset,
        filterSummary: "60 eventos",
      },
      pythonReference: reference,
      chunkSize: 15,
      demoDelayMs: 0,
      pauseWorkerBFirstChunk: true,
    });

    // Esperar a que Worker A confirme su primer lote mientras Worker B sigue pausado.
    await waitUntil(() => adapter.getSnapshot().workers.A.committedChunks >= 1);
    const firstCommittedByA = workers.A!.sentResults[0];
    expect(firstCommittedByA).toBeDefined();

    // Reinyectar el mismo RESULT (mensaje tardío/duplicado) sobre el canal vivo de A.
    workers.A!.emit(firstCommittedByA);

    // Reanudar Worker B para concluir normalmente.
    adapter.resumePausedWorker("B");

    await waitUntil(() => {
      const st = adapter.getSnapshot().status;
      return st === "verified" || st === "failed";
    });

    const snap = adapter.getSnapshot();
    expect(snap.status).toBe("verified");
    expect(snap.discardedAttemptsCount).toBeGreaterThanOrEqual(1);
    expect(snap.logs.some((l) => l.kind === "STALE_DISCARDED")).toBe(true);
    expect(snap.verification?.duplicateIds).toEqual([]);
    expect(snap.verification?.missingIds).toEqual([]);
    adapter.dispose();
  });

  it("detiene con fallo explícito cuando ambos workers se desconectan con trabajo pendiente", async () => {
    const { events, reference } = await loadRealData();
    const subset = events.slice(0, 80);

    const adapter = createCoordinatorAdapter((id) => new ControlledWorker(id) as unknown as Worker);

    adapter.start({
      selection: {
        label: "Prueba doble desconexión",
        isFullSnapshot: false,
        events: subset,
        filterSummary: "80 eventos",
      },
      pythonReference: reference,
      chunkSize: 10,
      demoDelayMs: 600,
      pauseWorkerBFirstChunk: true,
    });

    await waitUntil(() => {
      const snap = adapter.getSnapshot();
      return snap.workers.A.state === "busy" && snap.workers.B.state === "busy";
    });

    adapter.terminateWorker("B");
    adapter.terminateWorker("A");

    await waitUntil(() => adapter.getSnapshot().status === "failed");
    const snap = adapter.getSnapshot();
    expect(snap.status).toBe("failed");
    expect(snap.workers.A.state).toBe("terminated");
    expect(snap.workers.B.state).toBe("terminated");
    expect(snap.failureReason).toContain("Lotes pendientes");
    adapter.dispose();
  });

  it("procesa y verifica el corte histórico oficial 2025 (899 eventos) recuperando caída de Worker B", async () => {
    const { events, reference } = await loadRealData();
    const events2025 = events.filter((e) => e.timeUtc.startsWith("2025-"));
    expect(events2025).toHaveLength(899);

    const adapter = createCoordinatorAdapter((id) => new ControlledWorker(id) as unknown as Worker);

    adapter.start({
      selection: {
        label: "Corte histórico oficial 2025 (UTC)",
        isFullSnapshot: false,
        events: events2025,
        filterSummary: "UTC 2025-01-01 a 2025-12-31",
      },
      pythonReference: reference,
      chunkSize: 120,
      demoDelayMs: 0,
      pauseWorkerBFirstChunk: true,
    });

    await waitUntil(() =>
      adapter.getSnapshot().chunks.some(
        (c) => c.state.status === "assigned" && c.state.assignment.workerId === "B" && c.state.phase === "paused",
      ),
    );

    adapter.terminateWorker("B");

    await waitUntil(() => {
      const st = adapter.getSnapshot().status;
      return st === "verified" || st === "failed";
    });

    const snap = adapter.getSnapshot();
    expect(snap.status).toBe("verified");
    expect(snap.verification?.referenceSource).toBe("sequential-subset");
    expect(snap.verification?.expectedTotal).toBe(899);
    expect(snap.verification?.returnedTotal).toBe(899);
    expect(snap.verification?.missingIds).toEqual([]);
    expect(snap.verification?.duplicateIds).toEqual([]);
    adapter.dispose();
  });
});