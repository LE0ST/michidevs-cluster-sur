import type { Aggregates, SeismicEvent } from "../domain/catalog";

export type WorkerId = "A" | "B";

export interface Assignment {
  readonly runId: string;
  readonly chunkId: number;
  readonly workerId: WorkerId;
  readonly attemptToken: number;
}

export interface ChunkResult {
  readonly records: readonly SeismicEvent[];
  readonly aggregates: Aggregates;
}

export type WorkerProbePhase = "processing" | "paused";

export type CoordinatorToWorker =
  | (Assignment & {
      readonly type: "ASSIGN";
      readonly events: readonly SeismicEvent[];
      readonly pauseAfterFirst: boolean;
    })
  | (Assignment & { readonly type: "RESUME" })
  | (Assignment & { readonly type: "PING"; readonly probeId: number });

export type WorkerToCoordinator =
  | (Assignment & { readonly type: "CHECKPOINT"; readonly processed: 1 })
  | (Assignment & { readonly type: "RESULT"; readonly result: ChunkResult })
  | (Assignment & { readonly type: "ERROR"; readonly detail: string })
  | (Assignment & {
      readonly type: "PONG";
      readonly probeId: number;
      readonly phase: WorkerProbePhase;
    });
