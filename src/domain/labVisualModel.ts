import type { ChunkSnapshot, LabRunSnapshot, WorkerId, WorkerRuntimeStats } from "../types/app";
import {
  deriveChunkDisplayStatus,
  deriveWorkerDisplayStatus,
  type ChunkDisplayStatus,
  type WorkerDisplayStatus,
} from "./labAudit";

export type LabVisualStageKey =
  | "idle"
  | "running"
  | "paused_checkpoint"
  | "recovering"
  | "verifying"
  | "verified"
  | "failed";

export interface LabVisualStage {
  readonly stage: LabVisualStageKey;
  readonly activeStep: 1 | 2 | 3 | 4;
  readonly hasRecoveryEvent: boolean;
  readonly headline: string;
}

export interface RecoveryNarrativeSummary {
  readonly terminatedWorkers: readonly WorkerId[];
  readonly reassignedChunkIds: readonly number[];
  readonly survivorWorkerId: WorkerId | null;
  readonly maxObservedToken: number;
  readonly preservedCommitsAtFailure: number;
  readonly inProgressRecovery: boolean;
  readonly headline: string;
  readonly citizenExplanation: string;
  readonly tokenExplanation: string;
}

export type WorkerVisualTone =
  | "idle"
  | "processing"
  | "paused"
  | "recovering"
  | "terminated"
  | "completed"
  | "error";

export interface WorkerVisualNode {
  readonly id: WorkerId;
  readonly roleLabel: string;
  readonly displayStatus: WorkerDisplayStatus | "COMPLETADO";
  readonly humanLabel: string;
  readonly humanSummary: string;
  readonly tone: WorkerVisualTone;
  readonly activeChunkId: number | null;
  readonly activeAttemptToken: number | null;
  readonly committedChunks: number;
  readonly assignedChunks: number;
  readonly processedRecords: number;
}

export interface ChunkVisualCell {
  readonly chunkId: number;
  readonly recordCount: number;
  readonly rawStatus: ChunkDisplayStatus;
  readonly shortLabel: string;
  readonly icon: string;
  readonly tone: "pending" | "assigned" | "processing" | "paused" | "reassigned" | "committed" | "error";
  readonly owner: WorkerId | null;
  readonly token: number;
  readonly attempts: number;
  readonly isRecovered: boolean;
  readonly isActiveReassign: boolean;
}

function wasWorkerLostMidRun(workerId: WorkerId, snapshot: LabRunSnapshot): boolean {
  const loggedLoss = snapshot.logs.some(
    (entry) =>
      (entry.kind === "WORKER_TERMINATE" || entry.kind === "WORKER_ERROR") &&
      entry.workerId === workerId,
  );
  if (loggedLoss) return true;
  // Al finalizar en estado "verified", el runtime cierra el pool limpio ("terminated" sin pérdida).
  return snapshot.status !== "verified" && snapshot.workers[workerId].state === "terminated";
}

/** Calcula una narrativa persistente de recuperación únicamente a partir de eventos y lotes reales observados. */
export function deriveRecoveryNarrative(snapshot: LabRunSnapshot): RecoveryNarrativeSummary | null {
  const terminatedSet = new Set<WorkerId>();
  const reassignedIdsSet = new Set<number>();
  let maxObservedToken = 1;

  for (const workerId of ["A", "B"] as const) {
    if (wasWorkerLostMidRun(workerId, snapshot)) {
      terminatedSet.add(workerId);
    }
  }

  for (const entry of snapshot.logs) {
    if (entry.kind === "WORKER_TERMINATE" && entry.workerId) {
      terminatedSet.add(entry.workerId);
    }
    if (entry.kind === "CHUNK_REQUEUE" && entry.chunkId !== undefined) {
      reassignedIdsSet.add(entry.chunkId);
    }
    if (entry.attemptToken !== undefined && entry.attemptToken > maxObservedToken) {
      maxObservedToken = entry.attemptToken;
    }
  }

  for (const chunk of snapshot.chunks) {
    if (chunk.reassigned) {
      reassignedIdsSet.add(chunk.chunkId);
    }
    const tok =
      chunk.state.status === "assigned" || chunk.state.status === "committed"
        ? chunk.state.assignment.attemptToken
        : chunk.state.lastToken;
    if (tok > maxObservedToken) {
      maxObservedToken = tok;
    }
  }

  if (terminatedSet.size === 0 && reassignedIdsSet.size === 0) {
    return null;
  }

  const terminatedWorkers = (["A", "B"] as const).filter((id) => terminatedSet.has(id));
  const reassignedChunkIds = Array.from(reassignedIdsSet).sort((a, b) => a - b);

  let survivorWorkerId: WorkerId | null = null;
  for (const id of ["A", "B"] as const) {
    if (!terminatedSet.has(id)) {
      survivorWorkerId = id;
      break;
    }
  }

  const pendingReassigned = snapshot.chunks.some(
    (c) => reassignedIdsSet.has(c.chunkId) && c.state.status !== "committed",
  );
  const inProgressRecovery = snapshot.status === "running" && pendingReassigned;

  const lostText = terminatedWorkers.map((id) => `Worker ${id}`).join(" y ");
  const survivorText = survivorWorkerId ? `Worker ${survivorWorkerId}` : "un Worker disponible";
  const chunkListText = reassignedChunkIds.map((id) => `#${id}`).join(", ");

  const headline =
    snapshot.status === "failed"
      ? `Falla no recuperable tras perder ${lostText}`
      : inProgressRecovery
        ? `Recuperación en curso tras desconectar ${lostText}`
        : `Recuperación completada tras perder ${lostText}`;

  const citizenExplanation =
    snapshot.status === "failed"
      ? `${lostText} dejó de responder. Se conservaron ${snapshot.preservedCommitsAtFailure} lotes ya confirmados, pero no quedó ningún Worker activo para reanudar el resto.`
      : reassignedChunkIds.length > 0
        ? `Un Worker dejó de funcionar (${lostText}). El coordinador devolvió su tarea pendiente (${chunkListText}) a la cola, conservó ${snapshot.preservedCommitsAtFailure} lotes confirmados y la reasignó a ${survivorText}.`
        : `${lostText} dejó de operar sin tener trabajo inconcluso pendiente; ${survivorText} completó los lotes restantes.`;

  const tokenExplanation =
    maxObservedToken > 1
      ? `El nuevo identificador de intento (token #${maxObservedToken}) permite descartar cualquier respuesta obsoleta del intento #1.`
      : "Cada asignación recibe un identificador de intento único para garantizar commits idempotentes.";

  return {
    terminatedWorkers,
    reassignedChunkIds,
    survivorWorkerId,
    maxObservedToken,
    preservedCommitsAtFailure: snapshot.preservedCommitsAtFailure,
    inProgressRecovery,
    headline,
    citizenExplanation,
    tokenExplanation,
  };
}

/** Mapea el estado global de la corrida a una etapa visual de 4 pasos sin inventar estados del coordinador. */
export function deriveLabVisualStage(snapshot: LabRunSnapshot): LabVisualStage {
  const recovery = deriveRecoveryNarrative(snapshot);
  const hasRecoveryEvent = recovery !== null;

  if (snapshot.status === "failed") {
    return {
      stage: "failed",
      activeStep: 4,
      hasRecoveryEvent,
      headline: "La corrida se detuvo porque ningún trabajador quedó disponible",
    };
  }

  if (snapshot.status === "verified") {
    return {
      stage: "verified",
      activeStep: 4,
      hasRecoveryEvent,
      headline: hasRecoveryEvent
        ? "Resultado verificado con éxito incluso tras perder un Worker"
        : "Resultado verificado con paridad exacta frente a la referencia independiente",
    };
  }

  if (snapshot.status === "verifying") {
    return {
      stage: "verifying",
      activeStep: 4,
      hasRecoveryEvent,
      headline: "Consolidando lotes y contrastando hashes SHA-256",
    };
  }

  if (snapshot.status === "running") {
    const bDisplay = deriveWorkerDisplayStatus(snapshot.workers.B, snapshot);
    const aDisplay = deriveWorkerDisplayStatus(snapshot.workers.A, snapshot);

    if (recovery?.inProgressRecovery || bDisplay === "RECUPERANDO" || aDisplay === "RECUPERANDO") {
      return {
        stage: "recovering",
        activeStep: 3,
        hasRecoveryEvent: true,
        headline: "Reencolando lote inconcluso y reasignándolo al Worker superviviente",
      };
    }

    if (bDisplay === "PAUSADO (CHECKPOINT)") {
      return {
        stage: "paused_checkpoint",
        activeStep: 2,
        hasRecoveryEvent,
        headline: "Worker B en checkpoint: momento ideal para provocar una desconexión real",
      };
    }

    return {
      stage: "running",
      activeStep: 1,
      hasRecoveryEvent,
      headline: "Distribuyendo lotes entre los dos Web Workers",
    };
  }

  return {
    stage: "idle",
    activeStep: 1,
    hasRecoveryEvent: false,
    headline: "Listo para iniciar el experimento de cálculo distribuido",
  };
}

/** Traduce las estadísticas reales de un Worker a estado ciudadano + técnico exacto. */
export function deriveWorkerVisualNode(worker: WorkerRuntimeStats, snapshot: LabRunSnapshot): WorkerVisualNode {
  const rawDisplayStatus = deriveWorkerDisplayStatus(worker, snapshot);
  const lostMidRun = wasWorkerLostMidRun(worker.id, snapshot);
  const roleLabel =
    worker.id === "A"
      ? "Hilo Web Worker independiente (Primario)"
      : "Hilo Web Worker independiente (Secundario / Objetivo de falla)";

  let displayStatus: WorkerVisualNode["displayStatus"] = rawDisplayStatus;
  let tone: WorkerVisualTone = "idle";
  let humanLabel = "Preparado";
  let humanSummary = "En espera para recibir lotes del coordinador.";

  if (lostMidRun) {
    displayStatus = "DESCONECTADO";
    tone = "terminated";
    humanLabel = "Terminado";
    humanSummary = "Hilo detenido mediante worker.terminate(). No procesa ni confirma nuevos lotes.";
  } else if (snapshot.status === "failed") {
    tone = "error";
    humanLabel = "Error / Detenido";
    humanSummary = "La ejecución cerró con error antes de completar todos los lotes.";
  } else if (snapshot.status === "verified") {
    displayStatus = "COMPLETADO";
    tone = "completed";
    humanLabel = "Completado";
    humanSummary = `Confirmó ${worker.committedChunks} ${worker.committedChunks === 1 ? "lote" : "lotes"} sin perder registros.`;
  } else if (rawDisplayStatus === "PAUSADO (CHECKPOINT)") {
    tone = "paused";
    humanLabel = "Pausado";
    humanSummary = `Detenido tras el 1er registro del lote #${worker.currentChunkId ?? "?"}. Puedes desconectarlo o reanudarlo.`;
  } else if (rawDisplayStatus === "RECUPERANDO") {
    tone = "recovering";
    humanLabel = "Recuperando trabajo";
    humanSummary = `Procesando el lote reasignado #${worker.currentChunkId ?? "?"} con token #${worker.currentAttemptToken ?? 2}.`;
  } else if (rawDisplayStatus === "PROCESANDO") {
    tone = "processing";
    humanLabel = "Procesando";
    humanSummary = `Calculando agregados y registros del lote #${worker.currentChunkId ?? "—"}.`;
  }

  return {
    id: worker.id,
    roleLabel,
    displayStatus,
    humanLabel,
    humanSummary,
    tone,
    activeChunkId: worker.currentChunkId,
    activeAttemptToken: worker.currentAttemptToken,
    committedChunks: worker.committedChunks,
    assignedChunks: worker.assignedChunks,
    processedRecords: worker.processedRecords,
  };
}

/** Traduce un lote real del coordinador a celda visual con icono, texto no dependiente de color y trazabilidad real. */
export function deriveChunkVisualCell(chunk: ChunkSnapshot): ChunkVisualCell {
  const rawStatus = deriveChunkDisplayStatus(chunk);
  const owner =
    chunk.state.status === "assigned" || chunk.state.status === "committed"
      ? chunk.state.assignment.workerId
      : null;
  const token =
    chunk.state.status === "assigned" || chunk.state.status === "committed"
      ? chunk.state.assignment.attemptToken
      : chunk.state.lastToken;

  const isRecovered = Boolean(chunk.reassigned && chunk.state.status === "committed");
  const isActiveReassign = Boolean(
    chunk.reassigned && (chunk.state.status === "queued" || chunk.state.status === "assigned"),
  );

  if (rawStatus === "CONFIRMADO") {
    return {
      chunkId: chunk.chunkId,
      recordCount: chunk.recordCount,
      rawStatus,
      shortLabel: isRecovered ? "Recuperado" : "Confirmado",
      icon: isRecovered ? "↺" : "✓",
      tone: "committed",
      owner,
      token,
      attempts: chunk.attempts,
      isRecovered,
      isActiveReassign: false,
    };
  }

  if (rawStatus === "ERROR") {
    return {
      chunkId: chunk.chunkId,
      recordCount: chunk.recordCount,
      rawStatus,
      shortLabel: "Fallido",
      icon: "✕",
      tone: "error",
      owner,
      token,
      attempts: chunk.attempts,
      isRecovered: false,
      isActiveReassign: false,
    };
  }

  if (rawStatus === "REASIGNADO") {
    return {
      chunkId: chunk.chunkId,
      recordCount: chunk.recordCount,
      rawStatus,
      shortLabel: "Reencolado",
      icon: "↻",
      tone: "reassigned",
      owner,
      token,
      attempts: chunk.attempts,
      isRecovered: false,
      isActiveReassign: true,
    };
  }

  if (rawStatus === "PAUSADO") {
    return {
      chunkId: chunk.chunkId,
      recordCount: chunk.recordCount,
      rawStatus,
      shortLabel: "Pausado",
      icon: "⏸",
      tone: "paused",
      owner,
      token,
      attempts: chunk.attempts,
      isRecovered: false,
      isActiveReassign: false,
    };
  }

  if (rawStatus === "ASIGNADO") {
    return {
      chunkId: chunk.chunkId,
      recordCount: chunk.recordCount,
      rawStatus,
      shortLabel: isActiveReassign ? "Reasignado" : "Asignado",
      icon: isActiveReassign ? "↻" : "◉",
      tone: isActiveReassign ? "reassigned" : "assigned",
      owner,
      token,
      attempts: chunk.attempts,
      isRecovered: false,
      isActiveReassign,
    };
  }

  if (rawStatus === "PROCESANDO") {
    return {
      chunkId: chunk.chunkId,
      recordCount: chunk.recordCount,
      rawStatus,
      shortLabel: isActiveReassign ? "Reasignado" : "Procesando",
      icon: isActiveReassign ? "↻" : "▶",
      tone: isActiveReassign ? "reassigned" : "processing",
      owner,
      token,
      attempts: chunk.attempts,
      isRecovered: false,
      isActiveReassign,
    };
  }

  return {
    chunkId: chunk.chunkId,
    recordCount: chunk.recordCount,
    rawStatus,
    shortLabel: "Pendiente",
    icon: "○",
    tone: "pending",
    owner,
    token,
    attempts: chunk.attempts,
    isRecovered: false,
    isActiveReassign: false,
  };
}
