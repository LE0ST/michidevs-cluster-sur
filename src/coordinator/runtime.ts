import type { ReferenceV1, SeismicEvent } from "../domain/catalog";
import type {
  Assignment,
  ChunkResult,
  CoordinatorToWorker,
  WorkerId,
  WorkerToCoordinator,
} from "../workers/protocol";
import type { ChunkState, RunState, WorkerState } from "./state";
import type {
  AuditEventKind,
  AuditLogEntry,
  ChunkSnapshot,
  CoordinatorAdapter,
  LabRunConfig,
  LabRunSnapshot,
  VerificationReport,
  WorkerRuntimeStats,
} from "../types/app";
import { advancePhase, initialPhase, retireWorker, verifyCommittedRun, type Ledger, type RunSlot } from "./transitions";
import { bindChannel } from "../workers/channel";
import { readAssignment } from "../workers/envelope";
import { assertReturnedRecords } from "../domain/returned-records";
import { validateAggregates } from "../domain/validators";
import {
  buildClientReference,
  computeAggregates,
  mergeAggregates,
  verifyRunOutput,
} from "../domain/canonical";

interface BoundWorker {
  readonly worker: Worker;
  readonly channel: ReturnType<typeof bindChannel>;
}

interface ChunkMeta {
  readonly chunkId: number;
  readonly events: readonly SeismicEvent[];
  readonly originalsById: ReadonlyMap<string, SeismicEvent>;
  attempts: number;
  reassigned: boolean;
}

export type WorkerFactory = (workerId: WorkerId) => Worker;

export function createBrowserSeismicWorker(): Worker {
  return new Worker(new URL("../workers/seismic.worker.ts", import.meta.url), {
    type: "module",
  });
}

function createIdleWorkerStats(id: WorkerId): WorkerRuntimeStats {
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
  };
}

function createInitialSnapshot(): LabRunSnapshot {
  return {
    runId: "idle",
    generation: 0,
    status: "idle",
    datasetLabel: "Catálogo completo auditado",
    isFullSnapshot: true,
    totalEvents: 0,
    chunkSize: 120,
    demoDelayMs: 280,
    startedAtUtc: null,
    finishedAtUtc: null,
    recoveryTimeMs: null,
    workers: {
      A: createIdleWorkerStats("A"),
      B: createIdleWorkerStats("B"),
    },
    chunks: [],
    preservedCommitsAtFailure: 0,
    reassignedChunksCount: 0,
    discardedAttemptsCount: 0,
    verification: null,
    failureReason: null,
    logs: [],
  };
}

function aggregatesMatch(a: ReturnType<typeof computeAggregates>, b: ReturnType<typeof computeAggregates>): boolean {
  if (a.totalEvents !== b.totalEvents) return false;
  for (const bin of ["4.5-4.9", "5.0-5.9", "6.0-6.9", "7.0-7.9", "8.0+"] as const) {
    if (a.magnitudeCounts[bin] !== b.magnitudeCounts[bin]) return false;
  }
  for (const bin of ["shallow", "intermediate", "deep"] as const) {
    if (a.depthCounts[bin] !== b.depthCounts[bin]) return false;
  }
  const aMonths = Object.keys(a.monthlyCounts);
  const bMonths = Object.keys(b.monthlyCounts);
  if (aMonths.length !== bMonths.length) return false;
  for (const m of aMonths) {
    if (a.monthlyCounts[m] !== b.monthlyCounts[m]) return false;
  }
  return true;
}

export function createCoordinatorAdapter(
  workerFactory: WorkerFactory = createBrowserSeismicWorker,
): CoordinatorAdapter {
  const listeners = new Set<(snapshot: LabRunSnapshot) => void>();

  let generation = 0;
  let runSlot: RunSlot = { runId: "idle", generation: 0, status: "loading" };
  let isIdle = true;

  let activeConfig: LabRunConfig | null = null;
  let ledger: Ledger = {
    workers: { A: "idle", B: "idle" },
    chunks: new Map<number, ChunkState>(),
  };
  let chunkOrder: number[] = [];
  let chunkMeta = new Map<number, ChunkMeta>();
  let plannedIds: string[] = [];

  const bindings: Record<WorkerId, BoundWorker | null> = { A: null, B: null };
  const autoResumeTimers: Record<WorkerId, ReturnType<typeof setTimeout> | null> = { A: null, B: null };
  const activeStartMs: Record<WorkerId, number | null> = { A: null, B: null };

  let workerMetrics: Record<WorkerId, {
    assignedChunks: number;
    committedChunks: number;
    processedRecords: number;
    activeTimeMs: number;
    errors: number;
  }> = {
    A: { assignedChunks: 0, committedChunks: 0, processedRecords: 0, activeTimeMs: 0, errors: 0 },
    B: { assignedChunks: 0, committedChunks: 0, processedRecords: 0, activeTimeMs: 0, errors: 0 },
  };

  let runStartPerfMs = 0;
  let startedAtUtc: string | null = null;
  let finishedAtUtc: string | null = null;
  let failurePerfMs: number | null = null;
  let recoveryTimeMs: number | null = null;
  let preservedCommitsAtFailure = 0;
  let reassignedChunksCount = 0;
  let discardedAttemptsCount = 0;
  let manualPauseTriggeredForB = false;
  let manualPausedWorker: WorkerId | null = null;
  let verification: VerificationReport | null = null;
  let logs: AuditLogEntry[] = [];
  let cachedSnapshot: LabRunSnapshot = createInitialSnapshot();

  function addLog(
    kind: AuditEventKind,
    message: string,
    extra?: { workerId?: WorkerId; chunkId?: number; attemptToken?: number },
  ): void {
    const entry: AuditLogEntry = {
      seq: logs.length + 1,
      timestampUtc: new Date().toISOString(),
      elapsedMs: runStartPerfMs > 0 ? Math.max(0, Math.round(performance.now() - runStartPerfMs)) : 0,
      kind,
      ...extra,
      message,
    };
    logs = [...logs, entry];
  }

  function clearTimer(workerId: WorkerId): void {
    const timer = autoResumeTimers[workerId];
    if (timer !== null) {
      clearTimeout(timer);
      autoResumeTimers[workerId] = null;
    }
  }

  function closeAllWorkers(): void {
    for (const id of ["A", "B"] as const) {
      clearTimer(id);
      const bound = bindings[id];
      if (bound) {
        bindings[id] = null;
        bound.channel.close();
      }
      if (activeStartMs[id] !== null) {
        workerMetrics[id].activeTimeMs += Math.round(performance.now() - activeStartMs[id]!);
        activeStartMs[id] = null;
      }
      if (ledger.workers[id] !== "terminated") {
        ledger.workers[id] = "terminated";
      }
    }
    manualPausedWorker = null;
  }

  function findAssignedChunkForWorker(workerId: WorkerId): { chunkId: number; attemptToken: number } | null {
    for (const [chunkId, state] of ledger.chunks) {
      if (state.status === "assigned" && state.assignment.workerId === workerId) {
        return { chunkId, attemptToken: state.assignment.attemptToken };
      }
    }
    return null;
  }

  function buildSnapshot(): LabRunSnapshot {
    if (isIdle || !activeConfig) {
      return createInitialSnapshot();
    }

    const buildWorkerStats = (id: WorkerId): WorkerRuntimeStats => {
      const assigned = findAssignedChunkForWorker(id);
      const metrics = workerMetrics[id];
      return {
        id,
        state: ledger.workers[id],
        currentChunkId: assigned ? assigned.chunkId : null,
        currentAttemptToken: assigned ? assigned.attemptToken : null,
        assignedChunks: metrics.assignedChunks,
        committedChunks: metrics.committedChunks,
        processedRecords: metrics.processedRecords,
        activeTimeMs: metrics.activeTimeMs,
        errors: metrics.errors,
      };
    };

    const chunks: ChunkSnapshot[] = chunkOrder.map((chunkId) => {
      const meta = chunkMeta.get(chunkId)!;
      const state = ledger.chunks.get(chunkId)!;
      return {
        chunkId,
        recordCount: meta.events.length,
        state,
        attempts: meta.attempts,
        reassigned: meta.reassigned,
      };
    });

    return {
      runId: runSlot.runId,
      generation: runSlot.generation,
      status: runSlot.status,
      datasetLabel: activeConfig.selection.label,
      isFullSnapshot: activeConfig.selection.isFullSnapshot,
      totalEvents: activeConfig.selection.events.length,
      chunkSize: activeConfig.chunkSize,
      demoDelayMs: activeConfig.demoDelayMs,
      startedAtUtc,
      finishedAtUtc,
      recoveryTimeMs,
      workers: {
        A: buildWorkerStats("A"),
        B: buildWorkerStats("B"),
      },
      chunks,
      preservedCommitsAtFailure,
      reassignedChunksCount,
      discardedAttemptsCount,
      verification,
      failureReason: runSlot.failure ?? null,
      logs,
    };
  }

  function emit(): void {
    cachedSnapshot = buildSnapshot();
    for (const listener of listeners) {
      listener(cachedSnapshot);
    }
  }

  function failRun(reason: string): void {
    if (runSlot.status === "failed" || runSlot.status === "verified") return;
    runSlot.failure = reason;
    runSlot.status = "failed";
    finishedAtUtc = new Date().toISOString();
    closeAllWorkers();
    addLog("RUN_FAILED", reason);
    emit();
  }

  function postToWorker(workerId: WorkerId, message: CoordinatorToWorker): void {
    const bound = bindings[workerId];
    if (!bound) return;
    try {
      bound.worker.postMessage(message);
    } catch (error) {
      addLog("WORKER_ERROR", `Error de envío hacia Worker ${workerId}: ${String(error)}`, {
        workerId,
        chunkId: message.chunkId,
        attemptToken: message.attemptToken,
      });
      workerMetrics[workerId].errors += 1;
      bound.channel.terminate();
    }
  }

  function nextQueuedChunkId(): number | null {
    // Priorizar lotes reasignados (lastToken > 0) al frente de la cola.
    let firstFresh: number | null = null;
    for (const chunkId of chunkOrder) {
      const st = ledger.chunks.get(chunkId);
      if (st?.status === "queued") {
        if (st.lastToken > 0) return chunkId;
        if (firstFresh === null) firstFresh = chunkId;
      }
    }
    return firstFresh;
  }

  function dispatchAvailable(): void {
    if (runSlot.status !== "running" || !activeConfig) return;

    for (const workerId of ["A", "B"] as const) {
      if (ledger.workers[workerId] !== "idle" || !bindings[workerId]) continue;
      const chunkId = nextQueuedChunkId();
      if (chunkId === null) break;

      const currentState = ledger.chunks.get(chunkId);
      if (!currentState || currentState.status !== "queued") continue;

      const meta = chunkMeta.get(chunkId)!;
      const attemptToken = currentState.lastToken + 1;
      const shouldManualPause =
        workerId === "B" && activeConfig.pauseWorkerBFirstChunk && !manualPauseTriggeredForB;
      const pauseAfterFirst = shouldManualPause || activeConfig.demoDelayMs > 0;
      if (shouldManualPause) {
        manualPauseTriggeredForB = true;
      }

      const assignment: Assignment = {
        runId: runSlot.runId,
        chunkId,
        workerId,
        attemptToken,
      };

      // Incrementar intentos y registrar dueño ANTES del postMessage.
      meta.attempts += 1;
      if (attemptToken > 1) {
        meta.reassigned = true;
      }

      ledger.workers[workerId] = "busy";
      activeStartMs[workerId] = performance.now();
      workerMetrics[workerId].assignedChunks += 1;
      ledger.chunks.set(chunkId, {
        status: "assigned",
        assignment,
        ...initialPhase(pauseAfterFirst),
      });

      addLog(
        "CHUNK_ASSIGN",
        `Lote #${chunkId} (${meta.events.length} eventos) asignado a Worker ${workerId} (token #${attemptToken}${attemptToken > 1 ? " · reasignación" : ""}).`,
        { workerId, chunkId, attemptToken },
      );

      postToWorker(workerId, {
        ...assignment,
        type: "ASSIGN",
        events: meta.events,
        pauseAfterFirst,
      });
    }
    emit();
  }

  function triggerVerification(): void {
    if (runSlot.status !== "running" || !activeConfig) return;
    const config = activeConfig;
    const expectedRunId = runSlot.runId;
    const expectedGen = runSlot.generation;

    void verifyCommittedRun(
      () => runSlot,
      () => {
        addLog("VERIFY_START", "Todos los lotes confirmados. Cerrando workers e iniciando verificación criptográfica.");
        closeAllWorkers();
        emit();
      },
      async () => {
        const committedResults: ChunkResult[] = [];
        for (const chunkId of chunkOrder) {
          const st = ledger.chunks.get(chunkId);
          if (!st || st.status !== "committed") {
            throw new Error(`Lote #${chunkId} no confirmado al iniciar verificación`);
          }
          committedResults.push(st.result);
        }

        const returnedRecords = committedResults.flatMap((r) => r.records);
        const mergedAggregates = mergeAggregates(committedResults.map((r) => r.aggregates));

        const expectedRef: ReferenceV1 = config.selection.isFullSnapshot
          ? config.pythonReference
          : await buildClientReference(config.selection.events);

        const report = await verifyRunOutput({
          plannedIds,
          returnedRecords,
          mergedAggregates,
          expectedReference: expectedRef,
          referenceSource: config.selection.isFullSnapshot ? "python-snapshot" : "sequential-subset",
        });

        // Verificar que la corrida siga vigente antes de escribir resultado.
        if (runSlot.runId !== expectedRunId || runSlot.generation !== expectedGen || runSlot.status !== "verifying") {
          return;
        }

        verification = report;
        finishedAtUtc = new Date().toISOString();
        if (failurePerfMs !== null && recoveryTimeMs === null) {
          recoveryTimeMs = Math.max(1, Math.round(performance.now() - failurePerfMs));
        }

        addLog(
          "VERIFY_RESULT",
          report.status === "verified"
            ? `Verificación EXITOSA (${report.referenceSource}): ${report.returnedTotal}/${report.expectedTotal} registros, 0 perdidos, 0 duplicados, SHA-256 coincidente.`
            : `Verificación con estado ${report.status.toUpperCase()}: ${report.mismatches.length} discrepancia(s).`,
        );

        if (report.status === "unverified") {
          const detail = report.mismatches
            .slice(0, 3)
            .map((m) => `${m.field} (esperado ${m.expected}, obtenido ${m.actual})`)
            .join("; ");
          throw new Error(`Discrepancia en verificación científica: ${detail || "cobertura incompleta"}`);
        }
        if (report.status === "partial") {
          throw new Error("Verificación parcial: SHA-256 no disponible en este contexto del navegador");
        }
      },
    ).then(() => {
      if (runSlot.runId === expectedRunId && runSlot.generation === expectedGen) {
        if (finishedAtUtc === null) {
          finishedAtUtc = new Date().toISOString();
        }
        emit();
      }
    });
  }

  function handleWorkerLoss(
    workerId: WorkerId,
    expectedRunId: string,
    expectedGen: number,
    reason: "terminate" | "error" | "messageerror",
  ): void {
    if (runSlot.runId !== expectedRunId || runSlot.generation !== expectedGen || runSlot.status !== "running") {
      return;
    }

    clearTimer(workerId);
    bindings[workerId] = null;
    if (manualPausedWorker === workerId) {
      manualPausedWorker = null;
    }
    if (activeStartMs[workerId] !== null) {
      workerMetrics[workerId].activeTimeMs += Math.round(performance.now() - activeStartMs[workerId]!);
      activeStartMs[workerId] = null;
    }

    const assignedBefore = findAssignedChunkForWorker(workerId);
    const committedNow = Array.from(ledger.chunks.values()).filter((c) => c.status === "committed").length;
    if (failurePerfMs === null) {
      failurePerfMs = performance.now();
      preservedCommitsAtFailure = committedNow;
    }

    if (reason === "terminate") {
      addLog(
        "WORKER_TERMINATE",
        `Worker ${workerId} terminado físicamente con worker.terminate(). Lotes confirmados conservados: ${committedNow}.`,
        {
          workerId,
          chunkId: assignedBefore?.chunkId,
          attemptToken: assignedBefore?.attemptToken,
        },
      );
    } else {
      workerMetrics[workerId].errors += 1;
      addLog("WORKER_ERROR", `Fallo del canal (${reason}) en Worker ${workerId}. Instancia retirada.`, {
        workerId,
        chunkId: assignedBefore?.chunkId,
        attemptToken: assignedBefore?.attemptToken,
      });
    }

    const outcome = retireWorker(ledger, workerId);

    if (assignedBefore) {
      const updated = ledger.chunks.get(assignedBefore.chunkId);
      if (updated?.status === "queued") {
        reassignedChunksCount += 1;
        addLog(
          "CHUNK_REQUEUE",
          `Lote #${assignedBefore.chunkId} (token #${assignedBefore.attemptToken} invalidado) devuelto al frente de la cola para el trabajador superviviente.`,
          {
            workerId,
            chunkId: assignedBefore.chunkId,
            attemptToken: assignedBefore.attemptToken,
          },
        );
      }
    }

    if (outcome === "verify") {
      triggerVerification();
      return;
    }

    if (outcome === "fail") {
      const pendingIds = chunkOrder.filter((id) => ledger.chunks.get(id)?.status !== "committed");
      failRun(`Sin trabajadores disponibles o reintentos agotados. Lotes pendientes: [${pendingIds.join(", ")}].`);
      return;
    }

    dispatchAvailable();
  }

  function handleWorkerMessage(
    physicalWorkerId: WorkerId,
    expectedRunId: string,
    expectedGen: number,
    data: unknown,
  ): void {
    if (runSlot.runId !== expectedRunId || runSlot.generation !== expectedGen || runSlot.status !== "running") {
      discardedAttemptsCount += 1;
      addLog("STALE_DISCARDED", `Mensaje descartado de Worker ${physicalWorkerId}: corrida inactiva.`, {
        workerId: physicalWorkerId,
      });
      emit();
      return;
    }

    let identity: Assignment;
    try {
      identity = readAssignment(data);
    } catch (error) {
      failRun(error instanceof Error ? error.message : "Protocolo: mensaje ilegible");
      return;
    }

    if (identity.workerId !== physicalWorkerId) {
      failRun(`Protocolo: canal físico ${physicalWorkerId} envió workerId=${identity.workerId}`);
      return;
    }

    if (identity.runId !== runSlot.runId) {
      discardedAttemptsCount += 1;
      addLog("STALE_DISCARDED", `Mensaje descartado de otra corrida (${identity.runId}).`, {
        workerId: physicalWorkerId,
        chunkId: identity.chunkId,
        attemptToken: identity.attemptToken,
      });
      emit();
      return;
    }

    const chunk = ledger.chunks.get(identity.chunkId);
    if (!chunk) {
      failRun(`Protocolo: chunkId desconocido #${identity.chunkId}`);
      return;
    }

    if (
      chunk.status !== "assigned" ||
      chunk.assignment.workerId !== physicalWorkerId ||
      chunk.assignment.attemptToken !== identity.attemptToken
    ) {
      discardedAttemptsCount += 1;
      addLog(
        "STALE_DISCARDED",
        `Resultado/mensaje obsoleto descartado para lote #${identity.chunkId} (token #${identity.attemptToken}, Worker ${physicalWorkerId}). Estado actual: ${chunk.status}.`,
        {
          workerId: physicalWorkerId,
          chunkId: identity.chunkId,
          attemptToken: identity.attemptToken,
        },
      );
      emit();
      return;
    }

    const msg = data as Partial<WorkerToCoordinator>;
    if (msg.type === "ERROR") {
      const detail = typeof msg.detail === "string" ? msg.detail : "Error reportado por worker";
      workerMetrics[physicalWorkerId].errors += 1;
      addLog("WORKER_ERROR", `Worker ${physicalWorkerId} reportó ERROR en lote #${identity.chunkId}: ${detail}`, {
        workerId: physicalWorkerId,
        chunkId: identity.chunkId,
        attemptToken: identity.attemptToken,
      });
      bindings[physicalWorkerId]?.channel.terminate();
      return;
    }

    if (msg.type === "CHECKPOINT") {
      if (msg.processed !== 1) {
        failRun(`Protocolo: CHECKPOINT con processed inválido (${String(msg.processed)})`);
        return;
      }
      const alreadyConsumed = chunk.checkpointConsumed;
      let nextPhase;
      try {
        nextPhase = advancePhase(chunk, "CHECKPOINT");
      } catch (error) {
        failRun(error instanceof Error ? error.message : "Protocolo: CHECKPOINT inválido");
        return;
      }

      if (alreadyConsumed) {
        return;
      }

      ledger.chunks.set(identity.chunkId, {
        ...chunk,
        ...nextPhase,
      });

      const isManualHold =
        physicalWorkerId === "B" &&
        activeConfig?.pauseWorkerBFirstChunk &&
        manualPausedWorker === null &&
        workerMetrics.B.committedChunks === 0 &&
        identity.attemptToken === 1;

      if (isManualHold) {
        manualPausedWorker = "B";
        addLog(
          "WORKER_CHECKPOINT",
          `Worker B en pausa demostrativa en lote #${identity.chunkId} (1 registro procesado en memoria). Listo para DESCONECTAR o REANUDAR.`,
          { workerId: physicalWorkerId, chunkId: identity.chunkId, attemptToken: identity.attemptToken },
        );
        emit();
        return;
      }

      addLog(
        "WORKER_CHECKPOINT",
        `Worker ${physicalWorkerId} alcanzó checkpoint en lote #${identity.chunkId} (token #${identity.attemptToken}).`,
        { workerId: physicalWorkerId, chunkId: identity.chunkId, attemptToken: identity.attemptToken },
      );
      emit();

      const delay = activeConfig?.demoDelayMs ?? 0;
      clearTimer(physicalWorkerId);
      autoResumeTimers[physicalWorkerId] = setTimeout(() => {
        autoResumeTimers[physicalWorkerId] = null;
        resumeAssignedWorker(physicalWorkerId, expectedRunId, expectedGen, identity.chunkId, identity.attemptToken);
      }, delay);
      return;
    }

    if (msg.type === "RESULT") {
      try {
        advancePhase(chunk, "RESULT");
      } catch (error) {
        failRun(error instanceof Error ? error.message : "Protocolo: RESULT prematuro");
        return;
      }

      if (!msg.result || typeof msg.result !== "object" || !Array.isArray(msg.result.records)) {
        failRun(`Protocolo: RESULT malformado en lote #${identity.chunkId}`);
        return;
      }

      const meta = chunkMeta.get(identity.chunkId)!;
      let validatedAggregates;
      try {
        assertReturnedRecords(meta.originalsById, msg.result.records);
        validatedAggregates = validateAggregates(msg.result.aggregates);
        const recomputed = computeAggregates(msg.result.records);
        if (!aggregatesMatch(validatedAggregates, recomputed)) {
          throw new Error(`Conteos inconsistentes con los registros devueltos en lote #${identity.chunkId}`);
        }
      } catch (error) {
        failRun(`Integridad: ${error instanceof Error ? error.message : String(error)}`);
        return;
      }

      // Commit síncrono e idempotente en el hilo principal.
      const committedResult: ChunkResult = {
        records: msg.result.records,
        aggregates: validatedAggregates,
      };
      ledger.chunks.set(identity.chunkId, {
        status: "committed",
        assignment: chunk.assignment,
        result: committedResult,
      });

      if (activeStartMs[physicalWorkerId] !== null) {
        workerMetrics[physicalWorkerId].activeTimeMs += Math.round(
          performance.now() - activeStartMs[physicalWorkerId]!,
        );
        activeStartMs[physicalWorkerId] = null;
      }
      workerMetrics[physicalWorkerId].committedChunks += 1;
      workerMetrics[physicalWorkerId].processedRecords += committedResult.records.length;
      ledger.workers[physicalWorkerId] = "idle";

      addLog(
        "CHUNK_COMMIT",
        `Lote #${identity.chunkId} CONFIRMADO por Worker ${physicalWorkerId} (token #${identity.attemptToken}, ${committedResult.records.length} eventos).`,
        { workerId: physicalWorkerId, chunkId: identity.chunkId, attemptToken: identity.attemptToken },
      );

      const allCommitted = Array.from(ledger.chunks.values()).every((c) => c.status === "committed");
      if (allCommitted) {
        triggerVerification();
        return;
      }

      dispatchAvailable();
      return;
    }

    failRun(`Protocolo: tipo de mensaje no reconocido "${String((msg as { type?: unknown }).type)}"`);
  }

  function resumeAssignedWorker(
    workerId: WorkerId,
    expectedRunId: string,
    expectedGen: number,
    chunkId: number,
    attemptToken: number,
  ): void {
    if (runSlot.runId !== expectedRunId || runSlot.generation !== expectedGen || runSlot.status !== "running") {
      return;
    }
    const chunk = ledger.chunks.get(chunkId);
    if (
      !chunk ||
      chunk.status !== "assigned" ||
      chunk.assignment.workerId !== workerId ||
      chunk.assignment.attemptToken !== attemptToken ||
      chunk.phase !== "paused"
    ) {
      return;
    }

    const nextPhase = advancePhase(chunk, "RESUME");
    ledger.chunks.set(chunkId, { ...chunk, ...nextPhase });
    if (manualPausedWorker === workerId) {
      manualPausedWorker = null;
    }

    addLog("WORKER_RESUME", `RESUME enviado a Worker ${workerId} para lote #${chunkId} (token #${attemptToken}).`, {
      workerId,
      chunkId,
      attemptToken,
    });
    postToWorker(workerId, {
      ...chunk.assignment,
      type: "RESUME",
    });
    emit();
  }

  function start(config: LabRunConfig): void {
    if (config.selection.events.length === 0) {
      return;
    }
    closeAllWorkers();

    generation += 1;
    const runId = `run-${generation}-${Date.now().toString(36)}`;
    runSlot = { runId, generation, status: "running" };
    isIdle = false;
    activeConfig = config;

    const events = config.selection.events;
    const effectiveChunkSize = Math.max(1, Math.min(config.chunkSize, Math.ceil(events.length / 2)));

    ledger = {
      workers: { A: "idle", B: "idle" },
      chunks: new Map<number, ChunkState>(),
    };
    chunkOrder = [];
    chunkMeta = new Map<number, ChunkMeta>();
    plannedIds = events.map((e) => e.id);

    let chunkId = 0;
    for (let offset = 0; offset < events.length; offset += effectiveChunkSize) {
      const slice = events.slice(offset, offset + effectiveChunkSize);
      const originalsById = new Map<string, SeismicEvent>();
      for (const ev of slice) {
        originalsById.set(ev.id, ev);
      }
      chunkOrder.push(chunkId);
      chunkMeta.set(chunkId, {
        chunkId,
        events: slice,
        originalsById,
        attempts: 0,
        reassigned: false,
      });
      ledger.chunks.set(chunkId, { status: "queued", lastToken: 0 });
      chunkId += 1;
    }

    workerMetrics = {
      A: { assignedChunks: 0, committedChunks: 0, processedRecords: 0, activeTimeMs: 0, errors: 0 },
      B: { assignedChunks: 0, committedChunks: 0, processedRecords: 0, activeTimeMs: 0, errors: 0 },
    };
    runStartPerfMs = performance.now();
    startedAtUtc = new Date().toISOString();
    finishedAtUtc = null;
    failurePerfMs = null;
    recoveryTimeMs = null;
    preservedCommitsAtFailure = 0;
    reassignedChunksCount = 0;
    discardedAttemptsCount = 0;
    manualPauseTriggeredForB = false;
    manualPausedWorker = null;
    verification = null;
    logs = [];

    addLog(
      "RUN_START",
      `Corrida ${runId} iniciada: ${events.length} eventos divididos en ${chunkOrder.length} lotes (${effectiveChunkSize}/lote).`,
    );

    const currentRunId = runSlot.runId;
    const currentGen = runSlot.generation;

    for (const id of ["A", "B"] as const) {
      const worker = workerFactory(id);
      const channel = bindChannel(
        worker,
        (data) => handleWorkerMessage(id, currentRunId, currentGen, data),
        (reason) => handleWorkerLoss(id, currentRunId, currentGen, reason),
      );
      bindings[id] = { worker, channel };
    }

    dispatchAvailable();
  }

  function resumePausedWorker(workerId: WorkerId): void {
    const assigned = findAssignedChunkForWorker(workerId);
    if (!assigned) return;
    clearTimer(workerId);
    resumeAssignedWorker(workerId, runSlot.runId, runSlot.generation, assigned.chunkId, assigned.attemptToken);
  }

  function terminateWorker(workerId: WorkerId): void {
    if (runSlot.status !== "running") return;
    const bound = bindings[workerId];
    if (!bound) return;
    bound.channel.terminate();
  }

  function reset(): void {
    generation += 1;
    closeAllWorkers();
    isIdle = true;
    activeConfig = null;
    runSlot = { runId: "idle", generation, status: "loading" };
    verification = null;
    logs = [];
    emit();
  }

  function dispose(): void {
    reset();
    listeners.clear();
  }

  return {
    getSnapshot: () => cachedSnapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start,
    resumePausedWorker,
    terminateWorker,
    reset,
    dispose,
  };
}