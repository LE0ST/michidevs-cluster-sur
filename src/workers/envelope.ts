import type { Assignment } from "./protocol";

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
