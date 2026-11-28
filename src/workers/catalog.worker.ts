import type {
  Assignment,
  CoordinatorToWorker,
  WorkerToCoordinator,
} from "./protocol";
import type { SeismicEvent } from "../domain/catalog";
import { aggregateEvents, validateCatalog } from "../domain/scientific-engine";
import { isProbeId, readAssignment } from "./envelope";

interface WorkerScope {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  postMessage(message: WorkerToCoordinator): void;
}

interface ActiveAssignment {
  readonly assignment: Assignment;
  readonly events: readonly SeismicEvent[];
  readonly pauseAfterFirst: boolean;
  readonly records: SeismicEvent[];
  paused: boolean;
  resume: (() => void) | null;
}

const scope = self as unknown as WorkerScope;
let active: ActiveAssignment | null = null;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function sameAssignment(left: Assignment, right: Assignment): boolean {
  return left.runId === right.runId &&
    left.workerId === right.workerId &&
    left.chunkId === right.chunkId &&
    left.attemptToken === right.attemptToken;
}

function parseCommand(data: unknown): CoordinatorToWorker {
  const identity = readAssignment(data);
  if (!isObject(data) || typeof data.type !== "string") {
    throw new TypeError("Comando sin tipo");
  }

  if (data.type === "ASSIGN") {
    if (!exactKeys(data, [
      "runId", "workerId", "chunkId", "attemptToken", "type", "events", "pauseAfterFirst",
    ])) throw new TypeError("ASSIGN con propiedades inválidas");
    if (!Array.isArray(data.events) || typeof data.pauseAfterFirst !== "boolean") {
      throw new TypeError("ASSIGN con payload inválido");
    }
    validateCatalog(data.events);
    return {
      ...identity,
      type: "ASSIGN",
      events: data.events,
      pauseAfterFirst: data.pauseAfterFirst,
    };
  }

  if (data.type === "RESUME") {
    if (!exactKeys(data, ["runId", "workerId", "chunkId", "attemptToken", "type"])) {
      throw new TypeError("RESUME con propiedades inválidas");
    }
    return { ...identity, type: "RESUME" };
  }

  if (data.type === "PING") {
    if (!exactKeys(data, ["runId", "workerId", "chunkId", "attemptToken", "type", "probeId"]) ||
        !isProbeId(data.probeId)) {
      throw new TypeError("PING con propiedades inválidas");
    }
    return { ...identity, type: "PING", probeId: data.probeId };
  }

  throw new TypeError("Tipo de comando desconocido");
}

function sendError(assignment: Assignment, error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  try {
    scope.postMessage({ ...assignment, type: "ERROR", detail });
  } catch {
    // El coordinador también observa los errores nativos del canal.
  }
}

function yieldToEventLoop(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

async function processAssignment(state: ActiveAssignment): Promise<void> {
  try {
    for (let index = 0; index < state.events.length; index++) {
      state.records.push(state.events[index]);

      if (index === 0 && state.pauseAfterFirst) {
        state.paused = true;
        scope.postMessage({
          ...state.assignment,
          type: "CHECKPOINT",
          processed: 1,
        });
        await new Promise<void>(resolve => {
          state.resume = resolve;
        });
        state.resume = null;
        state.paused = false;
      }

      if ((index + 1) % 16 === 0) await yieldToEventLoop();
    }

    const result = {
      records: state.records,
      aggregates: aggregateEvents(state.records),
    };
    scope.postMessage({ ...state.assignment, type: "RESULT", result });
  } catch (error) {
    sendError(state.assignment, error);
  } finally {
    if (active === state) active = null;
  }
}

async function handleCommand(data: unknown): Promise<void> {
  let identity: Assignment;
  try {
    identity = readAssignment(data);
  } catch {
    return;
  }

  let command: CoordinatorToWorker;
  try {
    command = parseCommand(data);
  } catch (error) {
    // Una consulta de disponibilidad inválida no es un error del lote.
    if (!isObject(data) || data.type !== "PING") sendError(identity, error);
    return;
  }

  if (command.type === "ASSIGN") {
    if (active !== null) {
      sendError(command, new Error("Worker ocupado; no se acepta otra asignación"));
      return;
    }
    const state: ActiveAssignment = {
      assignment: {
        runId: command.runId,
        workerId: command.workerId,
        chunkId: command.chunkId,
        attemptToken: command.attemptToken,
      },
      events: command.events,
      pauseAfterFirst: command.pauseAfterFirst,
      records: [],
      paused: false,
      resume: null,
    };
    active = state;
    await processAssignment(state);
    return;
  }

  if (command.type === "PING") {
    if (active && sameAssignment(active.assignment, command)) {
      scope.postMessage({
        ...active.assignment,
        type: "PONG",
        probeId: command.probeId,
        phase: active.paused ? "paused" : "processing",
      });
    }
    return;
  }

  if (active === null || !active.paused || active.resume === null ||
      !sameAssignment(active.assignment, command)) {
    sendError(command, new Error("RESUME no corresponde a un checkpoint activo"));
    return;
  }

  const resume = active.resume;
  active.resume = null;
  active.paused = false;
  resume();
}

scope.onmessage = event => {
  void handleCommand(event.data);
};
