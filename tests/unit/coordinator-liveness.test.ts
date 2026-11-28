import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReferenceV1, SeismicEvent } from "../../src/domain/catalog";
import type { CoordinatorToWorker, WorkerId, WorkerToCoordinator } from "../../src/workers/protocol";
import type { LabRunSnapshot } from "../../src/types/app";
import * as channelModule from "../../src/workers/channel";
import * as transitions from "../../src/coordinator/transitions";
import { createCoordinatorAdapter } from "../../src/coordinator/runtime";
import { computeAggregates } from "../../src/domain/canonical";
import { validateCatalog, validateReferenceV1 } from "../../src/domain/validators";

type MsgListener = (event: MessageEvent<unknown>) => void;

class LivenessMockWorker {
  public terminated = false;
  public readonly id: WorkerId;
  public readonly received: CoordinatorToWorker[] = [];
  private readonly listeners = new Map<string, Set<MsgListener>>();
  private readonly manualHoldChunks = new Set<number>();
  private paused: Extract<CoordinatorToWorker, { type: "ASSIGN" }> | null = null;
  public onPing?: (
    message: Extract<CoordinatorToWorker, { type: "PING" }>,
    worker: LivenessMockWorker,
  ) => void;

  constructor(id: WorkerId) {
    this.id = id;
  }

  holdResultForChunk(chunkId: number): void {
    this.manualHoldChunks.add(chunkId);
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

  captureDelivery(): (payload: unknown) => void {
    const handlers = [...(this.listeners.get("message") ?? [])];
    return (payload) => {
      for (const fn of handlers) fn({ data: payload } as MessageEvent<unknown>);
    };
  }

  emitRaw(payload: unknown): void {
    const handlers = this.listeners.get("message");
    if (!handlers) return;
    for (const fn of handlers) {
      fn({ data: payload } as MessageEvent<unknown>);
    }
  }

  emitToCoordinator(payload: WorkerToCoordinator): void {
    this.emitRaw(payload);
  }

  emitResultFor(command: Extract<CoordinatorToWorker, { type: "ASSIGN" }>): void {
    if (this.terminated) return;
    this.emitToCoordinator({
      runId: command.runId,
      chunkId: command.chunkId,
      workerId: command.workerId,
      attemptToken: command.attemptToken,
      type: "RESULT",
      result: {
        records: command.events,
        aggregates: computeAggregates(command.events),
      },
    });
  }

  postMessage(message: CoordinatorToWorker): void {
    if (this.terminated) return;
    this.received.push(message);

    if (message.type === "PING") {
      this.onPing?.(message, this);
      return;
    }

    if (message.type === "ASSIGN") {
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

      if (this.manualHoldChunks.has(message.chunkId)) {
        return;
      }

      queueMicrotask(() => this.emitResultFor(message));
      return;
    }

    if (message.type === "RESUME" && this.paused) {
      const assigned = this.paused;
      this.paused = null;
      if (this.manualHoldChunks.has(assigned.chunkId)) {
        return;
      }
      queueMicrotask(() => this.emitResultFor(assigned));
    }
  }
}

async function loadRealData(): Promise<{ events: readonly SeismicEvent[]; reference: ReferenceV1 }> {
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

async function waitUntil(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timeout esperando condición en prueba de liveness");
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function sha256Buffer(source: BufferSource): ArrayBuffer {
  const bytes = ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source);
  return new Uint8Array(createHash("sha256").update(bytes).digest()).buffer;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CoordinatorAdapter · Worker Liveness (M2.4-C)", () => {
  it("registra la consulta antes del envío, acepta PONG síncrono/asíncrono y conserva los 1.901 eventos", async () => {
    const { events, reference } = await loadRealData();
    const workers: Partial<Record<WorkerId, LivenessMockWorker>> = {};

    const adapter = createCoordinatorAdapter((id) => {
      const mock = new LivenessMockWorker(id);
      if (id === "A") {
        // Simula Worker A respondiendo PONG síncronamente dentro de postMessage (prueba registro previo).
        mock.onPing = (ping, w) => {
          w.emitToCoordinator({
            runId: ping.runId,
            chunkId: ping.chunkId,
            workerId: ping.workerId,
            attemptToken: ping.attemptToken,
            type: "PONG",
            probeId: ping.probeId,
            phase: "processing",
          });
        };
      }
      if (id === "B") {
        mock.holdResultForChunk(1);
      }
      workers[id] = mock;
      return mock as unknown as Worker;
    });

    adapter.start({
      selection: {
        label: "Catálogo completo",
        isFullSnapshot: true,
        events,
        filterSummary: "1.901 eventos",
      },
      pythonReference: reference,
      chunkSize: 250,
      demoDelayMs: 0,
      pauseWorkerBFirstChunk: true,
    });

    await waitUntil(() => {
      const snap = adapter.getSnapshot();
      return snap.chunks.some(
        (c) => c.state.status === "assigned" && c.state.assignment.workerId === "B" && c.state.phase === "paused",
      );
    });

    // PONG síncrono sobre A (en procesamiento) si aún está ocupado, o mientras B está pausado.
    const probeB = adapter.requestWorkerProbe("B");
    expect(probeB).toBe(1);
    // Una consulta simultánea sobre el mismo Worker B queda impedida.
    expect(adapter.requestWorkerProbe("B")).toBeNull();
    expect(adapter.getSnapshot().workers.B.probe).toMatchObject({
      status: "pending",
      pendingProbeId: 1,
      lastProbeId: 1,
    });

    const bAssign = workers.B!.received.find((m) => m.type === "ASSIGN") as Extract<CoordinatorToWorker, { type: "ASSIGN" }>;
    workers.B!.emitToCoordinator({
      runId: bAssign.runId,
      chunkId: bAssign.chunkId,
      workerId: "B",
      attemptToken: bAssign.attemptToken,
      type: "PONG",
      probeId: probeB!,
      phase: "paused",
    });

    const afterPausedPong = adapter.getSnapshot();
    expect(afterPausedPong.workers.B.probe).toMatchObject({
      status: "answered",
      pendingProbeId: null,
      lastAnsweredProbeId: 1,
      lastReportedPhase: "paused",
    });
    expect(afterPausedPong.chunks[bAssign.chunkId].state.status).toBe("assigned");
    expect(afterPausedPong.logs.some((l) => l.kind === "probe_answered" && l.reportedPhase === "paused")).toBe(true);

    // Reanudar B (lote 1 queda retenido para probar PONG en processing antes de RESULT).
    adapter.resumePausedWorker("B");
    const probeBProcessing = adapter.requestWorkerProbe("B");
    expect(probeBProcessing).toBe(2);
    workers.B!.emitToCoordinator({
      runId: bAssign.runId,
      chunkId: bAssign.chunkId,
      workerId: "B",
      attemptToken: bAssign.attemptToken,
      type: "PONG",
      probeId: probeBProcessing!,
      phase: "processing",
    });
    expect(adapter.getSnapshot().workers.B.probe).toMatchObject({
      status: "answered",
      lastAnsweredProbeId: 2,
      lastReportedPhase: "processing",
    });

    // Probar también PONG síncrono cuando A está procesando en una corrida de prueba dedicada.
    workers.B!.emitResultFor(bAssign);
    await waitUntil(() => adapter.getSnapshot().status === "verified");

    const finalSnap = adapter.getSnapshot();
    expect(finalSnap.verification?.status).toBe("verified");
    expect(finalSnap.verification?.uniqueReturnedIds).toBe(1901);
    expect(finalSnap.verification?.computedRecordsHash).toBe(
      "8269a5bd1435b42dadc6f43ecd8bfb4429758ea0a39f1c303b0aa3065690c6be",
    );
    expect(finalSnap.verification?.computedAggregatesHash).toBe(
      "40d5dcc605758374278e28d3050195ee59d6c36d614a98d2c7b53a8608e6786e",
    );

    // Verificar explícitamente PONG síncrono en postMessage sobre Worker A.
    const syncAdapter = createCoordinatorAdapter((id) => {
      const mock = new LivenessMockWorker(id);
      mock.holdResultForChunk(0);
      mock.holdResultForChunk(1);
      mock.onPing = (ping, w) => {
        w.emitToCoordinator({
          runId: ping.runId,
          chunkId: ping.chunkId,
          workerId: ping.workerId,
          attemptToken: ping.attemptToken,
          type: "PONG",
          probeId: ping.probeId,
          phase: "processing",
        });
      };
      workers[id] = mock;
      return mock as unknown as Worker;
    });
    syncAdapter.start({
      selection: { label: "Sync PONG", isFullSnapshot: false, events: events.slice(0, 20), filterSummary: "20" },
      pythonReference: reference,
      chunkSize: 10,
      demoDelayMs: 0,
      pauseWorkerBFirstChunk: false,
    });
    const syncProbeId = syncAdapter.requestWorkerProbe("A");
    expect(syncProbeId).toBe(1);
    expect(syncAdapter.getSnapshot().workers.A.probe).toMatchObject({
      status: "answered",
      pendingProbeId: null,
      lastAnsweredProbeId: 1,
      lastReportedPhase: "processing",
    });

    adapter.dispose();
    syncAdapter.dispose();
  });

  it("rechaza PONG con identidad/canal/probeId inválidos, duplicados o tardíos sin alterar el ledger", async () => {
    const { events, reference } = await loadRealData();
    const subset = events.slice(0, 20);
    const workers: Partial<Record<WorkerId, LivenessMockWorker>> = {};

    const adapter = createCoordinatorAdapter((id) => {
      const mock = new LivenessMockWorker(id);
      mock.holdResultForChunk(0);
      mock.holdResultForChunk(1);
      workers[id] = mock;
      return mock as unknown as Worker;
    });

    adapter.start({
      selection: { label: "Validación PONG", isFullSnapshot: false, events: subset, filterSummary: "20" },
      pythonReference: reference,
      chunkSize: 10,
      demoDelayMs: 0,
      pauseWorkerBFirstChunk: false,
    });

    const assignA = workers.A!.received[0] as Extract<CoordinatorToWorker, { type: "ASSIGN" }>;
    const assignB = workers.B!.received[0] as Extract<CoordinatorToWorker, { type: "ASSIGN" }>;
    const identityA = {
      runId: assignA.runId,
      chunkId: assignA.chunkId,
      workerId: assignA.workerId,
      attemptToken: assignA.attemptToken,
    };
    const probeA = adapter.requestWorkerProbe("A")!;
    expect(probeA).toBe(1);

    const invalidPayloads: unknown[] = [
      { ...identityA, type: "PONG", probeId: probeA, phase: "processing", runId: "otro-run" },
      { ...identityA, type: "PONG", probeId: probeA, phase: "processing", chunkId: 99 },
      { ...identityA, type: "PONG", probeId: probeA, phase: "processing", attemptToken: 2 },
      { ...identityA, type: "PONG", probeId: probeA + 1, phase: "processing" },
      { ...identityA, type: "PONG", probeId: 0, phase: "processing" },
      { ...identityA, type: "PONG", probeId: -1, phase: "processing" },
      { ...identityA, type: "PONG", probeId: 1.5, phase: "processing" },
      { ...identityA, type: "PONG", probeId: 2 ** 53, phase: "processing" },
      { ...identityA, type: "PONG", probeId: probeA, phase: "idle" },
      { ...identityA, type: "PONG", probeId: probeA, phase: "processing", extra: 1 },
    ];
    for (const payload of invalidPayloads) {
      workers.A!.emitRaw(payload);
    }

    // Canal físico incorrecto: Worker B envía PONG con identidad de Worker A.
    workers.B!.emitRaw({ ...identityA, type: "PONG", probeId: probeA, phase: "processing" });

    // Ninguno de los PONG inválidos debe fallar la corrida, terminar Workers ni consumir la consulta pendiente de A.
    const midSnap = adapter.getSnapshot();
    expect(midSnap.status).toBe("running");
    expect(midSnap.discardedAttemptsCount).toBe(0);
    expect(midSnap.workers.A.state).toBe("busy");
    expect(midSnap.workers.A.probe.status).toBe("pending");
    expect(midSnap.workers.A.probe.rejectedCount).toBe(invalidPayloads.length);
    expect(midSnap.workers.B.probe.rejectedCount).toBe(1);

    // PONG válido resuelve la consulta pendiente de A y un duplicado posterior se rechaza.
    workers.A!.emitToCoordinator({ ...identityA, type: "PONG", probeId: probeA, phase: "processing" });
    workers.A!.emitToCoordinator({ ...identityA, type: "PONG", probeId: probeA, phase: "processing" });
    expect(adapter.getSnapshot().workers.A.probe.status).toBe("answered");
    expect(adapter.getSnapshot().workers.A.probe.rejectedCount).toBe(invalidPayloads.length + 1);

    // RESULT invalida una nueva consulta pendiente; PONG tardío tras RESULT se rechaza sin alterar commits.
    const lateProbe = adapter.requestWorkerProbe("A")!;
    expect(lateProbe).toBe(2);
    workers.A!.emitResultFor(assignA);
    expect(adapter.getSnapshot().workers.A.probe.status).toBe("answered");
    expect(adapter.getSnapshot().workers.A.probe.pendingProbeId).toBeNull();

    workers.A!.emitToCoordinator({ ...identityA, type: "PONG", probeId: lateProbe, phase: "processing" });
    expect(adapter.getSnapshot().logs.at(-1)?.kind).toBe("probe_rejected");
    expect(adapter.getSnapshot().workers.A.committedChunks).toBe(1);

    workers.B!.emitResultFor(assignB);
    await waitUntil(() => adapter.getSnapshot().status === "verified");
    expect(adapter.getSnapshot().verification?.status).toBe("verified");
    adapter.dispose();
  });

  it("ante error de envío de PING limpia la consulta, registra probe_send_failed y no termina el Worker", async () => {
    const { events, reference } = await loadRealData();
    const subset = events.slice(0, 20);
    const workers: Partial<Record<WorkerId, LivenessMockWorker>> = {};

    const adapter = createCoordinatorAdapter((id) => {
      const mock = new LivenessMockWorker(id);
      mock.holdResultForChunk(0);
      mock.holdResultForChunk(1);
      if (id === "A") {
        mock.onPing = () => {
          throw new Error("canal bloqueado al enviar PING");
        };
      }
      workers[id] = mock;
      return mock as unknown as Worker;
    });

    adapter.start({
      selection: { label: "Error PING", isFullSnapshot: false, events: subset, filterSummary: "20" },
      pythonReference: reference,
      chunkSize: 10,
      demoDelayMs: 0,
      pauseWorkerBFirstChunk: false,
    });

    const result = adapter.requestWorkerProbe("A");
    expect(result).toBeNull();
    const snap = adapter.getSnapshot();
    expect(snap.status).toBe("running");
    expect(snap.workers.A.state).toBe("busy");
    expect(snap.workers.A.errors).toBe(0);
    expect(snap.workers.A.probe.status).toBe("send_failed");
    expect(snap.workers.A.probe.pendingProbeId).toBeNull();
    expect(snap.logs.some((l) => l.kind === "probe_send_failed")).toBe(true);
    expect(workers.A!.terminated).toBe(false);

    // El lote sigue sano y concluye normalmente.
    workers.A!.emitResultFor(workers.A!.received[0] as Extract<CoordinatorToWorker, { type: "ASSIGN" }>);
    workers.B!.emitResultFor(workers.B!.received[0] as Extract<CoordinatorToWorker, { type: "ASSIGN" }>);
    await waitUntil(() => adapter.getSnapshot().status === "verified");
    expect(adapter.getSnapshot().verification?.status).toBe("verified");
    adapter.dispose();
  });

  it("invalida consultas pendientes por terminación, reinicio y reset conservando commits", async () => {
    const { events, reference } = await loadRealData();
    const subset = events.slice(0, 30);
    const allWorkers: LivenessMockWorker[] = [];

    const adapter = createCoordinatorAdapter((id) => {
      const mock = new LivenessMockWorker(id);
      if (allWorkers.length < 2) {
        mock.holdResultForChunk(1);
      }
      allWorkers.push(mock);
      return mock as unknown as Worker;
    });

    adapter.start({
      selection: { label: "Invalidación", isFullSnapshot: false, events: subset, filterSummary: "30" },
      pythonReference: reference,
      chunkSize: 10,
      demoDelayMs: 0,
      pauseWorkerBFirstChunk: true,
    });

    await waitUntil(() =>
      adapter.getSnapshot().chunks.some(
        (c) => c.state.status === "assigned" && c.state.assignment.workerId === "B" && c.state.phase === "paused",
      ),
    );
    await waitUntil(() => adapter.getSnapshot().workers.A.committedChunks >= 1);

    const probeB = adapter.requestWorkerProbe("B");
    expect(probeB).toBe(1);
    adapter.terminateWorker("B");
    expect(adapter.getSnapshot().workers.B.probe.pendingProbeId).toBeNull();
    expect(adapter.getSnapshot().workers.B.state).toBe("terminated");
    expect(adapter.getSnapshot().preservedCommitsAtFailure).toBeGreaterThanOrEqual(1);

    // Reiniciar con nueva generación limpia consultas y descarta PONGs del Worker anterior.
    const oldB = allWorkers[1];
    adapter.start({
      selection: { label: "Generación 2", isFullSnapshot: false, events: subset, filterSummary: "30" },
      pythonReference: reference,
      chunkSize: 15,
      demoDelayMs: 0,
      pauseWorkerBFirstChunk: false,
    });
    const assignOld = oldB.received.find((m) => m.type === "ASSIGN") as Extract<CoordinatorToWorker, { type: "ASSIGN" }>;
    oldB.emitToCoordinator({
      runId: assignOld.runId,
      chunkId: assignOld.chunkId,
      workerId: assignOld.workerId,
      attemptToken: assignOld.attemptToken,
      type: "PONG",
      probeId: probeB!,
      phase: "paused",
    });
    expect(adapter.getSnapshot().workers.B.probe.rejectedCount).toBe(0);

    await waitUntil(() => adapter.getSnapshot().status === "verified");
    adapter.reset();
    expect(adapter.getSnapshot().status).toBe("idle");
    expect(adapter.getSnapshot().workers.A.probe.pendingProbeId).toBeNull();
    adapter.dispose();
  });

  it.each(["resolve", "reject"] as const)(
    "H-03: verificación antigua diferida (%s) no altera la nueva generación tras reiniciar",
    async (action) => {
      const { events, reference } = await loadRealData();
      const subset = events.slice(0, 20);
      const workers: LivenessMockWorker[] = [];

      const deferred = Promise.withResolvers<ArrayBuffer>();
      let firstBytes: ArrayBuffer | undefined;
      const digestSpy = vi.spyOn(crypto.subtle, "digest");
      digestSpy.mockImplementationOnce(async (_alg, source) => {
        firstBytes = sha256Buffer(source);
        return deferred.promise;
      });
      digestSpy.mockImplementation(async (_alg, source) => sha256Buffer(source));

      const adapter = createCoordinatorAdapter((id) => {
        const mock = new LivenessMockWorker(id);
        workers.push(mock);
        return mock as unknown as Worker;
      });

      adapter.start({
        selection: { label: "Gen 1", isFullSnapshot: false, events: subset, filterSummary: "20" },
        pythonReference: reference,
        chunkSize: 10,
        demoDelayMs: 0,
        pauseWorkerBFirstChunk: false,
      });

      await waitUntil(() => adapter.getSnapshot().status === "verifying");
      const gen1RunId = adapter.getSnapshot().runId;

      // Reiniciar mientras la verificación de Gen 1 sigue pendiente y mantener Gen 2 en running.
      adapter.start({
        selection: { label: "Gen 2", isFullSnapshot: false, events: subset, filterSummary: "20" },
        pythonReference: reference,
        chunkSize: 10,
        demoDelayMs: 0,
        pauseWorkerBFirstChunk: true,
      });
      await waitUntil(() =>
        adapter.getSnapshot().chunks.some(
          (c) => c.state.status === "assigned" && c.state.assignment.workerId === "B" && c.state.phase === "paused",
        ),
      );
      const snapGen2Before = adapter.getSnapshot();
      expect(snapGen2Before.generation).toBe(2);
      expect(snapGen2Before.runId).not.toBe(gen1RunId);
      expect(snapGen2Before.status).toBe("running");

      if (action === "resolve") {
        deferred.resolve(firstBytes!);
      } else {
        deferred.reject(new Error("digest obsoleto"));
      }
      await setImmediate();

      const snapGen2After = adapter.getSnapshot();
      expect(snapGen2After.generation).toBe(2);
      expect(snapGen2After.runId).toBe(snapGen2Before.runId);
      expect(snapGen2After.status).toBe("running");
      expect(snapGen2After.verification).toBeNull();
      expect(snapGen2After.failureReason).toBeNull();

      // Reanudar B en Gen 2 y verificar que completa limpiamente.
      adapter.resumePausedWorker("B");
      await waitUntil(() => adapter.getSnapshot().status === "verified");
      expect(adapter.getSnapshot().generation).toBe(2);
      expect(adapter.getSnapshot().verification?.status).toBe("verified");
      adapter.dispose();
    },
  );

  it("H-03 + aislamiento de emit(): un suscriptor que lanza excepción no bloquea verifying ni a otros suscriptores", async () => {
    const { events, reference } = await loadRealData();
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const adapter = createCoordinatorAdapter((id) => new LivenessMockWorker(id) as unknown as Worker);

    const observedStatuses: LabRunSnapshot["status"][] = [];
    adapter.subscribe((snap) => {
      if (snap.status === "verifying") {
        throw new Error("Fallo simulado de UI durante verifying");
      }
    });
    adapter.subscribe(async (snap) => {
      if (snap.status === "verifying") throw new Error("Rechazo asíncrono durante verifying");
    });
    adapter.subscribe((snap) => {
      observedStatuses.push(snap.status);
    });

    adapter.start({
      selection: {
        label: "Catálogo completo",
        isFullSnapshot: true,
        events,
        filterSummary: "1.901 eventos",
      },
      pythonReference: reference,
      chunkSize: 250,
      demoDelayMs: 0,
      pauseWorkerBFirstChunk: false,
    });

    await waitUntil(() => adapter.getSnapshot().status === "verified");
    const finalSnap = adapter.getSnapshot();
    expect(finalSnap.status).toBe("verified");
    expect(finalSnap.verification?.status).toBe("verified");
    expect(finalSnap.verification?.computedRecordsHash).toBe(reference.integrity.recordsHash);
    expect(finalSnap.verification?.computedAggregatesHash).toBe(reference.integrity.aggregatesHash);
    expect(observedStatuses).toContain("verifying");
    expect(observedStatuses).toContain("verified");
    expect(consoleErrorSpy).toHaveBeenCalledTimes(2);
    adapter.dispose();
  });
});

it("H-03: una emisión reentrante de reset no entrega verifying antiguo a otro suscriptor", async () => {
  const { events, reference } = await loadRealData();
  const adapter = createCoordinatorAdapter((id) => new LivenessMockWorker(id) as unknown as Worker);
  const observations: [LabRunSnapshot, LabRunSnapshot][] = [];
  adapter.subscribe((snap) => {
    if (snap.status === "verifying") adapter.reset();
  });
  adapter.subscribe((snap) => observations.push([snap, adapter.getSnapshot()]));

  adapter.start({
    selection: { label: "Reentrada", isFullSnapshot: false, events: events.slice(0, 20), filterSummary: "20" },
    pythonReference: reference,
    chunkSize: 10,
    demoDelayMs: 0,
    pauseWorkerBFirstChunk: false,
  });

  await waitUntil(() => adapter.getSnapshot().status === "idle");
  expect(observations.at(-1)?.[0].status).toBe("idle");
  expect(observations.some(([published]) => published.status === "verifying")).toBe(false);
  expect(observations.every(([published, current]) => published === current)).toBe(true);
  adapter.dispose();
});

it("ignora entregas ya encoladas de canales cerrados durante verifying, reset y dispose", async () => {
  const { events, reference } = await loadRealData();
  const workers: LivenessMockWorker[] = [];
  const adapter = createCoordinatorAdapter((id) => {
    const worker = new LivenessMockWorker(id);
    worker.holdResultForChunk(id === "A" ? 0 : 1);
    workers.push(worker);
    return worker as unknown as Worker;
  });
  const config = {
    selection: { label: "Cierre", isFullSnapshot: false, events: events.slice(0, 20), filterSummary: "20" },
    pythonReference: reference, chunkSize: 10, demoDelayMs: 0, pauseWorkerBFirstChunk: false,
  };
  const pendingDigest = Promise.withResolvers<ArrayBuffer>();
  const digest = vi.spyOn(crypto.subtle, "digest")
    .mockImplementation(async (_alg, source) => sha256Buffer(source))
    .mockImplementationOnce(() => pendingDigest.promise);
  adapter.start(config);
  const assignA = workers[0].received.find((m) => m.type === "ASSIGN")!;
  const assignB = workers[1].received.find((m) => m.type === "ASSIGN")!;
  expect(adapter.requestWorkerProbe("B")).toBe(1);
  const deliverOld = workers[1].captureDelivery();
  const ping = workers[1].received.find((m) => m.type === "PING")!;
  const pong = { ...ping, type: "PONG", phase: "processing" };
  workers[0].emitResultFor(assignA);
  workers[1].emitResultFor(assignB);
  expect(digest).toHaveBeenCalled();
  const verifying = adapter.getSnapshot();
  expect(verifying.status).toBe("verifying");
  expect(verifying.workers.B.probe.pendingProbeId).toBeNull();
  deliverOld(pong);
  expect(adapter.getSnapshot()).toBe(verifying);

  adapter.reset();
  const idle = adapter.getSnapshot();
  deliverOld(pong);
  expect(adapter.getSnapshot()).toBe(idle);

  adapter.start(config);
  expect(adapter.requestWorkerProbe("B")).toBe(1);
  const deliverCurrent = workers[3].captureDelivery();
  const currentPing = workers[3].received.find((m) => m.type === "PING")!;
  const current = adapter.getSnapshot();
  deliverOld(pong);
  expect(adapter.getSnapshot()).toBe(current);
  adapter.dispose();
  const disposed = adapter.getSnapshot();
  expect(disposed.workers.B.probe.pendingProbeId).toBeNull();
  deliverCurrent({ ...currentPing, type: "PONG", phase: "processing" });
  pendingDigest.reject(new Error("digest de corrida cerrada"));
  await setImmediate();
  expect(adapter.getSnapshot()).toBe(disposed);
});

it("termina la instancia si falla el registro del canal y permite verificar con el superviviente", async () => {
  const { events, reference } = await loadRealData();
  const failed = new LivenessMockWorker("A");
  const survivor = new LivenessMockWorker("B");
  const register = failed.addEventListener.bind(failed);
  vi.spyOn(failed, "addEventListener").mockImplementation((type, listener) => {
    if (type === "messageerror") throw new Error("registro parcial");
    register(type, listener);
  });
  const remove = vi.spyOn(failed, "removeEventListener");
  const terminate = vi.spyOn(failed, "terminate");
  const adapter = createCoordinatorAdapter((id) => (id === "A" ? failed : survivor) as unknown as Worker);
  adapter.start({
    selection: { label: "Fallo de canal", isFullSnapshot: false, events: events.slice(0, 20), filterSummary: "20" },
    pythonReference: reference,
    chunkSize: 10,
    demoDelayMs: 0,
    pauseWorkerBFirstChunk: false,
  });
  expect(remove).toHaveBeenCalledWith("message", expect.any(Function));
  expect(terminate).toHaveBeenCalledTimes(1);
  expect(failed.received).toEqual([]);
  expect(adapter.requestWorkerProbe("A")).toBeNull();
  await waitUntil(() => adapter.getSnapshot().status === "verified");
  const snapshot = adapter.getSnapshot();
  expect(snapshot.verification).toMatchObject({ returnedTotal: 20, duplicateIds: [], missingIds: [] });
  expect(snapshot.logs.filter((entry) => entry.kind === "CHUNK_COMMIT")).toMatchObject([
    { chunkId: 0, workerId: "B", attemptToken: 1 },
    { chunkId: 1, workerId: "B", attemptToken: 1 },
  ]);
  adapter.dispose();
  expect(terminate).toHaveBeenCalledTimes(1);
});

async function setupRuntimeAudit(pauseWorkerBFirstChunk = false) {
  const { events, reference } = await loadRealData();
  const workers: LivenessMockWorker[] = [];
  const snapshots: LabRunSnapshot[] = [];
  const adapter = createCoordinatorAdapter((id) => {
    const worker = new LivenessMockWorker(id);
    worker.holdResultForChunk(0);
    worker.holdResultForChunk(1);
    workers.push(worker);
    return worker as unknown as Worker;
  });
  adapter.subscribe((snapshot) => snapshots.push(snapshot));
  const config = {
    selection: { label: "Auditoría del runtime", isFullSnapshot: false, events: events.slice(0, 20), filterSummary: "20" },
    pythonReference: reference,
    chunkSize: 10,
    demoDelayMs: 0,
    pauseWorkerBFirstChunk,
  };
  return { adapter, config, workers, snapshots };
}

function initialAssign(worker: LivenessMockWorker) {
  return worker.received.find((msg) => msg.type === "ASSIGN")!;
}

it.each([3, 0, 1.5, Number.MAX_SAFE_INTEGER + 1])(
  "D.2 · rechaza el token fuera de rango %s antes de despachar",
  async (token) => {
    const { adapter, config, workers } = await setupRuntimeAudit();
    const retire = transitions.retireWorker;
    vi.spyOn(transitions, "retireWorker").mockImplementation((ledger, id) => {
      const outcome = retire(ledger, id);
      ledger.chunks.set(0, { status: "queued", lastToken: token - 1 });
      return outcome;
    });
    adapter.start(config);
    adapter.terminateWorker("A");
    workers[1].emitResultFor(initialAssign(workers[1]));
    const rejected = adapter.getSnapshot();
    expect(rejected.status).toBe("failed");
    expect(rejected.failureReason).toContain("Token de intento inválido");
    expect(workers[1].received.filter((msg) => msg.type === "ASSIGN")).toHaveLength(1);
    expect(rejected.workers.B.committedChunks).toBe(1);
    expect(rejected.chunks[0].state.status).toBe("failed");
    adapter.dispose();
  },
);

it.each(["verifying", "verified", "failed", "reset", "replaced"] as const)(
  "D.2 · un callback obsoleto no publica en %s",
  async (phase) => {
    const { adapter, config, workers, snapshots } = await setupRuntimeAudit();
    const handlers: ((payload: unknown) => void)[] = [];
    const bind = channelModule.bindChannel;
    vi.spyOn(channelModule, "bindChannel").mockImplementation((worker, receive, lose) => {
      // Invocar el callback interno simula una entrega posterior al cierre del canal.
      handlers.push(receive);
      return bind(worker, receive, lose);
    });
    adapter.start(config);
    const assignment = initialAssign(workers[0]);
    switch (phase) {
      case "verifying":
      case "verified":
        workers[0].emitResultFor(assignment);
        workers[1].emitResultFor(initialAssign(workers[1]));
        if (phase === "verified") await waitUntil(() => adapter.getSnapshot().status === "verified");
        break;
      case "failed":
        adapter.terminateWorker("A");
        adapter.terminateWorker("B");
        break;
      case "reset":
        adapter.reset();
        break;
      case "replaced":
        adapter.start(config);
        break;
    }
    const before = adapter.getSnapshot();
    expect(before.status).toBe(phase === "reset" ? "idle" : phase === "replaced" ? "running" : phase);
    const emissions = snapshots.length;
    handlers[0]({ type: "RESULT", runId: assignment.runId, chunkId: 0, workerId: "A", attemptToken: 1 });
    expect(adapter.getSnapshot()).toBe(before);
    expect(adapter.getSnapshot().discardedAttemptsCount).toBe(0);
    expect(snapshots).toHaveLength(emissions);
    adapter.dispose();
  },
);

it.each(["assign-a", "assign-b", "assign-both", "resume-b"] as const)(
  "D.2 · un fallo de envío en %s publica una sola vez y conserva recuperación",
  async (path) => {
    const setup = await setupRuntimeAudit(path === "resume-b");
    const originalPost = LivenessMockWorker.prototype.postMessage;
    vi.spyOn(LivenessMockWorker.prototype, "postMessage").mockImplementation(function (
      this: LivenessMockWorker,
      message,
    ) {
      const reject = path === "resume-b"
        ? this.id === "B" && message.type === "RESUME"
        : message.type === "ASSIGN" && (path === "assign-both" || path === `assign-${this.id.toLowerCase()}`);
      if (reject) throw new Error("envío rechazado por la prueba");
      originalPost.call(this, message);
    });

    const { adapter, config, workers, snapshots } = setup;
    adapter.start(config);
    if (path === "resume-b") {
      await waitUntil(() => adapter.getSnapshot().chunks[1].state.status === "assigned" &&
        adapter.getSnapshot().logs.some((log) => log.kind === "WORKER_CHECKPOINT"));
      snapshots.length = 0;
      adapter.resumePausedWorker("B");
    }
    expect(snapshots).toHaveLength(1);
    expect(adapter.getSnapshot().logs.some((log) => log.kind === "WORKER_ERROR")).toBe(true);
    if (path === "assign-both") {
      expect(adapter.getSnapshot().status).toBe("failed");
      expect(workers.every((worker) => worker.terminated)).toBe(true);
    } else {
      const survivor = workers[path === "assign-a" ? 1 : 0];
      const first = initialAssign(survivor);
      expect(first.attemptToken).toBe(path === "assign-a" ? 2 : 1);
      survivor.emitResultFor(first);
      const second = survivor.received.filter((msg) => msg.type === "ASSIGN")[1]!;
      expect(second.attemptToken).toBe(path === "assign-a" ? 1 : 2);
      survivor.emitResultFor(second);
      await waitUntil(() => adapter.getSnapshot().status === "verified");
      expect(adapter.getSnapshot().verification).toMatchObject({ uniqueReturnedIds: 20, duplicateIds: [], missingIds: [] });
    }
    adapter.dispose();
  },
);
