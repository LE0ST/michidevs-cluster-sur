import type { Aggregates, DepthBin, MagnitudeBin, ReferenceV1, SeismicEvent } from "../domain/catalog";
import type { ChunkState, RunState, WorkerState } from "../coordinator/state";
import type { FileDigest } from "../data/resource";
import type { WorkerId, WorkerProbePhase } from "../workers/protocol";

export type {
  Aggregates,
  DepthBin,
  MagnitudeBin,
  ReferenceV1,
  SeismicEvent,
  ChunkState,
  RunState,
  WorkerState,
  FileDigest,
  WorkerId,
  WorkerProbePhase,
};

export type AppView = "actividad" | "curiosos" | "preparate" | "ciencia";

export type GeoFilterSelection =
  | { readonly scope: "all" }
  | { readonly scope: "country"; readonly adm0: string; readonly includeCoastal200km: boolean }
  | { readonly scope: "outside_200km" };

export interface CatalogManifest {
  readonly schemaVersion: "1.0";
  readonly datasetName: string;
  readonly generatedAtUtc: string;
  readonly source: {
    readonly provider: string;
    readonly catalog: string;
    readonly queryUrl: string;
    readonly attribution: string;
  };
  readonly coverage: {
    readonly startTimeUtc: string;
    readonly endTimeExclusiveUtc: string;
    readonly minLatitude: number;
    readonly maxLatitude: number;
    readonly minLongitude: number;
    readonly maxLongitude: number;
    readonly minMagnitude: number;
  };
  readonly tectonicSource?: {
    readonly authors: string;
    readonly repository: string;
  };
  readonly quality: {
    readonly totalEvents: number;
    readonly duplicateRows: number;
    readonly duplicateIds: number;
    readonly missingIds: number;
    readonly eventTypes: Readonly<Record<string, number>>;
  };
  readonly hashAlgorithm: "SHA-256";
  readonly files: Readonly<Record<string, FileDigest>>;
}

export interface LoadedCatalogBundle {
  readonly manifest: CatalogManifest;
  readonly events: readonly SeismicEvent[];
  readonly reference: ReferenceV1;
  readonly verifiedFiles: readonly string[];
  readonly loadedAtUtc: string;
}

export type DatePreset = "all" | "2025" | "2026" | "custom";

export interface FilterState {
  readonly preset: DatePreset;
  readonly startDate: string; // YYYY-MM-DD (UTC)
  readonly endDate: string;   // YYYY-MM-DD (UTC inclusive)
  readonly minMag: number;
  readonly maxMag: number;
  readonly depths: Readonly<Record<DepthBin, boolean>>;
}

export interface LabDatasetSelection {
  readonly label: string;
  readonly isFullSnapshot: boolean;
  readonly events: readonly SeismicEvent[];
  readonly filterSummary: string;
}

export type VerificationStatus = "verified" | "partial" | "unverified";

export interface VerificationMismatch {
  readonly field: string;
  readonly expected: string;
  readonly actual: string;
}

export interface VerificationReport {
  readonly status: VerificationStatus;
  readonly referenceSource: "python-snapshot" | "sequential-subset";
  readonly expectedTotal: number;
  readonly returnedTotal: number;
  readonly uniqueReturnedIds: number;
  readonly missingIds: readonly string[];
  readonly unexpectedIds: readonly string[];
  readonly duplicateIds: readonly string[];
  readonly computedRecordsHash: string | null;
  readonly expectedRecordsHash: string;
  readonly computedAggregatesHash: string | null;
  readonly expectedAggregatesHash: string;
  readonly computedStatistics: ReferenceV1["statistics"] | null;
  readonly expectedStatistics: ReferenceV1["statistics"];
  readonly mismatches: readonly VerificationMismatch[];
  readonly notes: readonly string[];
}

export type AuditEventKind =
  | "RUN_START"
  | "CHUNK_ASSIGN"
  | "WORKER_CHECKPOINT"
  | "WORKER_RESUME"
  | "CHUNK_COMMIT"
  | "WORKER_TERMINATE"
  | "WORKER_ERROR"
  | "CHUNK_REQUEUE"
  | "STALE_DISCARDED"
  | "VERIFY_START"
  | "VERIFY_RESULT"
  | "RUN_FAILED"
  | "probe_sent"
  | "probe_answered"
  | "probe_rejected"
  | "probe_send_failed";

export interface AuditLogEntry {
  readonly seq: number;
  readonly timestampUtc: string;
  readonly elapsedMs: number;
  readonly kind: AuditEventKind;
  readonly workerId?: WorkerId;
  readonly chunkId?: number;
  readonly attemptToken?: number;
  readonly probeId?: number;
  readonly reportedPhase?: WorkerProbePhase;
  readonly message: string;
}

export type WorkerProbeStatus = "idle" | "pending" | "answered" | "send_failed";

export interface WorkerProbeSnapshot {
  readonly status: WorkerProbeStatus;
  readonly pendingProbeId: number | null;
  readonly lastProbeId: number | null;
  readonly lastAnsweredProbeId: number | null;
  readonly lastReportedPhase: WorkerProbePhase | null;
  readonly lastAnsweredAtUtc: string | null;
  readonly lastError: string | null;
  readonly rejectedCount: number;
}

export interface WorkerRuntimeStats {
  readonly id: WorkerId;
  readonly state: WorkerState;
  readonly currentChunkId: number | null;
  readonly currentAttemptToken: number | null;
  readonly assignedChunks: number;
  readonly committedChunks: number;
  readonly processedRecords: number;
  readonly activeTimeMs: number;
  readonly errors: number;
  readonly probe: WorkerProbeSnapshot;
}

export interface ChunkSnapshot {
  readonly chunkId: number;
  readonly recordCount: number;
  readonly state: ChunkState;
  readonly attempts: number;
  readonly reassigned: boolean;
}

export interface LabRunSnapshot {
  readonly runId: string;
  readonly generation: number;
  readonly status: RunState | "idle";
  readonly datasetLabel: string;
  readonly isFullSnapshot: boolean;
  readonly totalEvents: number;
  readonly chunkSize: number;
  readonly demoDelayMs: number;
  readonly startedAtUtc: string | null;
  readonly finishedAtUtc: string | null;
  readonly recoveryTimeMs: number | null;
  readonly workers: Readonly<Record<WorkerId, WorkerRuntimeStats>>;
  readonly chunks: readonly ChunkSnapshot[];
  readonly preservedCommitsAtFailure: number;
  readonly reassignedChunksCount: number;
  readonly discardedAttemptsCount: number;
  readonly verification: VerificationReport | null;
  readonly failureReason: string | null;
  readonly logs: readonly AuditLogEntry[];
}

export interface LabRunConfig {
  readonly selection: LabDatasetSelection;
  readonly pythonReference: ReferenceV1;
  readonly chunkSize: number;
  readonly demoDelayMs: number;
  readonly pauseWorkerBFirstChunk: boolean;
}

/** Contrato público del adaptador de ejecución distribuida para desacoplar las vistas. */
export interface CoordinatorAdapter {
  getSnapshot(): LabRunSnapshot;
  subscribe(listener: (snapshot: LabRunSnapshot) => void): () => void;
  start(config: LabRunConfig): void;
  requestWorkerProbe(workerId: WorkerId): number | null;
  resumePausedWorker(workerId: WorkerId): void;
  terminateWorker(workerId: WorkerId): void;
  reset(): void;
  dispose(): void;
}