import type { Assignment, ChunkResult } from "../workers/protocol";

/** Una entrada por chunkId en el registro de una corrida. */
export type ChunkState =
  | { readonly status: "queued"; readonly lastToken: number }
  | {
      readonly status: "assigned";
      readonly assignment: Assignment;
      readonly phase: "processing" | "paused";
    }
  | {
      readonly status: "committed";
      readonly assignment: Assignment;
      readonly result: ChunkResult;
    }
  | { readonly status: "failed"; readonly lastToken: number; readonly reason: string };

export type WorkerState = "idle" | "busy" | "terminated";
export type RunState = "loading" | "running" | "verifying" | "verified" | "failed";
