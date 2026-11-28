import type {
  Aggregates,
  ReferenceV1,
  SeismicEvent,
} from "../domain/catalog";
import {
  aggregateEvents,
  buildReference,
  combineAggregates,
  validateCatalog,
  verifyReference,
} from "../domain/scientific-engine";
import { assertReturnedRecords } from "../domain/returned-records";
import type { Assignment, WorkerId } from "../workers/protocol";
import { isProbeId, readAssignment } from "../workers/envelope";
import { bindChannel } from "../workers/channel";
import type { ChunkState, WorkerState } from "./state";
import {
  advancePhase,
  initialPhase,
  retireWorker,
  verifyCommittedRun,
} from "./transitions";
import type { RunSlot } from "./transitions";

export type WorkerFactory = (workerId: WorkerId, runId: string) => Worker;

export interface CoordinatorOptions {
  readonly chunkSize?: number;
  readonly pauseOn?: { readonly workerId: WorkerId; readonly chunkId: number };
  readonly runId?: string;
}

export interface CoordinatorEvent {
  readonly sequence: number;
  readonly atUtc: string;
  readonly type: string;
  readonly workerId?: WorkerId;
  readonly chunkId?: number;
  readonly attemptToken?: number;
  readonly detail?: string;
  readonly probeId?: number;
  readonly reportedPhase?: "processing" | "paused";
}

export interface ChunkSnapshot {
  readonly chunkId: number;
  readonly status: ChunkState["status"];
  readonly workerId?: WorkerId;
  readonly attemptToken?: number;
  readonly phase?: string;
  readonly eventCount: number;
}

export interface CoordinatorSnapshot {
  readonly runId: string;
  readonly status: RunSlot["status"];
  readonly totalEvents: number;
  readonly committedEvents: number;
  readonly totalChunks: number;
  readonly workers: Readonly<Record<WorkerId, WorkerState>>;
  readonly chunks: readonly ChunkSnapshot[];
  readonly history: readonly CoordinatorEvent[];
  readonly result?: ReferenceV1;
  readonly failure?: string;
}

const WORKER_IDS: readonly WorkerId[] = ["A", "B"];

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validCounts(value: unknown, total: number, keys?: readonly string[]): boolean {
  if (!isObject(value) || (keys && !hasExactKeys(value, keys))) return false;
  let sum = 0;
  for (const [key, count] of Object.entries(value)) {
    if ((!keys && !/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) ||
        typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return false;
    sum += count;
    if (sum > total) return false;
  }
  return sum === total;
}

function validateExpectedReference(value: unknown): void {
  if (!isObject(value) || !hasExactKeys(value, [
    "schemaVersion", "totalEvents", "monthlyCounts", "magnitudeCounts",
    "depthCounts", "statistics", "integrity",
  ]) || value.schemaVersion !== "1.0") {
    throw new TypeError("expectedReference: esquema v1.0 inválido");
  }
  const { totalEvents, statistics, integrity } = value;
  if (typeof totalEvents !== "number" || !Number.isSafeInteger(totalEvents) || totalEvents < 0 ||
      !validCounts(value.monthlyCounts, totalEvents) ||
      !validCounts(value.magnitudeCounts, totalEvents, ["4.5-4.9", "5.0-5.9", "6.0-6.9", "7.0-7.9", "8.0+"]) ||
      !validCounts(value.depthCounts, totalEvents, ["shallow", "intermediate", "deep"])) {
    throw new TypeError("expectedReference: conteos inválidos");
  }
  if (!isObject(statistics) || !hasExactKeys(statistics, [
    "minMagnitude", "maxMagnitude", "meanMagnitude", "minDepthKm", "maxDepthKm", "meanDepthKm",
  ]) || !Object.values(statistics).every(Number.isFinite)) {
    throw new TypeError("expectedReference: estadísticas inválidas");
  }
  const isHash = (hash: unknown) => typeof hash === "string" && hash.length === 64 && /^[0-9a-f]+$/.test(hash);
  if (!isObject(integrity) || !hasExactKeys(integrity, [
    "algorithm", "canonicalizationVersion", "recordsHash", "aggregatesHash",
  ]) || integrity.algorithm !== "SHA-256" || integrity.canonicalizationVersion !== "1.0" ||
      !isHash(integrity.recordsHash) || !isHash(integrity.aggregatesHash)) {
    throw new TypeError("expectedReference: integridad inválida");
  }
}

function prepareRun(events: readonly SeismicEvent[], expectedReference: ReferenceV1, options: CoordinatorOptions) {
  validateCatalog(events);
  const chunkSize = options.chunkSize === undefined ? 128 : options.chunkSize;
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1) {
    throw new RangeError("chunkSize debe ser un entero seguro positivo");
  }
  const runId = options.runId === undefined ? globalThis.crypto.randomUUID() : options.runId;
  if (typeof runId !== "string" || runId.trim().length === 0) throw new TypeError("runId vacío o inválido");
  validateExpectedReference(expectedReference);

  const totalEvents = events.length;
  const chunkCount = Math.ceil(totalEvents / chunkSize);
  const pauseOn = options.pauseOn;
  if (pauseOn !== undefined && (!isObject(pauseOn) ||
      (pauseOn.workerId !== "A" && pauseOn.workerId !== "B") ||
      !Number.isSafeInteger(pauseOn.chunkId) || pauseOn.chunkId < 0 || pauseOn.chunkId >= chunkCount)) {
    throw new RangeError("pauseOn debe indicar un Worker y un lote existentes");
  }
  const chunkRecords = new Map<number, readonly SeismicEvent[]>();
  const chunks = new Map<number, ChunkState>();
  for (let chunkId = 0; chunkId < chunkCount; chunkId++) {
    const start = chunkId * chunkSize;
    chunkRecords.set(chunkId, events.slice(start, start + chunkSize).map(event => ({ ...event })));
    chunks.set(chunkId, { status: "queued", lastToken: 0 });
  }
  return {
    runId,
    totalEvents,
    chunkRecords,
    chunks,
    expectedReference: structuredClone(expectedReference),
    options: {
      runId,
      chunkSize,
      pauseOn: pauseOn === undefined ? undefined : { workerId: pauseOn.workerId, chunkId: pauseOn.chunkId },
    },
  };
}

function sameJson(left: unknown, right: unknown): boolean {
  const sort = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sort);
    if (isObject(value)) {
      return Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
          .map(([key, child]) => [key, sort(child)]),
      );
    }
    return value;
  };
  return JSON.stringify(sort(left)) === JSON.stringify(sort(right));
}

function assignmentMatches(left: Assignment, right: Assignment): boolean {
  return left.runId === right.runId &&
    left.workerId === right.workerId &&
    left.chunkId === right.chunkId &&
    left.attemptToken === right.attemptToken;
}

export const browserWorkerFactory: WorkerFactory = (workerId, runId) =>
  new Worker(new URL("../workers/catalog.worker.ts", import.meta.url), {
    type: "module",
    name: runId + "/" + workerId,
  });

export class SeismicCoordinator {
  private readonly workers = new Map<WorkerId, Worker>();
  private readonly channels = new Map<WorkerId, ReturnType<typeof bindChannel>>();
  private readonly onUpdate: (snapshot: CoordinatorSnapshot) => void;
  private readonly workerFactory: WorkerFactory;
  private slot: RunSlot | null = null;
  private ledger: {
    workers: Record<WorkerId, WorkerState>;
    chunks: Map<number, ChunkState>;
  } | null = null;
  private chunkRecords = new Map<number, readonly SeismicEvent[]>();
  private expectedReference: ReferenceV1 | null = null;
  private options: CoordinatorOptions = {};
  private history: CoordinatorEvent[] = [];
  private finalResult: ReferenceV1 | undefined;
  private totalEvents = 0;
  private sequence = 0;
  private generation = 0;
  private probeSequence = 0;
  private readonly pendingProbes = new Map<WorkerId, {
    readonly assignment: Assignment;
    readonly probeId: number;
  }>();

  constructor(workerFactory: WorkerFactory = browserWorkerFactory,
              onUpdate: (snapshot: CoordinatorSnapshot) => void = () => {}) {
    this.workerFactory = workerFactory;
    this.onUpdate = onUpdate;
  }

  start(
    events: readonly SeismicEvent[],
    expectedReference: ReferenceV1,
    options: CoordinatorOptions = {},
  ): string {
    const prepared = prepareRun(events, expectedReference, options);
    const { runId, totalEvents, chunkRecords, chunks } = prepared;
    this.closeWorkers();
    this.generation++;
    const run: RunSlot = { runId, generation: this.generation, status: "running" };
    this.slot = run;
    this.expectedReference = prepared.expectedReference;
    this.options = prepared.options;
    this.totalEvents = totalEvents;
    this.finalResult = undefined;
    this.history = [];
    this.sequence = 0;
    this.probeSequence = 0;
    this.chunkRecords = chunkRecords;
    this.ledger = { workers: { A: "terminated", B: "terminated" }, chunks };

    this.record("run_started", { detail: "Snapshot de " + totalEvents + " eventos" });
    for (const workerId of WORKER_IDS) {
      try {
        const worker = this.workerFactory(workerId, runId);
        this.workers.set(workerId, worker);
        const channel = bindChannel(
          worker,
          data => {
            if (this.slot === run && this.workers.get(workerId) === worker && this.channels.has(workerId)) {
              this.handleMessage(workerId, data);
            }
          },
          reason => {
            if (this.slot === run) this.handleWorkerLoss(workerId, reason);
          },
        );
        this.channels.set(workerId, channel);
        this.ledger.workers[workerId] = "idle";
        this.record("worker_created", { workerId });
      } catch (error) {
        this.handleWorkerCreationFailure(workerId, error);
      }
    }

    if (this.workers.size === 0) {
      this.failRun("No se pudo crear un Worker disponible");
    }
    if (this.slot === run && run.status === "running") {
      this.emit();
      if (this.slot === run) this.dispatchAvailable();
    }
    return runId;
  }

  getSnapshot(): CoordinatorSnapshot | null {
    if (!this.slot || !this.ledger) return null;
    const chunks: ChunkSnapshot[] = [];
    let committedEvents = 0;

    for (const [chunkId, state] of this.ledger.chunks) {
      if (state.status === "committed") {
        committedEvents += state.result.records.length;
        chunks.push({
          chunkId,
          status: state.status,
          workerId: state.assignment.workerId,
          attemptToken: state.assignment.attemptToken,
          eventCount: state.result.records.length,
        });
      } else if (state.status === "assigned") {
        chunks.push({
          chunkId,
          status: state.status,
          workerId: state.assignment.workerId,
          attemptToken: state.assignment.attemptToken,
          phase: state.phase,
          eventCount: this.chunkRecords.get(chunkId)?.length ?? 0,
        });
      } else {
        chunks.push({
          chunkId,
          status: state.status,
          eventCount: this.chunkRecords.get(chunkId)?.length ?? 0,
        });
      }
    }

    return {
      runId: this.slot.runId,
      status: this.slot.status,
      totalEvents: this.totalEvents,
      committedEvents,
      totalChunks: this.ledger.chunks.size,
      workers: { ...this.ledger.workers },
      chunks,
      history: this.history.map(event => ({ ...event })),
      result: this.finalResult === undefined ? undefined : structuredClone(this.finalResult),
      failure: this.slot.failure,
    };
  }

  terminateWorker(workerId: WorkerId): void {
    const channel = this.channels.get(workerId);
    if (!channel) throw new Error("Worker " + workerId + " no está activo");
    this.record("termination_requested", { workerId });
    channel.terminate();
  }

  resumeWorker(workerId: WorkerId): void {
    if (!this.ledger || !this.slot || this.slot.status !== "running") {
      throw new Error("No hay una corrida activa");
    }
    const entry = [...this.ledger.chunks.entries()].find(([, state]) =>
      state.status === "assigned" &&
      state.assignment.workerId === workerId &&
      state.phase === "paused",
    );
    if (!entry) throw new Error("Worker " + workerId + " no tiene un checkpoint pausado");
    const [chunkId, state] = entry;
    if (state.status !== "assigned") return;
    const worker = this.workerForSend(workerId);
    if (!worker) return;
    const ledger = this.ledger;
    const nextPhase = advancePhase(state, "RESUME");
    try {
      worker.postMessage({ ...state.assignment, type: "RESUME" });
    } catch (error) {
      this.record("resume_send_failed", {
        workerId, chunkId, attemptToken: state.assignment.attemptToken, detail: String(error),
      });
      this.handleWorkerLoss(workerId, "terminate");
      return;
    }
    if (this.ledger !== ledger || ledger.chunks.get(chunkId) !== state) return;
    ledger.chunks.set(chunkId, { ...state, ...nextPhase });
    this.record("worker_resumed", {
      workerId, chunkId, attemptToken: state.assignment.attemptToken,
    });
    this.emit();
  }

  dispose(): void {
    const run = this.slot;
    if (!run || (run.status !== "running" && run.status !== "verifying")) return;
    run.status = "failed";
    run.failure = "Corrida detenida por el usuario";
    this.closeWorkers();
    this.record("run_disposed", { detail: run.failure });
    this.emit();
  }

  private handleWorkerCreationFailure(workerId: WorkerId, error: unknown): void {
    if (!this.ledger || !this.slot || this.slot.status !== "running") return;
    this.record("worker_creation_failed", { workerId, detail: String(error) });
    this.closeWorker(workerId);
  }

  private workerForSend(workerId: WorkerId): Worker | undefined {
    const worker = this.workers.get(workerId);
    const channel = this.channels.get(workerId);
    if (worker && channel && channel.isActiveFor(worker)) return worker;

    const reason = !worker ? "instancia ausente" : !channel ? "canal ausente" : "canal inactivo o incompatible";
    this.record("worker_registry_fault", { workerId, detail: reason });
    this.handleWorkerLoss(workerId, reason);
    return undefined;
  }

  private handleWorkerLoss(workerId: WorkerId, reason: string): void {
    if (!this.ledger || this.slot?.status !== "running" || this.ledger.workers[workerId] === "terminated") return;
    this.closeWorker(workerId);
    this.record("worker_lost", { workerId, detail: reason });
    const action = retireWorker(this.ledger, workerId);
    if (action === "fail") {
      this.failRun("Recuperación agotada: " + reason);
    } else if (action === "verify") {
      this.verifyComplete();
    } else {
      this.dispatchAvailable();
    }
  }

  private requestProbe(workerId: WorkerId): number | undefined {
    const run = this.slot;
    const ledger = this.ledger;
    if (run?.status !== "running" || ledger?.workers[workerId] !== "busy" ||
        this.pendingProbes.has(workerId)) return;

    const chunk = [...ledger.chunks.values()].find(state =>
      state.status === "assigned" && state.assignment.workerId === workerId,
    );
    if (!chunk || chunk.status !== "assigned") return;
    const assignment = chunk.assignment;
    const probeId = this.probeSequence + 1;
    const details = { workerId, chunkId: assignment.chunkId, attemptToken: assignment.attemptToken };
    const worker = this.workers.get(workerId);
    if (!worker || !this.channels.get(workerId)?.isActiveFor(worker) || !isProbeId(probeId)) {
      this.record("probe_send_failed", {
        ...details, detail: isProbeId(probeId) ? "Canal de consulta no disponible" : "Secuencia de consultas agotada",
      });
      this.emit();
      return;
    }

    const pending = { assignment, probeId };
    this.probeSequence = probeId;
    this.pendingProbes.set(workerId, pending);
    this.record("probe_sent", { ...details, probeId });
    try {
      worker.postMessage({ ...assignment, type: "PING", probeId });
    } catch (error) {
      if (this.slot === run && this.pendingProbes.get(workerId) === pending) {
        this.pendingProbes.delete(workerId);
        this.record("probe_send_failed", { ...details, probeId, detail: String(error) });
        this.emit();
      }
      return;
    }
    if (this.slot === run && this.pendingProbes.get(workerId) === pending) this.emit();
    return probeId;
  }

  private handlePong(workerId: WorkerId, data: Record<string, unknown>): void {
    const probeId = isProbeId(data.probeId) ? data.probeId : undefined;
    const pending = this.pendingProbes.get(workerId);
    const reject = (detail: string, assignment?: Assignment) => {
      this.record("probe_rejected", {
        workerId, probeId, detail,
        chunkId: assignment?.chunkId, attemptToken: assignment?.attemptToken,
      });
      this.emit();
    };

    let assignment: Assignment;
    try {
      assignment = readAssignment(data);
    } catch {
      reject("Identidad de PONG inválida");
      return;
    }
    if (!hasExactKeys(data, ["runId", "workerId", "chunkId", "attemptToken", "type", "probeId", "phase"]) ||
        probeId === undefined || (data.phase !== "processing" && data.phase !== "paused")) {
      reject("Esquema de PONG inválido", assignment);
      return;
    }
    const chunk = this.ledger?.chunks.get(assignment.chunkId);
    if (assignment.workerId !== workerId || assignment.runId !== this.slot?.runId ||
        chunk?.status !== "assigned" || !assignmentMatches(chunk.assignment, assignment) ||
        !pending || pending.probeId !== probeId || !assignmentMatches(pending.assignment, assignment)) {
      reject("PONG sin consulta y asignación vigentes en este canal", assignment);
      return;
    }
    this.pendingProbes.delete(workerId);
    this.record("probe_answered", {
      workerId, probeId, chunkId: assignment.chunkId, attemptToken: assignment.attemptToken,
      reportedPhase: data.phase,
    });
    this.emit();
  }

  private handleMessage(channelWorkerId: WorkerId, data: unknown): void {
    if (!this.ledger || !this.slot || this.slot.status !== "running") return;
    if (isObject(data) && data.type === "PONG") {
      this.handlePong(channelWorkerId, data);
      return;
    }
    let assignment: Assignment;
    try {
      assignment = readAssignment(data);
    } catch (error) {
      this.failRun("Protocolo: identidad inválida desde Worker " + channelWorkerId + " · " + String(error));
      return;
    }

    if (assignment.workerId !== channelWorkerId) {
      this.failRun("Protocolo: el Worker físico no coincide con workerId");
      return;
    }
    if (assignment.runId !== this.slot.runId) {
      this.record("stale_message_rejected", {
        workerId: channelWorkerId, chunkId: assignment.chunkId,
        attemptToken: assignment.attemptToken, detail: "runId obsoleto",
      });
      this.emit();
      return;
    }

    const chunk = this.ledger.chunks.get(assignment.chunkId);
    if (!chunk || chunk.status !== "assigned" ||
        !assignmentMatches(chunk.assignment, assignment)) {
      this.record("stale_message_rejected", {
        workerId: channelWorkerId, chunkId: assignment.chunkId,
        attemptToken: assignment.attemptToken, detail: "asignación obsoleta o ya confirmada",
      });
      this.emit();
      return;
    }

    if (!isObject(data) || typeof data.type !== "string") {
      this.failRun("Protocolo: mensaje sin tipo");
      return;
    }

    if (data.type === "CHECKPOINT") {
      if (!hasExactKeys(data, [
        "runId", "workerId", "chunkId", "attemptToken", "type", "processed",
      ]) || data.processed !== 1) {
        this.failRun("Protocolo: CHECKPOINT inválido");
        return;
      }
      try {
        const next = advancePhase(chunk, "CHECKPOINT");
        if (next.phase === chunk.phase && next.checkpointConsumed === chunk.checkpointConsumed) return;
        this.ledger.chunks.set(assignment.chunkId, { ...chunk, ...next });
        this.record("checkpoint_reached", {
          workerId: channelWorkerId, chunkId: assignment.chunkId,
          attemptToken: assignment.attemptToken, detail: "1 registro procesado",
        });
      } catch (error) {
        this.failRun(String(error));
        return;
      }
      this.emit();
      return;
    }

    if (data.type === "ERROR") {
      if (!hasExactKeys(data, [
        "runId", "workerId", "chunkId", "attemptToken", "type", "detail",
      ]) || typeof data.detail !== "string") {
        this.failRun("Protocolo: ERROR inválido");
        return;
      }
      this.record("worker_reported_error", {
        workerId: channelWorkerId, chunkId: assignment.chunkId,
        attemptToken: assignment.attemptToken, detail: data.detail,
      });
      this.handleWorkerLoss(channelWorkerId, "terminate");
      return;
    }

    if (data.type !== "RESULT" || !hasExactKeys(data, [
      "runId", "workerId", "chunkId", "attemptToken", "type", "result",
    ])) {
      this.failRun("Protocolo: tipo o propiedades de mensaje desconocidos");
      return;
    }

    try {
      if (!isObject(data.result) || !hasExactKeys(data.result, ["records", "aggregates"]) ||
          !Array.isArray(data.result.records) || !isObject(data.result.aggregates)) {
        throw new TypeError("RESULT con payload inválido");
      }
      const records = data.result.records as SeismicEvent[];
      const aggregates = data.result.aggregates as unknown as Aggregates;
      const originals = this.chunkRecords.get(assignment.chunkId);
      if (!originals) throw new Error("No existe el lote original");
      assertReturnedRecords(new Map(originals.map(row => [row.id, row])), records);

      const recomputed = aggregateEvents(records);
      if (!sameJson(recomputed, aggregates)) {
        throw new Error("Agregados del Worker no coinciden con sus registros");
      }
      advancePhase(chunk, "RESULT");
      const result = { records, aggregates };
      this.ledger.chunks.set(assignment.chunkId, {
        status: "committed",
        assignment: chunk.assignment,
        result,
      });
      this.pendingProbes.delete(channelWorkerId);
      this.ledger.workers[channelWorkerId] = "idle";
      this.record("chunk_committed", {
        workerId: channelWorkerId, chunkId: assignment.chunkId,
        attemptToken: assignment.attemptToken,
        detail: records.length + " registros confirmados",
      });
    } catch (error) {
      this.failRun("Integridad o protocolo: " + String(error));
      return;
    }
    if ([...this.ledger.chunks.values()].every(state => state.status === "committed")) {
      this.verifyComplete();
    } else {
      this.dispatchAvailable();
    }
  }

  private dispatchAvailable(): void {
    if (!this.ledger || !this.slot || this.slot.status !== "running") return;

    for (const workerId of WORKER_IDS) {
      if (this.ledger.workers[workerId] !== "idle") continue;
      const worker = this.workerForSend(workerId);
      if (!worker) return;
      const queued = [...this.ledger.chunks.entries()].find(([, state]) => state.status === "queued");
      if (!queued) continue;
      const [chunkId, state] = queued;
      if (state.status !== "queued") continue;
      const attemptToken = state.lastToken + 1;
      if (!Number.isSafeInteger(attemptToken) || attemptToken > 2) {
        this.ledger.chunks.set(chunkId, {
          status: "failed", lastToken: state.lastToken, reason: "Intentos agotados",
        });
        this.failRun("Intentos agotados para el lote " + chunkId);
        return;
      }

      const assignment: Assignment = {
        runId: this.slot.runId,
        workerId,
        chunkId,
        attemptToken,
      };
      const pauseAfterFirst = this.options.pauseOn?.workerId === workerId &&
        this.options.pauseOn.chunkId === chunkId && attemptToken === 1;
      this.ledger.chunks.set(chunkId, {
        status: "assigned",
        assignment,
        ...initialPhase(pauseAfterFirst),
      });
      this.ledger.workers[workerId] = "busy";
      this.record("chunk_assigned", {
        workerId, chunkId, attemptToken,
        detail: pauseAfterFirst ? "checkpoint de demostración solicitado" : undefined,
      });

      try {
        worker.postMessage({
          ...assignment,
          type: "ASSIGN",
          events: this.chunkRecords.get(chunkId) ?? [],
          pauseAfterFirst,
        });
      } catch (error) {
        this.record("assignment_send_failed", {
          workerId, chunkId, attemptToken, detail: String(error),
        });
        this.handleWorkerLoss(workerId, "terminate");
        return;
      }
    }

    if ([...this.ledger.chunks.values()].every(state => state.status === "committed")) {
      this.verifyComplete();
      return;
    }
    this.emit();
  }

  private verifyComplete(): void {
    if (!this.ledger || !this.slot || this.slot.status !== "running") return;
    if (![...this.ledger.chunks.values()].every(state => state.status === "committed")) return;
    const ledger = this.ledger;
    const expected = this.expectedReference;
    if (!expected) {
      this.failRun("No se cargó la referencia científica");
      return;
    }

    this.record("verification_started", { detail: "Cobertura, agregados, estadísticas y hashes" });
    void verifyCommittedRun(
      () => this.slot,
      () => this.closeWorkers(),
      async () => {
        const committed = [...ledger.chunks.entries()]
          .sort(([left], [right]) => left - right)
          .map(([, state]) => {
            if (state.status !== "committed") throw new Error("Lote sin confirmar durante Reduce");
            return state.result;
          });
        const records = committed.flatMap(result => [...result.records]);
        const partials = committed.map(result => result.aggregates);
        const combined = combineAggregates(partials);
        const fromRecords = aggregateEvents(records);
        if (!sameJson(combined, fromRecords)) {
          throw new Error("La combinación de parciales no coincide con los registros consolidados");
        }

        const verification = await verifyReference(records, expected);
        if (!verification.verified) {
          const first = verification.differences[0];
          throw new Error(
            "Referencia divergente en " + first.path +
            " · esperado=" + JSON.stringify(first.expected) +
            " · obtenido=" + JSON.stringify(first.actual),
          );
        }
        const independent = await buildReference(records);
        if (!sameJson(independent, verification.actual)) {
          throw new Error("Las dos rutas de referencia no coinciden");
        }
        return verification.actual;
      },
      (run, outcome) => {
        run.status = outcome.status;
        if (outcome.status === "verified") {
          this.finalResult = outcome.result;
          this.record("run_verified", { detail: "La salida coincide con la referencia Python" });
        } else {
          run.failure = outcome.failure;
          this.record("run_failed", { detail: outcome.failure });
        }
        this.emit();
      },
    );
    this.emit();
  }

  private failRun(reason: string): void {
    if (!this.slot || this.slot.status === "verified" || this.slot.status === "failed") return;
    this.slot.status = "failed";
    this.slot.failure = reason;
    this.record("run_failed", { detail: reason });
    this.closeWorkers();
    this.emit();
  }

  private closeWorker(workerId: WorkerId): void {
    const channel = this.channels.get(workerId);
    const worker = this.workers.get(workerId);
    this.pendingProbes.delete(workerId);
    this.channels.delete(workerId);
    this.workers.delete(workerId);
    if (channel) channel.close();
    else if (worker) worker.terminate();
  }

  private closeWorkers(): void {
    for (const workerId of WORKER_IDS) this.closeWorker(workerId);
    if (!this.ledger) return;
    this.ledger.workers.A = "terminated";
    this.ledger.workers.B = "terminated";
    for (const [chunkId, chunk] of this.ledger.chunks) {
      if (chunk.status !== "assigned") continue;
      this.ledger.chunks.set(chunkId, {
        status: "failed",
        lastToken: chunk.assignment.attemptToken,
        reason: this.slot?.failure ?? "Corrida cerrada",
      });
    }
  }

  private record(
    type: string,
    fields: Omit<CoordinatorEvent, "sequence" | "atUtc" | "type"> = {},
  ): void {
    this.sequence++;
    this.history.push({
      sequence: this.sequence,
      atUtc: new Date().toISOString(),
      type,
      ...fields,
    });
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    if (!snapshot) return;
    const report = (error: unknown) => {
      console.error("Error en onUpdate del coordinador", {
        runId: snapshot.runId, status: snapshot.status, error,
      });
    };
    try {
      // Invocar de forma síncrona y observar también los rechazos de consumidores asíncronos.
      void Promise.resolve(this.onUpdate(snapshot)).catch(report);
    } catch (error) {
      report(error);
    }
  }
}
