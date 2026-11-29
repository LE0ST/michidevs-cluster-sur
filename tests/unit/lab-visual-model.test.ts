import { describe, expect, it } from "vitest";
import type { ChunkSnapshot, LabRunSnapshot, WorkerRuntimeStats } from "../../src/types/app";
import { computeAggregates } from "../../src/domain/canonical";
import {
  deriveChunkVisualCell,
  deriveLabVisualStage,
  deriveRecoveryNarrative,
  deriveWorkerVisualNode,
} from "../../src/domain/labVisualModel";

const EMPTY_AGGREGATES = computeAggregates([]);

function makeWorker(id: "A" | "B", overrides: Partial<WorkerRuntimeStats> = {}): WorkerRuntimeStats {
  return {
    id,
    state: "idle",
    currentChunkId: null,
    currentAttemptToken: null,
    assignedChunks: 0,
    committedChunks: 0,
    processedRecords: 0,
    activeTimeMs: 0,
    errors: 0,
    probe: {
      status: "idle",
      pendingProbeId: null,
      lastProbeId: null,
      lastAnsweredProbeId: null,
      lastReportedPhase: null,
      lastAnsweredAtUtc: null,
      lastError: null,
      rejectedCount: 0,
    },
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<LabRunSnapshot> = {}): LabRunSnapshot {
  return {
    runId: "run-test",
    generation: 1,
    status: "idle",
    datasetLabel: "Catálogo completo",
    isFullSnapshot: true,
    totalEvents: 1901,
    chunkSize: 120,
    demoDelayMs: 360,
    startedAtUtc: null,
    finishedAtUtc: null,
    recoveryTimeMs: null,
    workers: {
      A: makeWorker("A"),
      B: makeWorker("B"),
    },
    chunks: [],
    preservedCommitsAtFailure: 0,
    reassignedChunksCount: 0,
    discardedAttemptsCount: 0,
    verification: null,
    failureReason: null,
    logs: [],
    ...overrides,
  };
}

function makeChunk(chunkId: number, state: ChunkSnapshot["state"], reassigned = false, attempts = 1): ChunkSnapshot {
  return {
    chunkId,
    recordCount: 120,
    state,
    attempts,
    reassigned,
  };
}

describe("labVisualModel — Adaptador visual puro sobre estados reales del coordinador", () => {
  it("mapea el estado inicial idle sin inventar recuperación ni métricas", () => {
    const snap = makeSnapshot();
    const stage = deriveLabVisualStage(snap);
    expect(stage.stage).toBe("idle");
    expect(stage.activeStep).toBe(1);
    expect(stage.hasRecoveryEvent).toBe(false);
    expect(deriveRecoveryNarrative(snap)).toBeNull();

    const wA = deriveWorkerVisualNode(snap.workers.A, snap);
    const wB = deriveWorkerVisualNode(snap.workers.B, snap);
    expect(wA.humanLabel).toBe("Preparado");
    expect(wB.displayStatus).toBe("DESOCUPADO");
  });

  it("detecta checkpoint de Worker B y distingue lotes normales vs recuperados", () => {
    const chunkA = makeChunk(0, {
      status: "committed",
      assignment: { runId: "run-test", workerId: "A", chunkId: 0, attemptToken: 1 },
      result: {
        records: [],
        aggregates: EMPTY_AGGREGATES,
      },
    });
    const chunkB = makeChunk(1, {
      status: "assigned",
      phase: "paused",
      pauseRequested: true,
      checkpointConsumed: true,
      assignment: { runId: "run-test", workerId: "B", chunkId: 1, attemptToken: 1 },
    });

    const snap = makeSnapshot({
      status: "running",
      workers: {
        A: makeWorker("A", { state: "busy", currentChunkId: 2, currentAttemptToken: 1, committedChunks: 1 }),
        B: makeWorker("B", { state: "busy", currentChunkId: 1, currentAttemptToken: 1 }),
      },
      chunks: [chunkA, chunkB],
    });

    expect(deriveLabVisualStage(snap).stage).toBe("paused_checkpoint");
    expect(deriveWorkerVisualNode(snap.workers.B, snap)).toMatchObject({
      tone: "paused",
      displayStatus: "PAUSADO (CHECKPOINT)",
      humanLabel: "Pausado",
    });

    const cellA = deriveChunkVisualCell(chunkA);
    const cellB = deriveChunkVisualCell(chunkB);
    expect(cellA.isRecovered).toBe(false);
    expect(cellA.shortLabel).toBe("Confirmado");
    expect(cellB.shortLabel).toBe("Pausado");
  });

  it("conserva la narrativa persistente de recuperación incluso después de verificar rápidamente", () => {
    const recoveredChunk = makeChunk(
      1,
      {
        status: "committed",
        assignment: { runId: "run-test", workerId: "A", chunkId: 1, attemptToken: 2 },
        result: {
          records: [],
          aggregates: EMPTY_AGGREGATES,
        },
      },
      true,
      2,
    );

    const normalChunk = makeChunk(
      0,
      {
        status: "committed",
        assignment: { runId: "run-test", workerId: "A", chunkId: 0, attemptToken: 1 },
        result: {
          records: [],
          aggregates: EMPTY_AGGREGATES,
        },
      },
      false,
      1,
    );

    const snap = makeSnapshot({
      status: "verified",
      preservedCommitsAtFailure: 1,
      reassignedChunksCount: 1,
      workers: {
        A: makeWorker("A", { state: "idle", committedChunks: 2, assignedChunks: 2 }),
        B: makeWorker("B", { state: "terminated" }),
      },
      chunks: [normalChunk, recoveredChunk],
      logs: [
        { seq: 1, timestampUtc: "2026-11-29T00:00:00Z", elapsedMs: 100, kind: "WORKER_TERMINATE", workerId: "B", message: "B terminate" },
        { seq: 2, timestampUtc: "2026-11-29T00:00:00Z", elapsedMs: 101, kind: "CHUNK_REQUEUE", chunkId: 1, attemptToken: 1, message: "requeue #1" },
        { seq: 3, timestampUtc: "2026-11-29T00:00:00Z", elapsedMs: 102, kind: "CHUNK_ASSIGN", workerId: "A", chunkId: 1, attemptToken: 2, message: "token #2" },
      ],
    });

    const stage = deriveLabVisualStage(snap);
    expect(stage).toMatchObject({ stage: "verified", activeStep: 4, hasRecoveryEvent: true });

    const narrative = deriveRecoveryNarrative(snap);
    expect(narrative).not.toBeNull();
    expect(narrative!.terminatedWorkers).toEqual(["B"]);
    expect(narrative!.reassignedChunkIds).toEqual([1]);
    expect(narrative!.survivorWorkerId).toBe("A");
    expect(narrative!.maxObservedToken).toBe(2);
    expect(narrative!.citizenExplanation).toContain("Worker B");
    expect(narrative!.tokenExplanation).toContain("token #2");

    expect(deriveChunkVisualCell(recoveredChunk)).toMatchObject({
      isRecovered: true,
      shortLabel: "Recuperado",
      token: 2,
      attempts: 2,
    });
    expect(deriveChunkVisualCell(normalChunk).isRecovered).toBe(false);
    expect(deriveWorkerVisualNode(snap.workers.A, snap).humanLabel).toBe("Completado");
    expect(deriveWorkerVisualNode(snap.workers.B, snap).humanLabel).toBe("Terminado");
  });

  it("no confunde el cierre limpio del pool al verificar sin fallo con recuperación ni terminación abrupta", () => {
    const cleanSnap = makeSnapshot({
      status: "verified",
      workers: {
        A: makeWorker("A", { state: "terminated", committedChunks: 8, assignedChunks: 8 }),
        B: makeWorker("B", { state: "terminated", committedChunks: 8, assignedChunks: 8 }),
      },
      chunks: [],
      logs: [],
    });
    expect(deriveRecoveryNarrative(cleanSnap)).toBeNull();
    expect(deriveLabVisualStage(cleanSnap).hasRecoveryEvent).toBe(false);
    expect(deriveWorkerVisualNode(cleanSnap.workers.A, cleanSnap)).toMatchObject({
      tone: "completed",
      humanLabel: "Completado",
      displayStatus: "COMPLETADO",
    });
    expect(deriveWorkerVisualNode(cleanSnap.workers.B, cleanSnap)).toMatchObject({
      tone: "completed",
      humanLabel: "Completado",
      displayStatus: "COMPLETADO",
    });
  });

  it("maneja estado de error cuando todos los Workers son terminados", () => {
    const failedChunk = makeChunk(0, { status: "failed", lastToken: 1, reason: "Ambos Workers desconectados" });
    const snap = makeSnapshot({
      status: "failed",
      failureReason: "Ambos Workers terminaron",
      workers: {
        A: makeWorker("A", { state: "terminated" }),
        B: makeWorker("B", { state: "terminated" }),
      },
      chunks: [failedChunk],
    });

    expect(deriveLabVisualStage(snap).stage).toBe("failed");
    const narrative = deriveRecoveryNarrative(snap);
    expect(narrative?.terminatedWorkers).toEqual(["A", "B"]);
    expect(narrative?.survivorWorkerId).toBeNull();
    expect(deriveChunkVisualCell(failedChunk)).toMatchObject({
      rawStatus: "ERROR",
      shortLabel: "Fallido",
      isRecovered: false,
    });
  });

  it("maneja caída de Worker A recuperada por Worker B, lote ASIGNADO reasignado y reinicio limpio sin arrastre", () => {
    const reassignedChunk = makeChunk(
      0,
      {
        status: "assigned",
        phase: "awaiting_checkpoint",
        pauseRequested: true,
        checkpointConsumed: false,
        assignment: { runId: "run-test", workerId: "B", chunkId: 0, attemptToken: 2 },
      },
      true,
      2,
    );

    const activeRecovery = makeSnapshot({
      status: "running",
      preservedCommitsAtFailure: 0,
      reassignedChunksCount: 1,
      workers: {
        A: makeWorker("A", { state: "terminated" }),
        B: makeWorker("B", { state: "busy", currentChunkId: 0, currentAttemptToken: 2 }),
      },
      chunks: [reassignedChunk],
      logs: [
        { seq: 1, timestampUtc: "2026-11-29T00:00:00Z", elapsedMs: 50, kind: "WORKER_TERMINATE", workerId: "A", message: "A terminate" },
        { seq: 2, timestampUtc: "2026-11-29T00:00:00Z", elapsedMs: 51, kind: "CHUNK_REQUEUE", chunkId: 0, attemptToken: 1, message: "requeue #0" },
        { seq: 3, timestampUtc: "2026-11-29T00:00:00Z", elapsedMs: 52, kind: "CHUNK_ASSIGN", workerId: "B", chunkId: 0, attemptToken: 2, message: "assign #0 to B" },
      ],
    });

    expect(deriveLabVisualStage(activeRecovery)).toMatchObject({
      stage: "recovering",
      activeStep: 3,
      hasRecoveryEvent: true,
    });
    expect(deriveRecoveryNarrative(activeRecovery)).toMatchObject({
      terminatedWorkers: ["A"],
      survivorWorkerId: "B",
      reassignedChunkIds: [0],
      maxObservedToken: 2,
    });
    expect(deriveWorkerVisualNode(activeRecovery.workers.A, activeRecovery).tone).toBe("terminated");
    expect(deriveWorkerVisualNode(activeRecovery.workers.B, activeRecovery).tone).toBe("recovering");
    expect(deriveChunkVisualCell(reassignedChunk)).toMatchObject({
      rawStatus: "ASIGNADO",
      shortLabel: "Reasignado",
      icon: "↻",
      tone: "reassigned",
      isActiveReassign: true,
    });

    // Simular reinicio limpio: no debe quedar narrativa ni rastro de recuperación previa.
    const resetSnap = makeSnapshot({ status: "idle", chunkSize: 80 });
    expect(deriveLabVisualStage(resetSnap)).toMatchObject({ stage: "idle", hasRecoveryEvent: false });
    expect(deriveRecoveryNarrative(resetSnap)).toBeNull();
  });
});
