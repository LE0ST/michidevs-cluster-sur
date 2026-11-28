import type { Assignment, WorkerProbePhase } from "./protocol";

/** Leer solo la identidad antes de decidir si corresponde validar el payload. */
export function readAssignment(data: unknown): Assignment {
  if (!data || typeof data !== "object") throw new Error("Protocolo: mensaje sin identidad");
  const { runId, workerId, chunkId, attemptToken } = data as Partial<Assignment>;
  if (typeof runId !== "string" || !runId || (workerId !== "A" && workerId !== "B")
    || typeof chunkId !== "number" || !Number.isSafeInteger(chunkId) || chunkId < 0
    || typeof attemptToken !== "number" || !Number.isSafeInteger(attemptToken) || attemptToken < 1) {
    throw new Error("Protocolo: identidad inválida");
  }
  return { runId, workerId, chunkId, attemptToken };
}

export function isProbeId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

export function sameAssignment(left: Assignment, right: Assignment): boolean {
  return left.runId === right.runId &&
    left.chunkId === right.chunkId &&
    left.workerId === right.workerId &&
    left.attemptToken === right.attemptToken;
}

const PROBE_KEYS = ["runId", "chunkId", "workerId", "attemptToken", "type", "probeId"];

// Validar forma y payload del diagnóstico. readAssignment valida la identidad por separado.
export function hasPingPayload(data: Record<string, unknown>): data is typeof data & { probeId: number } {
  return hasExactKeys(data, PROBE_KEYS) && isProbeId(data.probeId);
}

export function hasPongPayload(data: Record<string, unknown>): data is typeof data & {
  probeId: number;
  phase: WorkerProbePhase;
} {
  return hasExactKeys(data, [...PROBE_KEYS, "phase"]) &&
    isProbeId(data.probeId) && (data.phase === "processing" || data.phase === "paused");
}
