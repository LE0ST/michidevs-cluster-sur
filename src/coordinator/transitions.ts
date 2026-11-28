import type { WorkerId } from "../workers/protocol";
import type { AttemptPhase, ChunkState, RunIdentity, RunState, WorkerState } from "./state";

export function initialPhase(pauseRequested: boolean): AttemptPhase {
  if (pauseRequested) {
    return { phase: "awaiting_checkpoint", pauseRequested: true, checkpointConsumed: false };
  }
  return { phase: "processing", pauseRequested: false, checkpointConsumed: false };
}

// Aplicar después de validar el canal físico, la identidad y el esquema del mensaje.
export function advancePhase(state: AttemptPhase, event: "CHECKPOINT" | "RESUME" | "RESULT"): AttemptPhase {
  switch (event) {
    case "CHECKPOINT":
      if (!state.pauseRequested) throw new Error("Protocolo: CHECKPOINT no solicitado");
      if (state.checkpointConsumed) return state;
      return { phase: "paused", pauseRequested: true, checkpointConsumed: true };
    case "RESUME":
      if (state.phase !== "paused") throw new Error("Protocolo: RESUME fuera de pausa");
      return { ...state, phase: "processing" };
    case "RESULT":
      if (state.phase !== "processing") throw new Error("Protocolo: RESULT prematuro");
      return state;
  }
}

export interface Ledger {
  workers: Record<WorkerId, WorkerState>;
  chunks: Map<number, ChunkState>;
}

// El adaptador retira listeners y termina la instancia física en el mismo turno.
export function retireWorker(book: Ledger, id: WorkerId): "continue" | "verify" | "fail" {
  book.workers[id] = "terminated";
  const survivor = Object.values(book.workers).some(state => state !== "terminated");
  for (const [key, chunk] of book.chunks) {
    if (chunk.status !== "assigned" || chunk.assignment.workerId !== id) continue;
    const lastToken = chunk.assignment.attemptToken;
    book.chunks.set(key, survivor && lastToken < 2
      ? { status: "queued", lastToken }
      : { status: "failed", lastToken, reason: survivor ? "Intentos agotados" : "Sin Workers" });
  }
  const chunks = Array.from(book.chunks.values());
  if (chunks.every(chunk => chunk.status === "committed")) return "verify";
  if (!survivor || chunks.some(chunk => chunk.status === "failed")) return "fail";
  return "continue";
}

export interface RunSlot extends RunIdentity {
  status: RunState;
  failure?: string;
}

type VerificationOutcome<Result> =
  | { readonly status: "verified"; readonly result: Result }
  | { readonly status: "failed"; readonly failure: string };

export async function verifyCommittedRun<Result>(
  current: () => RunSlot | null,
  closeWorkers: () => void,
  verify: () => Promise<Result>,
  publish: (run: RunSlot, outcome: VerificationOutcome<Result>) => void = (run, outcome) => {
    // La API de tres argumentos solo publica el estado y el motivo de fallo.
    if (outcome.status === "failed") run.failure = outcome.failure;
    run.status = outcome.status;
  },
): Promise<void> {
  const run = current();
  if (run?.status !== "running") return;
  const { runId, generation } = run;
  run.status = "verifying";
  closeWorkers();
  let outcome: VerificationOutcome<Result>;
  try {
    outcome = { status: "verified", result: await verify() };
  } catch (error) {
    outcome = { status: "failed", failure: String(error) };
  }
  const active = current();
  if (!active || active.runId !== runId || active.generation !== generation || active.status !== "verifying") return;
  publish(active, outcome);
}
