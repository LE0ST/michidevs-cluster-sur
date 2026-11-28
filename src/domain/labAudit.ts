import type {
  Aggregates,
  CatalogManifest,
  ChunkSnapshot,
  LabDatasetSelection,
  LabRunSnapshot,
  ReferenceV1,
  SeismicEvent,
  VerificationReport,
  WorkerRuntimeStats,
} from "../types/app";
import { buildClientReference, computeAggregates, mergeAggregates, verifyRunOutput } from "./canonical";

export type WorkerDisplayStatus =
  | "DESOCUPADO"
  | "PROCESANDO"
  | "PAUSADO (CHECKPOINT)"
  | "RECUPERANDO"
  | "DESCONECTADO";

export function deriveWorkerDisplayStatus(
  worker: WorkerRuntimeStats,
  snapshot: LabRunSnapshot,
): WorkerDisplayStatus {
  if (worker.state === "terminated") return "DESCONECTADO";
  if (worker.state === "idle") return "DESOCUPADO";

  const activeChunk =
    worker.currentChunkId !== null
      ? snapshot.chunks.find((c) => c.chunkId === worker.currentChunkId)
      : undefined;

  if (activeChunk && activeChunk.state.status === "assigned") {
    if (activeChunk.state.phase === "paused") return "PAUSADO (CHECKPOINT)";
    if (activeChunk.reassigned || activeChunk.state.assignment.attemptToken > 1) return "RECUPERANDO";
  }

  return "PROCESANDO";
}

export type ChunkDisplayStatus =
  | "PENDIENTE"
  | "REASIGNADO"
  | "ASIGNADO"
  | "PAUSADO"
  | "PROCESANDO"
  | "CONFIRMADO"
  | "ERROR";

export function deriveChunkDisplayStatus(chunk: ChunkSnapshot): ChunkDisplayStatus {
  const st = chunk.state;
  if (st.status === "committed") return "CONFIRMADO";
  if (st.status === "failed") return "ERROR";
  if (st.status === "queued") return st.lastToken > 0 ? "REASIGNADO" : "PENDIENTE";
  if (st.phase === "paused") return "PAUSADO";
  if (st.phase === "awaiting_checkpoint") return "ASIGNADO";
  return "PROCESANDO";
}

export function extractCommittedOutputs(chunks: readonly ChunkSnapshot[]): {
  readonly committedCount: number;
  readonly committedRecords: readonly SeismicEvent[];
  readonly mergedAggregates: Aggregates;
} {
  const partials: Aggregates[] = [];
  const records: SeismicEvent[] = [];
  let committedCount = 0;

  for (const chunk of chunks) {
    if (chunk.state.status === "committed") {
      committedCount += 1;
      partials.push(chunk.state.result.aggregates);
      for (const ev of chunk.state.result.records) {
        records.push(ev);
      }
    }
  }

  return {
    committedCount,
    committedRecords: records,
    mergedAggregates: mergeAggregates(partials),
  };
}

export interface TamperTestOutcome {
  readonly mutatedEventId: string;
  readonly originalMag: number;
  readonly tamperedMag: number;
  readonly report: VerificationReport;
}

/** Altera +0.00001 la magnitud del primer registro en memoria para demostrar que SHA-256 detecta la manipulación. */
export async function runTamperVerificationDemo(params: {
  readonly committedRecords: readonly SeismicEvent[];
  readonly plannedIds: readonly string[];
  readonly expectedReference: ReferenceV1;
  readonly referenceSource: "python-snapshot" | "sequential-subset";
}): Promise<TamperTestOutcome> {
  const { committedRecords, plannedIds, expectedReference, referenceSource } = params;
  if (committedRecords.length === 0) {
    throw new Error("No hay registros confirmados para ejecutar la prueba de alteración");
  }

  const target = committedRecords[0];
  const tamperedMag = Number((target.mag + 0.00001).toFixed(6));
  const mutatedRecords = committedRecords.map((ev, idx) =>
    idx === 0 ? { ...ev, mag: tamperedMag } : ev,
  );
  const mutatedAggregates = computeAggregates(mutatedRecords);

  const report = await verifyRunOutput({
    plannedIds,
    returnedRecords: mutatedRecords,
    mergedAggregates: mutatedAggregates,
    expectedReference,
    referenceSource,
  });

  return {
    mutatedEventId: target.id,
    originalMag: target.mag,
    tamperedMag,
    report,
  };
}

export async function resolveExpectedReference(
  selection: LabDatasetSelection,
  pythonReference: ReferenceV1,
): Promise<ReferenceV1> {
  return selection.isFullSnapshot ? pythonReference : buildClientReference(selection.events);
}

export function buildAuditExportPayload(params: {
  readonly snapshot: LabRunSnapshot;
  readonly selection: LabDatasetSelection;
  readonly manifest: CatalogManifest;
  readonly pauseWorkerBFirstChunk: boolean;
}) {
  const { snapshot, selection, manifest, pauseWorkerBFirstChunk } = params;
  const { committedCount, mergedAggregates } = extractCommittedOutputs(snapshot.chunks);

  return {
    exportSchemaVersion: "1.0",
    exportedAtUtc: new Date().toISOString(),
    project: "CoAfina 2026 · Reto 01 Clúster Sur (MichiDevs)",
    dataset: {
      label: selection.label,
      isFullSnapshot: selection.isFullSnapshot,
      filterSummary: selection.filterSummary,
      totalEvents: selection.events.length,
      manifestGeneratedAtUtc: manifest.generatedAtUtc,
      eventsJsonSha256: manifest.files["events.json"]?.sha256 ?? null,
      referenceJsonSha256: manifest.files["reference.json"]?.sha256 ?? null,
    },
    executionConfig: {
      runId: snapshot.runId,
      generation: snapshot.generation,
      chunkSize: snapshot.chunkSize,
      demoDelayMs: snapshot.demoDelayMs,
      pauseWorkerBFirstChunk,
    },
    timing: {
      startedAtUtc: snapshot.startedAtUtc,
      finishedAtUtc: snapshot.finishedAtUtc,
      recoveryTimeMs: snapshot.recoveryTimeMs,
    },
    outcome: {
      status: snapshot.status,
      failureReason: snapshot.failureReason,
      totalChunks: snapshot.chunks.length,
      committedChunks: committedCount,
      preservedCommitsAtFailure: snapshot.preservedCommitsAtFailure,
      reassignedChunksCount: snapshot.reassignedChunksCount,
      discardedAttemptsCount: snapshot.discardedAttemptsCount,
    },
    workers: snapshot.workers,
    chunks: snapshot.chunks.map((c) => ({
      chunkId: c.chunkId,
      recordCount: c.recordCount,
      status: c.state.status,
      attempts: c.attempts,
      reassigned: c.reassigned,
      workerId: c.state.status === "assigned" || c.state.status === "committed" ? c.state.assignment.workerId : null,
      attemptToken:
        c.state.status === "assigned" || c.state.status === "committed"
          ? c.state.assignment.attemptToken
          : c.state.lastToken,
    })),
    mergedAggregates,
    verification: snapshot.verification,
    eventsLog: snapshot.logs,
  };
}