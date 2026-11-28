import type { Aggregates, DepthBin, MagnitudeBin, SeismicEvent } from "../domain/catalog";
import type { Assignment, CoordinatorToWorker, WorkerToCoordinator } from "./protocol";
import { classifyDepth, classifyMagnitude, compareAsciiOrdinal } from "../domain/canonical";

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

interface PausedWork {
  readonly assignment: Assignment;
  readonly events: readonly SeismicEvent[];
  nextIndex: number;
  readonly processedRecords: SeismicEvent[];
  readonly partial: MutableAggregates;
}

const workerScope = self as unknown as WorkerScopeLike;
let pausedWork: PausedWork | null = null;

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

function sameAssignment(a: Assignment, b: Assignment): boolean {
  return (
    a.runId === b.runId &&
    a.chunkId === b.chunkId &&
    a.workerId === b.workerId &&
    a.attemptToken === b.attemptToken
  );
}

function post(message: WorkerToCoordinator): void {
  workerScope.postMessage(message);
}

function finishWork(work: PausedWork): void {
  for (let i = work.nextIndex; i < work.events.length; i++) {
    const ev = work.events[i];
    accumulateEvent(work.partial, ev);
    work.processedRecords.push(ev);
  }
  pausedWork = null;
  post({
    ...work.assignment,
    type: "RESULT",
    result: {
      records: work.processedRecords,
      aggregates: freezeAggregates(work.partial),
    },
  });
}

function handleMessage(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const msg = raw as Partial<CoordinatorToWorker>;
  if (
    typeof msg.runId !== "string" ||
    typeof msg.chunkId !== "number" ||
    (msg.workerId !== "A" && msg.workerId !== "B") ||
    typeof msg.attemptToken !== "number"
  ) {
    return;
  }

  const assignment: Assignment = {
    runId: msg.runId,
    chunkId: msg.chunkId,
    workerId: msg.workerId,
    attemptToken: msg.attemptToken,
  };

  try {
    if (msg.type === "ASSIGN") {
      if (!Array.isArray(msg.events)) {
        throw new Error("Payload ASSIGN sin arreglo de eventos");
      }
      // Nueva asignación descarta cualquier estado local previo y comienza desde índice 0.
      const work: PausedWork = {
        assignment,
        events: msg.events,
        nextIndex: 0,
        processedRecords: [],
        partial: createEmptyAggregates(),
      };

      if (msg.pauseAfterFirst && work.events.length > 0) {
        const first = work.events[0];
        accumulateEvent(work.partial, first);
        work.processedRecords.push(first);
        work.nextIndex = 1;
        pausedWork = work;
        post({
          ...assignment,
          type: "CHECKPOINT",
          processed: 1,
        });
        return;
      }

      finishWork(work);
      return;
    }

    if (msg.type === "RESUME") {
      if (!pausedWork || !sameAssignment(pausedWork.assignment, assignment)) {
        throw new Error("RESUME recibido sin asignación pausada coincidente");
      }
      finishWork(pausedWork);
    }
  } catch (error) {
    pausedWork = null;
    post({
      ...assignment,
      type: "ERROR",
      detail: error instanceof Error ? error.message : String(error),
    });
  }
}

workerScope.addEventListener("message", (event) => {
  handleMessage(event.data);
});