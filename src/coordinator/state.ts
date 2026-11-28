import type { Assignment, ChunkResult } from "../workers/protocol";

export type AttemptPhase =
  | { readonly phase: "processing"; readonly pauseRequested: false; readonly checkpointConsumed: false }
  | { readonly phase: "awaiting_checkpoint"; readonly pauseRequested: true; readonly checkpointConsumed: false }
  | { readonly phase: "paused" | "processing"; readonly pauseRequested: true; readonly checkpointConsumed: true };

export interface RunIdentity {
  readonly runId: string;
  readonly generation: number;
}

/** Una entrada por chunkId en el registro de una corrida. */
export type ChunkState =
  | { readonly status: "queued"; readonly lastToken: number }
  | (AttemptPhase & {
      readonly status: "assigned";
      readonly assignment: Assignment;
    })
  | {
      readonly status: "committed";
      readonly assignment: Assignment;
      readonly result: ChunkResult;
    }
  | { readonly status: "failed"; readonly lastToken: number; readonly reason: string };

export type WorkerState = "idle" | "busy" | "terminated";
export type RunState = "loading" | "running" | "verifying" | "verified" | "failed";
