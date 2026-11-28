import type { Aggregates, DepthBin, MagnitudeBin, SeismicEvent } from "../domain/catalog";
import type { Assignment, WorkerToCoordinator } from "./protocol";
import { classifyDepth, classifyMagnitude, compareAsciiOrdinal } from "../domain/canonical";
import { hasExactKeys, hasPingPayload, readAssignment, sameAssignment } from "./envelope";

export const WORKER_BATCH_SIZE = 16;

interface WorkerScopeLike {
  postMessage(message: WorkerToCoordinator): void;
  addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
}

interface MutableAggregates {
  totalEvents: number;
  monthlyCounts: Record<string, number>;
  magnitudeCounts: Record<MagnitudeBin, number>;
  depthCounts: Record<DepthBin, number>;
}

interface ActiveWork {
  readonly assignment: Assignment;
  readonly events: readonly SeismicEvent[];
  readonly pauseAfterFirst: boolean;
  nextIndex: number;
  readonly processedRecords: SeismicEvent[];
  readonly partial: MutableAggregates;
  paused: boolean;
  resumeResolve: (() => void) | null;
}

const workerScope = self as unknown as WorkerScopeLike;
let activeWork: ActiveWork | null = null;
// Cada instancia física pertenece a un Worker lógico y una corrida.
let owner: Pick<Assignment, "runId" | "workerId"> | null = null;
const lastAttempts = new Map<number, number>();

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function createEmptyAggregates(): MutableAggregates {
  return {
    totalEvents: 0,
    monthlyCounts: {},
    magnitudeCounts: {
      "4.5-4.9": 0,
      "5.0-5.9": 0,
      "6.0-6.9": 0,
      "7.0-7.9": 0,
      "8.0+": 0,
    },
    depthCounts: {
      shallow: 0,
      intermediate: 0,
      deep: 0,
    },
  };
}

function accumulateEvent(target: MutableAggregates, event: SeismicEvent): void {
  const month = event.timeUtc.slice(0, 7);
  target.totalEvents += 1;
  target.monthlyCounts[month] = (target.monthlyCounts[month] ?? 0) + 1;
  target.magnitudeCounts[classifyMagnitude(event.mag)] += 1;
  target.depthCounts[classifyDepth(event.depthKm)] += 1;
}

function freezeAggregates(source: MutableAggregates): Aggregates {
  const sortedMonthly: Record<string, number> = {};
  for (const month of Object.keys(source.monthlyCounts).sort(compareAsciiOrdinal)) {
    sortedMonthly[month] = source.monthlyCounts[month];
  }
  return {
    totalEvents: source.totalEvents,
    monthlyCounts: sortedMonthly,
    magnitudeCounts: { ...source.magnitudeCounts },
    depthCounts: { ...source.depthCounts },
  };
}

function post(message: WorkerToCoordinator): void {
  workerScope.postMessage(message);
}

function sendError(assignment: Assignment, error: unknown): void {
  post({
    ...assignment,
    type: "ERROR",
    detail: error instanceof Error ? error.message : String(error),
  });
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

async function processWork(work: ActiveWork): Promise<void> {
  try {
    if (work.pauseAfterFirst && work.events.length > 0) {
      const first = work.events[0];
      accumulateEvent(work.partial, first);
      work.processedRecords.push(first);
      work.nextIndex = 1;
      work.paused = true;
      post({
        ...work.assignment,
        type: "CHECKPOINT",
        processed: 1,
      });
      await new Promise<void>((resolve) => {
        work.resumeResolve = resolve;
      });
      work.resumeResolve = null;
      work.paused = false;
    }

    while (work.nextIndex < work.events.length) {
      const batchEnd = Math.min(work.nextIndex + WORKER_BATCH_SIZE, work.events.length);
      for (let i = work.nextIndex; i < batchEnd; i++) {
        const ev = work.events[i];
        accumulateEvent(work.partial, ev);
        work.processedRecords.push(ev);
      }
      work.nextIndex = batchEnd;
      if (work.nextIndex < work.events.length) {
        await yieldToEventLoop();
      }
    }

    post({
      ...work.assignment,
      type: "RESULT",
      result: {
        records: work.processedRecords,
        aggregates: freezeAggregates(work.partial),
      },
    });
  } catch (error) {
    sendError(work.assignment, error);
  } finally {
    if (activeWork === work) {
      activeWork = null;
    }
  }
}

function handlePing(raw: Record<string, unknown>): void {
  let identity: Assignment;
  try {
    identity = readAssignment(raw);
  } catch {
    return;
  }
  if (!hasPingPayload(raw)) return;
  if (!activeWork || !sameAssignment(activeWork.assignment, identity)) {
    return;
  }
  post({
    ...activeWork.assignment,
    type: "PONG",
    probeId: raw.probeId,
    phase: activeWork.paused ? "paused" : "processing",
  });
}

function handleMessage(raw: unknown): void {
  if (!isPlainObject(raw)) return;

  if (raw.type === "PING") {
    handlePing(raw);
    return;
  }

  let identity: Assignment;
  try {
    identity = readAssignment(raw);
  } catch {
    return;
  }

  if (raw.type === "RESUME") {
    if (
      !hasExactKeys(raw, ["runId", "chunkId", "workerId", "attemptToken", "type"]) ||
      !activeWork?.paused ||
      !activeWork.resumeResolve ||
      !sameAssignment(activeWork.assignment, identity)
    ) return;
    const resolve = activeWork.resumeResolve;
    activeWork.resumeResolve = null;
    activeWork.paused = false;
    resolve();
    return;
  }

  // Un rechazo de control no debe parecer un ERROR de la asignación vigente.
  if (raw.type !== "ASSIGN" || activeWork ||
      (owner && (owner.runId !== identity.runId || owner.workerId !== identity.workerId)) ||
      identity.attemptToken <= (lastAttempts.get(identity.chunkId) ?? 0)) return;

  if (
    !hasExactKeys(raw, ["runId", "chunkId", "workerId", "attemptToken", "type", "events", "pauseAfterFirst"]) ||
    !Array.isArray(raw.events) ||
    typeof raw.pauseAfterFirst !== "boolean"
  ) {
    sendError(identity, new Error("Payload ASSIGN inválido"));
    return;
  }
  owner ??= { runId: identity.runId, workerId: identity.workerId };
  lastAttempts.set(identity.chunkId, identity.attemptToken);
  const work: ActiveWork = {
    assignment: identity,
    events: raw.events as readonly SeismicEvent[],
    pauseAfterFirst: raw.pauseAfterFirst,
    nextIndex: 0,
    processedRecords: [],
    partial: createEmptyAggregates(),
    paused: false,
    resumeResolve: null,
  };
  activeWork = work;
  void processWork(work);
}

workerScope.addEventListener("message", (event) => {
  handleMessage(event.data);
});
