import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { afterEach, expect, test, vi } from "vitest";
import type { ReferenceV1, SeismicEvent } from "../../src/domain/catalog";
import type { CoordinatorToWorker, WorkerId } from "../../src/workers/protocol";
import { aggregateEvents, buildReference } from "../../src/domain/scientific-engine";
import { SeismicCoordinator } from "../../src/coordinator/engine";
import type { CoordinatorOptions, CoordinatorSnapshot } from "../../src/coordinator/engine";
import fixture from "../parity_fixture.json";

class FakeWorker extends EventTarget {
  readonly messages: unknown[] = [];
  terminated = false;

  postMessage(message: unknown): void {
    if (this.terminated) throw new Error("Worker terminado");
    this.messages.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  send(data: unknown): void {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

function assigned(worker: FakeWorker): Extract<CoordinatorToWorker, { type: "ASSIGN" }> {
  const message = worker.messages.find(
    (item): item is Extract<CoordinatorToWorker, { type: "ASSIGN" }> =>
      typeof item === "object" && item !== null && "type" in item && item.type === "ASSIGN",
  );
  if (!message) throw new Error("No se encontró ASSIGN");
  return message;
}

function emitResult(
  worker: FakeWorker,
  command: Extract<CoordinatorToWorker, { type: "ASSIGN" }>,
  records = command.events,
): void {
  worker.send({
    runId: command.runId,
    workerId: command.workerId,
    chunkId: command.chunkId,
    attemptToken: command.attemptToken,
    type: "RESULT",
    result: {
      records,
      aggregates: aggregateEvents(records),
    },
  });
}

const events = fixture.events as unknown as readonly SeismicEvent[];

afterEach(() => vi.restoreAllMocks());

test("recupera un lote tras terminar físicamente A y verifica la referencia completa", async () => {
  const workers = new Map<WorkerId, FakeWorker>();
  const coordinator = new SeismicCoordinator((id) => {
    const worker = new FakeWorker();
    workers.set(id, worker);
    return worker as unknown as Worker;
  });
  const expected = await buildReference(events);

  coordinator.start(events, expected, {
    chunkSize: 5,
    pauseOn: { workerId: "A", chunkId: 0 },
    runId: "m2-crash-recovery",
  });

  const a = workers.get("A");
  const b = workers.get("B");
  if (!a || !b) throw new Error("No se crearon los dos Workers");
  const assignA = assigned(a);
  const assignB = assigned(b);
  expect(assignA.chunkId).toBe(0);
  expect(assignA.pauseAfterFirst).toBe(true);
  expect(assignB.chunkId).toBe(1);

  a.send({
    runId: assignA.runId,
    workerId: "A",
    chunkId: 0,
    attemptToken: 1,
    type: "CHECKPOINT",
    processed: 1,
  });
  expect(coordinator.getSnapshot()?.chunks.find(chunk => chunk.chunkId === 0)?.phase).toBe("paused");

  emitResult(b, assignB);
  expect(coordinator.getSnapshot()?.committedEvents).toBe(5);

  coordinator.terminateWorker("A");
  expect(a.terminated).toBe(true);
  const recovered = b.messages.filter(
    (item): item is Extract<CoordinatorToWorker, { type: "ASSIGN" }> =>
      typeof item === "object" && item !== null && "type" in item && item.type === "ASSIGN",
  ).at(-1);
  expect(recovered?.chunkId).toBe(0);
  expect(recovered?.attemptToken).toBe(2);
  expect(recovered?.pauseAfterFirst).toBe(false);
  if (!recovered) throw new Error("No se reasignó el lote perdido");

  const beforeLateResult = coordinator.getSnapshot();
  emitResult(a, assignA);
  expect(coordinator.getSnapshot()).toEqual(beforeLateResult);

  emitResult(b, recovered);
  await vi.waitFor(() => expect(coordinator.getSnapshot()?.status).toBe("verified"));

  const snapshot = coordinator.getSnapshot();
  expect(snapshot?.committedEvents).toBe(10);
  expect(snapshot?.result?.integrity.recordsHash).toBe(expected.integrity.recordsHash);
  expect(snapshot?.result?.integrity.aggregatesHash).toBe(expected.integrity.aggregatesHash);
  expect(snapshot?.history.some(event => event.type === "worker_lost")).toBe(true);
  expect(snapshot?.history.some(event => event.type === "chunk_committed" && event.attemptToken === 2)).toBe(true);
  expect(b.terminated).toBe(true);
});

test("RESUME conserva el intento y completa un checkpoint sin reasignar el lote", async () => {
  const workers = new Map<WorkerId, FakeWorker>();
  const coordinator = new SeismicCoordinator(id => {
    const worker = new FakeWorker();
    workers.set(id, worker);
    return worker as unknown as Worker;
  });
  const expected = await buildReference(events);
  coordinator.start(events, expected, {
    chunkSize: 10,
    pauseOn: { workerId: "A", chunkId: 0 },
    runId: "m2-resume",
  });
  const a = workers.get("A");
  if (!a) throw new Error("No existe A");
  const command = assigned(a);

  a.send({
    runId: command.runId,
    workerId: "A",
    chunkId: 0,
    attemptToken: 1,
    type: "CHECKPOINT",
    processed: 1,
  });
  coordinator.resumeWorker("A");
  expect(a.messages.some(message =>
    typeof message === "object" && message !== null && "type" in message && message.type === "RESUME",
  )).toBe(true);

  emitResult(a, command);
  await vi.waitFor(() => expect(coordinator.getSnapshot()?.status).toBe("verified"));
  expect(coordinator.getSnapshot()?.chunks[0]?.attemptToken).toBe(1);
});

function startH04(runId: string, pauseA = false) {
  const workers = new Map<WorkerId, FakeWorker>();
  const coordinator = new SeismicCoordinator(id => {
    const worker = new FakeWorker();
    workers.set(id, worker);
    return worker as unknown as Worker;
  });
  const expected = fixture.expected as ReferenceV1;
  coordinator.start(events, expected, {
    chunkSize: 5,
    pauseOn: pauseA ? { workerId: "A", chunkId: 0 } : undefined,
    runId,
  });

  const a = workers.get("A");
  const b = workers.get("B");
  if (!a || !b) throw new Error("No se crearon los dos Workers");
  const assignmentA = assigned(a);
  const assignmentB = assigned(b);
  return { coordinator, a, b, assignmentA, assignmentB, expected };
}

test.each(["terminate", "error", "messageerror"] as const)("H-04: perder B en reposo (%s) conserva el lote y los commits previos", async reason => {
  const { coordinator, a, b, assignmentA, assignmentB, expected } = startH04("m2-idle-" + reason, true);
  expect(assignmentA).toMatchObject({ chunkId: 0, attemptToken: 1, pauseAfterFirst: true });
  expect(assignmentB).toMatchObject({ chunkId: 1, attemptToken: 1 });
  const { runId, workerId, chunkId, attemptToken } = assignmentA;
  const identity = { runId, workerId, chunkId, attemptToken };
  a.send({ ...identity, type: "CHECKPOINT", processed: 1 });
  emitResult(b, assignmentB);
  const before = coordinator.getSnapshot();
  expect(before).toMatchObject({
    status: "running",
    workers: { A: "busy", B: "idle" },
    totalEvents: 10,
    totalChunks: 2,
    committedEvents: 5,
    chunks: [
      { chunkId: 0, status: "assigned", workerId: "A", attemptToken: 1, phase: "paused" },
      { chunkId: 1, status: "committed", workerId: "B", attemptToken: 1 },
    ],
  });

  if (reason === "terminate") coordinator.terminateWorker("B");
  else b.dispatchEvent(new Event(reason));
  expect(b.terminated).toBe(true);
  expect(a.terminated).toBe(false);
  const after = coordinator.getSnapshot();
  expect(after).toMatchObject({
    status: "running", workers: { A: "busy", B: "terminated" }, committedEvents: 5, failure: undefined,
  });
  expect(after?.chunks).toEqual(before?.chunks);
  expect(a.messages).toEqual([assignmentA]);
  expect(b.messages).toEqual([assignmentB]);
  expect(after?.history.filter(event => event.type === "worker_lost")).toEqual([
    expect.objectContaining({ workerId: "B", detail: reason }),
  ]);

  coordinator.resumeWorker("A");
  expect(a.messages).toEqual([assignmentA, { ...identity, type: "RESUME" }]);
  emitResult(a, assignmentA);
  await vi.waitFor(() => expect(coordinator.getSnapshot()?.status).toBe("verified"));
  const verified = coordinator.getSnapshot();
  expect(verified).toMatchObject({
    committedEvents: 10,
    workers: { A: "terminated", B: "terminated" },
    result: expected,
  });
  expect(verified?.history.filter(event => event.type === "chunk_committed")).toMatchObject([
    { workerId: "B", chunkId: 1, attemptToken: 1 },
    { workerId: "A", chunkId: 0, attemptToken: 1 },
  ]);
  expect(a.terminated).toBe(true);
});

test("H-04: perder B en reposo y luego A con trabajo pendiente falla y conserva el commit", () => {
  const { coordinator, a, b, assignmentA, assignmentB } = startH04("m2-both-lost");
  emitResult(b, assignmentB);
  expect(coordinator.getSnapshot()).toMatchObject({
    status: "running", workers: { A: "busy", B: "idle" }, committedEvents: 5,
  });

  coordinator.terminateWorker("B");
  const pending = coordinator.getSnapshot();
  expect(pending).toMatchObject({
    status: "running", workers: { A: "busy", B: "terminated" }, committedEvents: 5,
    chunks: [
      { chunkId: 0, status: "assigned", workerId: "A", attemptToken: 1, phase: "processing" },
      { chunkId: 1, status: "committed", workerId: "B", attemptToken: 1 },
    ],
  });
  expect(a.terminated).toBe(false);

  a.dispatchEvent(new Event("error"));
  const failed = coordinator.getSnapshot();
  expect(failed).toMatchObject({
    status: "failed", failure: "Recuperación agotada: error", result: undefined,
    workers: { A: "terminated", B: "terminated" }, committedEvents: 5,
    chunks: [{ chunkId: 0, status: "failed" }, { chunkId: 1, status: "committed" }],
  });
  expect(failed?.chunks[1]).toEqual(pending?.chunks[1]);
  expect(a.terminated).toBe(true);
  expect(b.terminated).toBe(true);
  expect(a.messages).toEqual([assignmentA]);
  expect(b.messages).toEqual([assignmentB]);
  expect(failed?.history.filter(event => event.type === "chunk_committed")).toEqual([
    expect.objectContaining({ workerId: "B", chunkId: 1, attemptToken: 1 }),
  ]);
  expect(failed?.history.filter(event => event.type === "worker_lost")).toMatchObject([
    { workerId: "B", detail: "terminate" }, { workerId: "A", detail: "error" },
  ]);
  expect(failed?.history.filter(event => event.type === "run_failed")).toHaveLength(1);
  expect(failed?.history.some(event => event.type === "verification_started" || event.type === "run_verified")).toBe(false);
});

test("H-04: el cierre y los errores tardíos tras el último commit conservan la verificación", async () => {
  const { coordinator, a, b, assignmentA, assignmentB, expected } = startH04("m2-close-while-verifying");
  const pending = Promise.withResolvers<void>();
  const nativeDigest = crypto.subtle.digest.bind(crypto.subtle);
  const digest = vi.spyOn(crypto.subtle, "digest").mockImplementationOnce(
    (...args) => pending.promise.then(() => nativeDigest(...args)),
  );
  try {
    emitResult(b, assignmentB);
    emitResult(a, assignmentA);
    const verifying = coordinator.getSnapshot();
    expect(digest).toHaveBeenCalledTimes(1);
    expect(verifying).toMatchObject({
      status: "verifying", committedEvents: 10, workers: { A: "terminated", B: "terminated" },
    });
    expect(a.terminated).toBe(true);
    expect(b.terminated).toBe(true);

    a.dispatchEvent(new Event("error"));
    b.dispatchEvent(new Event("messageerror"));
    expect(coordinator.getSnapshot()).toEqual(verifying);

    pending.resolve();
    await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({
      status: "verified", result: expected, failure: undefined, committedEvents: 10,
    }));
    const history = coordinator.getSnapshot()?.history ?? [];
    expect(history.filter(event => event.type === "run_verified")).toHaveLength(1);
    expect(history.some(event => event.type === "worker_lost" || event.type === "run_failed")).toBe(false);
  } finally {
    pending.resolve();
    digest.mockRestore();
  }
});

test("descarta un RESULT tardío y no libera la asignación vigente", async () => {
  const workers = new Map<WorkerId, FakeWorker>();
  const coordinator = new SeismicCoordinator(id => {
    const worker = new FakeWorker();
    workers.set(id, worker);
    return worker as unknown as Worker;
  });
  const expected = await buildReference(events);
  coordinator.start(events, expected, { chunkSize: 10, runId: "m2-stale" });
  const a = workers.get("A");
  if (!a) throw new Error("No existe A");
  const command = assigned(a);

  a.send({
    runId: command.runId,
    workerId: "A",
    chunkId: command.chunkId,
    attemptToken: command.attemptToken + 1,
    type: "RESULT",
    result: { records: command.events, aggregates: aggregateEvents(command.events) },
  });
  expect(coordinator.getSnapshot()?.chunks[0]?.status).toBe("assigned");
  expect(coordinator.getSnapshot()?.history.some(event => event.type === "stale_message_rejected")).toBe(true);

  emitResult(a, command);
  await vi.waitFor(() => expect(coordinator.getSnapshot()?.status).toBe("verified"));
});

test("rechaza resultados con registros o agregados alterados antes del commit", async () => {
  const workers = new Map<WorkerId, FakeWorker>();
  const coordinator = new SeismicCoordinator(id => {
    const worker = new FakeWorker();
    workers.set(id, worker);
    return worker as unknown as Worker;
  });
  const expected = await buildReference(events);
  coordinator.start(events, expected, { chunkSize: 10, runId: "m2-integrity" });
  const a = workers.get("A");
  if (!a) throw new Error("No existe A");
  const command = assigned(a);
  const corrupted = command.events.map((row, index) =>
    index === 0 ? { ...row, place: (row.place ?? "") + " alterado" } : row,
  );
  a.send({
    runId: command.runId,
    workerId: "A",
    chunkId: command.chunkId,
    attemptToken: command.attemptToken,
    type: "RESULT",
    result: { records: corrupted, aggregates: aggregateEvents(command.events) },
  });
  expect(coordinator.getSnapshot()?.status).toBe("failed");
  expect(coordinator.getSnapshot()?.committedEvents).toBe(0);
});

function terminalEvents(snapshot: CoordinatorSnapshot) {
  return snapshot.history.filter(event =>
    ["run_disposed", "run_failed", "run_verified"].includes(event.type),
  ).map(event => event.type);
}

function verificationHarness(onUpdate?: (snapshot: CoordinatorSnapshot) => void) {
  const workers = new Map<WorkerId, FakeWorker>();
  const updates: CoordinatorSnapshot[] = [];
  const coordinator = new SeismicCoordinator(id => {
    const worker = new FakeWorker();
    workers.set(id, worker);
    return worker as unknown as Worker;
  }, snapshot => {
    updates.push(snapshot);
    return onUpdate?.(snapshot);
  });
  const expected = fixture.expected as ReferenceV1;

  const sha256 = (source: BufferSource): ArrayBuffer => {
    const bytes = ArrayBuffer.isView(source)
      ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
      : new Uint8Array(source);
    return new Uint8Array(createHash("sha256").update(bytes).digest()).buffer;
  };
  const digest = vi.spyOn(crypto.subtle, "digest").mockImplementation(
    async (_algorithm, source) => sha256(source),
  );

  function holdNextDigest() {
    let bytes: ArrayBuffer | undefined;
    const deferred = Promise.withResolvers<ArrayBuffer>();
    const started = Promise.withResolvers<void>();
    digest.mockImplementationOnce((_algorithm, source) => {
      bytes = sha256(source);
      started.resolve();
      return deferred.promise;
    });
    return {
      started: started.promise,
      async settle(action: "resolve" | "reject" = "resolve") {
        if (!bytes) throw new Error("La verificación todavía no llamó a digest");
        if (action === "reject") deferred.reject(new Error("digest interrumpido"));
        else deferred.resolve(bytes);
        // Drenar las continuaciones. Los demás digests del doble se resuelven sin I/O.
        await setImmediate();
      },
    };
  }

  return {
    coordinator, digest, expected, holdNextDigest, updates,
    start(runId = "original") {
      coordinator.start(events, expected, { chunkSize: events.length, runId });
    },
    commit(records?: readonly SeismicEvent[]) {
      const worker = workers.get("A");
      if (!worker) throw new Error("No existe el Worker A");
      emitResult(worker, assigned(worker), records);
    },
    snapshot() {
      const snapshot = coordinator.getSnapshot();
      if (!snapshot) throw new Error("No existe la corrida");
      return snapshot;
    },
  };
}

test.each(["resolve", "reject"] as const)(
  "T1/T2: cancelar durante verifying descarta el digest (%s)",
  async action => {
    const run = verificationHarness();
    const pending = run.holdNextDigest();
    run.start();
    run.commit();
    expect(run.snapshot().status).toBe("verifying");
    run.coordinator.dispose();
    const cancelled = run.snapshot();
    const emissions = run.updates.length;
    expect(cancelled.status).toBe("failed");
    expect(cancelled.result).toBeUndefined();
    expect(terminalEvents(cancelled)).toEqual(["run_disposed"]);

    await pending.settle(action);
    expect(run.snapshot()).toEqual(cancelled);
    expect(run.updates).toHaveLength(emissions);
  },
);

test.each(["nueva", "original"])("T3: el digest anterior no publica en la corrida %s", async runId => {
  const run = verificationHarness();
  const previous = run.holdNextDigest();
  run.start();
  run.commit();
  expect(run.snapshot().status).toBe("verifying");

  const current = run.holdNextDigest();
  run.start(runId);
  run.commit();
  const verifying = run.snapshot();
  const emissions = run.updates.length;
  expect(verifying).toMatchObject({ runId, status: "verifying" });
  expect(verifying.result).toBeUndefined();

  await previous.settle();
  expect(run.snapshot()).toEqual(verifying);
  expect(run.updates).toHaveLength(emissions);
  await current.settle();
  expect(run.snapshot()).toMatchObject({ runId, status: "verified", result: run.expected });
  expect(terminalEvents(run.snapshot())).toEqual(["run_verified"]);
});

test.each([
  { runId: "nueva", status: "running" },
  { runId: "nueva", status: "verifying" },
  { runId: "original", status: "running" },
  { runId: "original", status: "verifying" },
])("T3: rechazo obsoleto con $runId en $status", async ({ runId, status }) => {
  const run = verificationHarness();
  const previous = run.holdNextDigest();
  run.start();
  run.commit();

  run.start(runId);
  const current = run.holdNextDigest();
  if (status === "verifying") run.commit();
  const snapshot = run.snapshot();
  const emissions = run.updates.length;
  expect(snapshot).toMatchObject({ runId, status, result: undefined, failure: undefined });

  await previous.settle("reject");
  expect(run.snapshot()).toEqual(snapshot);
  expect(run.updates).toHaveLength(emissions);

  if (status === "running") run.commit();
  await current.settle();
  expect(run.snapshot()).toMatchObject({ runId, status: "verified", result: run.expected });
  expect(terminalEvents(run.snapshot())).toEqual(["run_verified"]);
});

test.each(["running", "verifying"] as const)("T4: dispose es idempotente desde %s", async state => {
  const run = verificationHarness();
  const pending = state === "verifying" ? run.holdNextDigest() : undefined;
  run.start();
  if (pending) run.commit();
  expect(run.snapshot().status).toBe(state);

  const emissions = run.updates.length;
  run.coordinator.dispose();
  const cancelled = run.snapshot();
  run.coordinator.dispose();
  run.coordinator.dispose();
  await pending?.settle();
  expect(cancelled.status).toBe("failed");
  expect(run.snapshot()).toEqual(cancelled);
  expect(terminalEvents(cancelled)).toEqual(["run_disposed"]);
  expect(run.updates).toHaveLength(emissions + 1);
});

test.each(["verified", "digest", "integridad"] as const)(
  "T4: dispose conserva el estado terminal (%s)",
  async cause => {
    const run = verificationHarness();
    run.start();
    if (cause === "integridad") {
      run.commit(events.map((event, i) => i === 0 ? { ...event, place: "alterado" } : event));
      expect(run.snapshot().failure).toContain("Registro alterado");
    } else {
      const pending = run.holdNextDigest();
      run.commit();
      await pending.settle(cause === "digest" ? "reject" : "resolve");
    }

    const before = run.snapshot();
    const emissions = run.updates.length;
    expect(before.status).toBe(cause === "verified" ? "verified" : "failed");
    expect(terminalEvents(before)).toEqual([cause === "verified" ? "run_verified" : "run_failed"]);
    run.coordinator.dispose();
    run.coordinator.dispose();
    expect(run.snapshot()).toEqual(before);
    expect(run.updates).toHaveLength(emissions);
  },
);

test("T5: las llamadas duplicadas publican una sola verificación", async () => {
  const run = verificationHarness();
  const pending = run.holdNextDigest();
  run.start();
  run.commit();
  run.coordinator["verifyComplete"]();
  run.coordinator["verifyComplete"]();
  expect(run.digest).toHaveBeenCalledTimes(1);

  await pending.settle();
  const snapshot = run.snapshot();
  expect(snapshot).toMatchObject({ status: "verified", result: run.expected });
  expect(snapshot.history.filter(event => event.type === "verification_started")).toHaveLength(1);
  expect(terminalEvents(snapshot)).toEqual(["run_verified"]);
  expect(run.updates.filter(update => update.status === "verified")).toEqual([snapshot]);
  run.coordinator["verifyComplete"]();
  expect(run.snapshot()).toEqual(snapshot);
});

test.each(["dispose", "nueva", "original"] as const)("T6: onUpdate reentra durante verifying (%s)", async action => {
  let reenteredOnce = false;
  const run = verificationHarness(snapshot => {
    if (snapshot.status !== "verifying" || reenteredOnce) return;
    reenteredOnce = true;
    if (action === "dispose") run.coordinator.dispose();
    else run.start(action);
  });
  const pending = run.holdNextDigest();
  run.start();
  run.commit();
  const reentered = run.snapshot();
  const emissions = run.updates.length;
  if (action === "dispose") {
    expect(reentered.status).toBe("failed");
    expect(terminalEvents(reentered)).toEqual(["run_disposed"]);
  } else {
    expect(reentered).toMatchObject({ runId: action, status: "running", committedEvents: 0 });
    expect(terminalEvents(reentered)).toEqual([]);
  }
  expect(reentered.result).toBeUndefined();
  await pending.settle();
  expect(run.snapshot()).toEqual(reentered);
  expect(run.updates).toHaveLength(emissions);
  run.coordinator.dispose();
});

test("T6: dispose reentrante durante start cancela antes del despacho", () => {
  const run = verificationHarness(snapshot => {
    if (snapshot.status === "running") run.coordinator.dispose();
  });
  run.start();
  expect(run.snapshot().workers).toEqual({ A: "terminated", B: "terminated" });
  expect(run.snapshot().history.some(event => event.type === "chunk_assigned")).toBe(false);
  expect(terminalEvents(run.snapshot())).toEqual(["run_disposed"]);
  expect(run.updates.map(snapshot => snapshot.status)).toEqual(["running", "failed"]);
});

test("T6: un start reentrante recibe solo sus propias notificaciones y asignaciones", () => {
  const run = verificationHarness(snapshot => {
    if (snapshot.runId === "original") run.start("nueva");
  });
  run.start();
  const currentUpdates = run.updates.filter(update => update.runId === "nueva");
  expect(currentUpdates).toHaveLength(2);
  expect(run.snapshot().history.filter(event => event.type === "chunk_assigned")).toHaveLength(1);
  run.coordinator.dispose();
});

test.each(["verified", "failed"] as const)("T6: onUpdate sustituye la corrida desde %s", async status => {
  const run = verificationHarness(snapshot => {
    if (snapshot.runId === "original" && snapshot.status === status) run.start("nueva");
  });
  const pending = run.holdNextDigest();
  run.start();
  run.commit();
  await pending.settle(status === "failed" ? "reject" : "resolve");

  const previous = run.updates.filter(update => update.runId === "original" && update.status === status);
  expect(previous).toHaveLength(1);
  expect(terminalEvents(previous[0])).toEqual([status === "verified" ? "run_verified" : "run_failed"]);
  expect(run.updates.filter(update => update.runId === "nueva")).toHaveLength(2);
  expect(run.snapshot()).toMatchObject({ runId: "nueva", status: "running", result: undefined, failure: undefined });
  expect(terminalEvents(run.snapshot())).toEqual([]);
  run.coordinator.dispose();
});

test.each([
  { status: "verified", mode: "throw" },
  { status: "verified", mode: "reject" },
  { status: "failed", mode: "throw" },
  { status: "failed", mode: "reject" },
])("R-02: excepción de onUpdate en $status ($mode)", async ({ status, mode }) => {
  const error = new Error("interfaz desconectada");
  const report = vi.spyOn(console, "error").mockImplementation(() => {});
  const run = verificationHarness(snapshot => {
    if (snapshot.status !== status) return;
    if (mode === "throw") throw error;
    return Promise.reject(error);
  });
  const pending = run.holdNextDigest();
  run.start();
  run.commit();
  await pending.settle(status === "failed" ? "reject" : "resolve");

  const snapshot = run.snapshot();
  expect(snapshot).toMatchObject(status === "verified"
    ? { status, result: run.expected, failure: undefined }
    : { status, result: undefined, failure: "Error: digest interrumpido" });
  expect(run.updates.filter(update => update.status === status)).toEqual([snapshot]);
  expect(terminalEvents(snapshot)).toEqual([status === "verified" ? "run_verified" : "run_failed"]);
  expect(report).toHaveBeenCalledExactlyOnceWith("Error en onUpdate del coordinador", {
    runId: "original", status, error,
  });
});

test("R-02: un error del observador en el checkpoint permite reanudar y verificar", async () => {
  const error = new Error("interfaz desconectada durante el checkpoint");
  const report = vi.spyOn(console, "error").mockImplementation(() => {});
  const workers = new Map<WorkerId, FakeWorker>();
  const coordinator = new SeismicCoordinator(id => {
    const worker = new FakeWorker();
    workers.set(id, worker);
    return worker as unknown as Worker;
  }, snapshot => {
    if (snapshot.chunks[0]?.phase === "paused") throw error;
  });
  const expected = fixture.expected as ReferenceV1;
  coordinator.start(events, expected, { runId: "checkpoint", pauseOn: { workerId: "A", chunkId: 0 } });
  const worker = workers.get("A");
  if (!worker) throw new Error("No existe el Worker A");
  const { runId, workerId, chunkId, attemptToken } = assigned(worker);
  worker.send({ runId, workerId, chunkId, attemptToken, type: "CHECKPOINT", processed: 1 });
  expect(coordinator.getSnapshot()?.chunks[0]?.phase).toBe("paused");
  expect(report).toHaveBeenCalledExactlyOnceWith("Error en onUpdate del coordinador", {
    runId, status: "running", error,
  });

  coordinator.resumeWorker("A");
  emitResult(worker, assigned(worker));
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({ status: "verified", result: expected }));
});

test("cancelar durante el segundo digest descarta el desenlace", async () => {
  const run = verificationHarness();
  run.start();
  run.commit();
  expect(run.digest).toHaveBeenCalledTimes(1);
  const second = run.holdNextDigest();
  await second.started;
  expect(run.digest).toHaveBeenCalledTimes(2);
  expect(run.snapshot().status).toBe("verifying");

  run.coordinator.dispose();
  const cancelled = run.snapshot();
  const emissions = run.updates.length;
  await second.settle();
  expect(cancelled).toMatchObject({ status: "failed", result: undefined });
  expect(run.snapshot()).toEqual(cancelled);
  expect(terminalEvents(cancelled)).toEqual(["run_disposed"]);
  expect(run.updates).toHaveLength(emissions);
});

test("un digest rechazado en la corrida vigente publica un solo fallo", async () => {
  const run = verificationHarness();
  const pending = run.holdNextDigest();
  run.start();
  run.commit();
  await pending.settle("reject");
  const snapshot = run.snapshot();
  expect(snapshot).toMatchObject({ status: "failed", failure: "Error: digest interrumpido" });
  expect(snapshot.result).toBeUndefined();
  expect(terminalEvents(snapshot)).toEqual(["run_failed"]);
  expect(run.updates.filter(update => update.status === "failed")).toEqual([snapshot]);
});

function lifecycleHarness(
  onUpdate?: (snapshot: CoordinatorSnapshot) => void,
  create: (id: WorkerId) => FakeWorker = () => new FakeWorker(),
) {
  const workers = new Map<WorkerId, FakeWorker>();
  const factory = vi.fn((id: WorkerId) => {
    const worker = create(id);
    workers.set(id, worker);
    return worker as unknown as Worker;
  });
  return {
    coordinator: new SeismicCoordinator(factory, onUpdate),
    factory,
    worker: (id: WorkerId) => workers.get(id)!,
    expected: fixture.expected as ReferenceV1,
  };
}

test.each([
  ["catálogo", [{ ...events[0], lat: NaN }], fixture.expected, {}],
  ["chunkSize", events, fixture.expected, { chunkSize: Number.MAX_SAFE_INTEGER + 1 }],
  ["runId vacío", events, fixture.expected, { runId: " " }],
  ["runId no textual", events, fixture.expected, { runId: 42 }],
  ["esquema", events, { ...fixture.expected, schemaVersion: "2" }, {}],
  ["estadística", events, { ...fixture.expected, statistics: { ...fixture.expected.statistics, meanDepthKm: Infinity } }, {}],
  ["conteos", events, { ...fixture.expected, monthlyCounts: { "2024-01": -1 } }, {}],
  ["hash", events, { ...fixture.expected, integrity: { ...fixture.expected.integrity, recordsHash: "invalido" } }, {}],
  ["Worker de pausa", events, fixture.expected, { pauseOn: { workerId: "C", chunkId: 0 } }],
  ["lote de pausa", events, fixture.expected, { pauseOn: { workerId: "A", chunkId: 1 } }],
] as const)("M2.3-A: preflight inválido (%s) conserva la corrida activa", async (_, input, reference, options) => {
  const { coordinator, factory, worker, expected } = lifecycleHarness();
  coordinator.start(events, expected, { runId: "activa", chunkSize: 5 });
  const before = coordinator.getSnapshot();
  expect(() => coordinator.start(input, reference as ReferenceV1, options as CoordinatorOptions)).toThrow();
  expect(coordinator.getSnapshot()).toEqual(before);
  expect(factory).toHaveBeenCalledTimes(2);
  expect(worker("A").terminated).toBe(false);
  expect(worker("B").terminated).toBe(false);
  emitResult(worker("A"), assigned(worker("A")));
  emitResult(worker("B"), assigned(worker("B")));
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({ status: "verified", result: expected }));
});

test("M2.3-A: reemplazar con el mismo runId descarta el resultado del Worker anterior", async () => {
  const { coordinator, factory, worker, expected } = lifecycleHarness();
  coordinator.start(events, expected, { runId: "reusado" });
  const previousA = worker("A");
  const previousB = worker("B");
  coordinator.start(events, expected, { runId: "reusado" });
  expect(previousA.terminated).toBe(true);
  expect(previousB.terminated).toBe(true);
  expect(factory).toHaveBeenCalledTimes(4);
  const before = coordinator.getSnapshot();
  emitResult(previousA, assigned(previousA));
  expect(coordinator.getSnapshot()).toEqual(before);
  emitResult(worker("A"), assigned(worker("A")));
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({ status: "verified", result: expected }));
});

test.each([
  ["workers", "instancia ausente"],
  ["channels", "canal ausente"],
] as const)("M2.3-B: registro incompleto en %s durante dispatch", async (registry, detail) => {
  const { coordinator, worker, expected } = lifecycleHarness(snapshot => {
    if (snapshot.history.some(event => event.type === "chunk_assigned")) return;
    coordinator[registry].delete("A");
  });
  coordinator.start(events, expected);
  expect(worker("A").terminated).toBe(true);
  expect(worker("A").messages).toEqual([]);
  expect(coordinator.getSnapshot()?.history).toContainEqual(expect.objectContaining({
    type: "worker_registry_fault", workerId: "A", detail,
  }));
  expect(coordinator.getSnapshot()?.history.filter(event => event.type === "chunk_assigned")).toEqual([
    expect.objectContaining({ workerId: "B", chunkId: 0, attemptToken: 1 }),
  ]);
  emitResult(worker("B"), assigned(worker("B")));
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({ status: "verified", result: expected }));
});

test.each(["missing", "send-error"] as const)("M2.3-B: RESUME sin entrega (%s) no confirma la transición", async failure => {
  const { coordinator, worker, expected } = lifecycleHarness();
  coordinator.start(events, expected, { pauseOn: { workerId: "A", chunkId: 0 } });
  const a = worker("A");
  const { runId, workerId, chunkId, attemptToken } = assigned(a);
  a.send({ runId, workerId, chunkId, attemptToken, type: "CHECKPOINT", processed: 1 });
  expect(coordinator.getSnapshot()?.chunks[0].phase).toBe("paused");
  let phaseDuringSend: string | undefined;
  if (failure === "missing") {
    coordinator["workers"].delete("A");
  } else {
    vi.spyOn(a, "postMessage").mockImplementationOnce(() => {
      phaseDuringSend = coordinator.getSnapshot()?.chunks[0].phase;
      throw new Error("envío rechazado");
    });
  }
  coordinator.resumeWorker("A");
  if (failure === "send-error") expect(phaseDuringSend).toBe("paused");
  const recovered = assigned(worker("B"));
  expect(a.terminated).toBe(true);
  expect(recovered).toMatchObject({ chunkId: 0, attemptToken: 2, pauseAfterFirst: false });
  const history = coordinator.getSnapshot()?.history ?? [];
  expect(history.some(event => event.type === "worker_resumed")).toBe(false);
  expect(history).toContainEqual(expect.objectContaining({
    type: failure === "missing" ? "worker_registry_fault" : "resume_send_failed", workerId: "A",
  }));
  emitResult(worker("B"), recovered);
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({ status: "verified", result: expected }));
});

test("M2.3-B: ASSIGN rechazado se reintenta una vez y retira el canal sin duplicar eventos", async () => {
  const a = new FakeWorker();
  vi.spyOn(a, "postMessage").mockImplementationOnce(() => { throw new Error("envío rechazado"); });
  const terminate = vi.spyOn(a, "terminate");
  const { coordinator, worker, expected } = lifecycleHarness(undefined, id => id === "A" ? a : new FakeWorker());
  coordinator.start(events, expected);
  const recovered = assigned(worker("B"));
  expect(recovered).toMatchObject({ chunkId: 0, attemptToken: 2 });
  expect(coordinator.getSnapshot()?.history).toContainEqual(expect.objectContaining({
    type: "assignment_send_failed", workerId: "A", attemptToken: 1,
  }));
  const before = coordinator.getSnapshot();
  a.dispatchEvent(new Event("error"));
  a.dispatchEvent(new Event("messageerror"));
  expect(() => coordinator.terminateWorker("A")).toThrow("no está activo");
  expect(terminate).toHaveBeenCalledTimes(1);
  expect(coordinator.getSnapshot()).toEqual(before);
  emitResult(worker("B"), recovered);
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({ status: "verified", result: expected }));
});

test.each([
  ["A", ["A"], "B"],
  ["B", ["B"], "A"],
  ["ambos", ["A", "B"], undefined],
] as const)("M2.3-B: falla WorkerFactory para %s", async (_, failed, survivor) => {
  const { coordinator, factory, worker, expected } = lifecycleHarness(undefined, id => {
    if (failed.some(workerId => workerId === id)) throw new Error("creación rechazada");
    return new FakeWorker();
  });
  coordinator.start(events, expected);
  expect(factory).toHaveBeenCalledTimes(2);
  const snapshot = coordinator.getSnapshot()!;
  expect(snapshot.history.filter(event => event.type === "worker_creation_failed").map(event => event.workerId)).toEqual(failed);
  for (const id of failed) expect(snapshot.workers[id]).toBe("terminated");
  if (!survivor) {
    expect(snapshot).toMatchObject({ status: "failed", failure: "No se pudo crear un Worker disponible" });
    expect(snapshot.chunks.every(chunk => chunk.status !== "assigned")).toBe(true);
    return;
  }
  expect(assigned(worker(survivor))).toMatchObject({ attemptToken: 1 });
  emitResult(worker(survivor), assigned(worker(survivor)));
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({ status: "verified", result: expected }));
});

test("M2.3-B: un fallo parcial de bindChannel desvincula y termina la instancia", async () => {
  const a = new FakeWorker();
  const add = a.addEventListener.bind(a);
  vi.spyOn(a, "addEventListener").mockImplementation((type, callback, options) => {
    if (type === "messageerror") throw new Error("vinculación rechazada");
    add(type, callback, options);
  });
  const remove = vi.spyOn(a, "removeEventListener");
  const terminate = vi.spyOn(a, "terminate");
  const { coordinator, worker, expected } = lifecycleHarness(undefined, id => id === "A" ? a : new FakeWorker());
  coordinator.start(events, expected);
  expect(remove).toHaveBeenCalledWith("message", expect.any(Function));
  expect(terminate).toHaveBeenCalledTimes(1);
  expect(coordinator["workers"].has("A")).toBe(false);
  expect(coordinator["channels"].has("A")).toBe(false);
  const before = coordinator.getSnapshot();
  expect(before?.workers.A).toBe("terminated");
  a.send(null);
  expect(coordinator.getSnapshot()).toEqual(before);
  emitResult(worker("B"), assigned(worker("B")));
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({ status: "verified", result: expected }));
});

test("M2.3-C: cambiar los registros originales no altera un lote que aún no se envía", async () => {
  const { coordinator, worker, expected } = lifecycleHarness();
  const input = events.map(event => ({ ...event }));
  coordinator.start(input, expected, { chunkSize: 4 });

  input[0].place = "cambio posterior en un lote asignado";
  input[8].place = "cambio posterior en un lote en cola";
  expect(assigned(worker("A")).events).toEqual(events.slice(0, 4));
  emitResult(worker("A"), assigned(worker("A")));
  const queued = worker("A").messages.at(-1) as Extract<CoordinatorToWorker, { type: "ASSIGN" }>;
  expect(queued).toMatchObject({ type: "ASSIGN", chunkId: 2, events: events.slice(8) });
  emitResult(worker("A"), queued);
  emitResult(worker("B"), assigned(worker("B")));
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({ status: "verified", result: expected }));
});

test("M2.3-C: la referencia interna conserva estructuras anidadas tras modificar el original", async () => {
  const { coordinator, worker, expected } = lifecycleHarness();
  const input = structuredClone(expected);
  coordinator.start(events, input);
  Object.assign(input.integrity, { recordsHash: "0".repeat(64) });
  Object.assign(input.statistics, { meanDepthKm: 0 });
  Object.assign(input.monthlyCounts, { "2025-01": 999 });
  emitResult(worker("A"), assigned(worker("A")));
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({ status: "verified", result: expected }));
});

test("M2.3-C: pauseOn mantiene la configuración de un lote todavía en cola", async () => {
  const { coordinator, worker, expected } = lifecycleHarness(undefined, id => {
    if (id === "B") throw new Error("B no disponible");
    return new FakeWorker();
  });
  const options = { chunkSize: 5, pauseOn: { workerId: "A" as const, chunkId: 1 } };
  coordinator.start(events, expected, options);
  options.pauseOn.chunkId = 0;
  options.pauseOn = { workerId: "A", chunkId: 0 };
  const a = worker("A");
  emitResult(a, assigned(a));
  const queued = a.messages.at(-1) as Extract<CoordinatorToWorker, { type: "ASSIGN" }>;
  expect(queued).toMatchObject({ type: "ASSIGN", chunkId: 1, pauseAfterFirst: true });
  const { runId, workerId, chunkId, attemptToken } = queued;
  a.send({ runId, workerId, chunkId, attemptToken, type: "CHECKPOINT", processed: 1 });
  expect(coordinator.getSnapshot()?.chunks[1].phase).toBe("paused");
  coordinator.resumeWorker("A");
  emitResult(a, queued);
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({ status: "verified", result: expected }));
});

test("M2.3-C: getSnapshot aísla el resultado científico, historial, Workers y lotes", async () => {
  const { coordinator, worker, expected } = lifecycleHarness();
  coordinator.start(events, expected);
  emitResult(worker("A"), assigned(worker("A")));
  await vi.waitFor(() => expect(coordinator.getSnapshot()?.status).toBe("verified"));
  const snapshot = coordinator.getSnapshot()!;
  Object.assign(snapshot.result!.statistics, { meanDepthKm: 0 });
  Object.assign(snapshot.result!.integrity, { recordsHash: "corrupto" });
  Object.assign(snapshot.result!.magnitudeCounts, { "8.0+": -1 });
  Object.assign(snapshot.history[0], { type: "corrupto" });
  Object.assign(snapshot.chunks[0], { status: "failed" });
  Object.assign(snapshot.workers, { A: "busy" });
  expect(coordinator.getSnapshot()).toMatchObject({
    status: "verified", result: expected,
    workers: { A: "terminated", B: "terminated" },
    chunks: [{ status: "committed" }],
  });
  expect(coordinator.getSnapshot()?.history[0].type).toBe("run_started");
});

test("M2.3-C: las mutaciones de onUpdate no cambian la corrida ni snapshots previos", async () => {
  const received: CoordinatorSnapshot[] = [];
  const { coordinator, worker, expected } = lifecycleHarness(snapshot => {
    received.push(snapshot);
    Object.assign(snapshot.history[0], { detail: "observador", type: "observador" });
    Object.assign(snapshot.workers, { A: "terminated" });
    Object.assign(snapshot.chunks[0], { status: "failed" });
    if (snapshot.result) Object.assign(snapshot.result.integrity, { aggregatesHash: "observador" });
  });
  coordinator.start(events, expected);
  expect(coordinator.getSnapshot()?.chunks[0].status).toBe("assigned");
  expect(received[0].chunks[0].status).toBe("failed");
  expect(received[0].chunks[0]).not.toBe(received[1].chunks[0]);
  expect(received[0].history[0]).not.toBe(received[1].history[0]);
  emitResult(worker("A"), assigned(worker("A")));
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({ status: "verified", result: expected }));
  expect(received.at(-1)?.result?.integrity.aggregatesHash).toBe("observador");
  expect(coordinator.getSnapshot()?.history[0].type).toBe("run_started");
});

type Ping = Extract<CoordinatorToWorker, { type: "PING" }>;

function lastPing(worker: FakeWorker): Ping {
  const ping = worker.messages.at(-1) as Ping;
  expect(ping.type).toBe("PING");
  return ping;
}

function probeHistory(coordinator: SeismicCoordinator, type: string) {
  return coordinator.getSnapshot()?.history.filter(event => event.type === type);
}

test.each(["processing", "paused"] as const)("M2.4-A: PONG en %s observa sin cambiar el lote", async phase => {
  const { coordinator, worker, expected } = lifecycleHarness();
  coordinator.start(events, expected, {
    pauseOn: phase === "paused" ? { workerId: "A", chunkId: 0 } : undefined,
  });
  const a = worker("A");
  const command = assigned(a);
  if (phase === "paused") {
    const { runId, workerId, chunkId, attemptToken } = command;
    a.send({ runId, workerId, chunkId, attemptToken, type: "CHECKPOINT", processed: 1 });
  }
  const before = coordinator.getSnapshot()!;
  expect(before.chunks[0].phase).toBe(phase);

  // El doble entrega PONG durante postMessage para probar el orden del registro.
  const post = a.postMessage.bind(a);
  vi.spyOn(a, "postMessage").mockImplementationOnce(message => {
    post(message);
    a.send({ ...lastPing(a), type: "PONG", phase });
  });
  expect(coordinator["requestProbe"]("A")).toBe(1);
  const after = coordinator.getSnapshot()!;
  expect(after.history.slice(before.history.length)).toMatchObject([
    { type: "probe_sent", workerId: "A", chunkId: 0, attemptToken: 1, probeId: 1 },
    { type: "probe_answered", workerId: "A", chunkId: 0, attemptToken: 1, probeId: 1, reportedPhase: phase },
  ]);
  expect(after).toEqual({ ...before, history: after.history });
  expect(coordinator["pendingProbes"].size).toBe(0);

  if (phase === "paused") coordinator.resumeWorker("A");
  emitResult(a, command);
  await vi.waitFor(() => expect(coordinator.getSnapshot()).toMatchObject({
    status: "verified", committedEvents: events.length, result: expected,
  }));
  expect(probeHistory(coordinator, "chunk_committed")).toHaveLength(1);
});

test("M2.4-A: correlación exacta, canal, duplicados y una consulta por Worker", () => {
  const { coordinator, worker, expected } = lifecycleHarness();
  coordinator.start(events, expected, { chunkSize: 5, runId: "activa" });
  const a = worker("A");
  const b = worker("B");
  expect(coordinator["requestProbe"]("A")).toBe(1);
  expect(coordinator["requestProbe"]("A")).toBeUndefined();
  expect(a.messages).toHaveLength(2);
  expect(coordinator["requestProbe"]("B")).toBe(2);
  const pong = { ...lastPing(a), type: "PONG", phase: "paused" };
  const before = coordinator.getSnapshot()!;
  for (const invalid of [
    { probeId: 2 }, { probeId: 0 }, { probeId: 1.5 }, { probeId: Number.MAX_SAFE_INTEGER + 1 },
    { phase: "idle" }, { extra: true }, { runId: "anterior" },
    { attemptToken: 2 }, { workerId: "B" }, { chunkId: 1 },
  ]) a.send({ ...pong, ...invalid });
  b.send(pong);
  expect(probeHistory(coordinator, "probe_rejected")).toHaveLength(11);
  expect(probeHistory(coordinator, "probe_answered")).toHaveLength(0);
  expect(coordinator["requestProbe"]("A")).toBeUndefined();

  a.send(pong);
  a.send(pong);
  expect(probeHistory(coordinator, "probe_rejected")).toHaveLength(12);
  expect(probeHistory(coordinator, "probe_answered")).toMatchObject([{ workerId: "A", probeId: 1, reportedPhase: "paused" }]);
  expect(coordinator.getSnapshot()).toEqual({ ...before, history: coordinator.getSnapshot()!.history });
  expect(coordinator["requestProbe"]("A")).toBe(3);
  expect(coordinator["requestProbe"]("B")).toBeUndefined();
  coordinator.dispose();
  expect(coordinator["pendingProbes"].size).toBe(0);
});

test("M2.4-A: RESULT invalida la consulta aunque el mismo Worker reciba otro lote", () => {
  const { coordinator, worker, expected } = lifecycleHarness();
  coordinator.start(events, expected, { chunkSize: 4 });
  const a = worker("A");
  coordinator["requestProbe"]("A");
  const late = { ...lastPing(a), type: "PONG", phase: "processing" };
  emitResult(a, assigned(a));
  expect(coordinator.getSnapshot()?.chunks[2]).toMatchObject({ workerId: "A", status: "assigned" });
  expect(coordinator["requestProbe"]("A")).toBe(2);
  a.send(late);
  expect(probeHistory(coordinator, "probe_rejected")).toMatchObject([{ probeId: 1 }]);
  a.send({ ...lastPing(a), type: "PONG", phase: "processing" });
  expect(probeHistory(coordinator, "probe_answered")).toMatchObject([{ probeId: 2, chunkId: 2 }]);
  expect(coordinator.getSnapshot()?.committedEvents).toBe(4);
  coordinator.dispose();
});

test("M2.4-A: perder el Worker elimina la consulta sin transferirla al intento siguiente", () => {
  const { coordinator, worker, expected } = lifecycleHarness();
  coordinator.start(events, expected);
  const a = worker("A");
  coordinator["requestProbe"]("A");
  const late = { ...lastPing(a), type: "PONG", phase: "processing" };
  coordinator.terminateWorker("A");
  expect(coordinator["pendingProbes"].size).toBe(0);
  expect(coordinator["requestProbe"]("A")).toBeUndefined();
  expect(coordinator["requestProbe"]("B")).toBe(2);
  expect(lastPing(worker("B"))).toMatchObject({ chunkId: 0, attemptToken: 2 });
  const after = coordinator.getSnapshot();
  a.send(late);
  expect(coordinator.getSnapshot()).toEqual(after);
  coordinator.dispose();
});

test("M2.4-A: una corrida reemplazada no puede responder aunque coincida toda la identidad", () => {
  const { coordinator, worker, expected } = lifecycleHarness();
  coordinator.start(events, expected, { runId: "reusado" });
  const previous = worker("A");
  coordinator["requestProbe"]("A");
  const oldPing = lastPing(previous);
  coordinator.start(events, expected, { runId: "reusado" });
  expect(coordinator["pendingProbes"].size).toBe(0);
  expect(coordinator["requestProbe"]("A")).toBe(1);
  expect(lastPing(worker("A"))).toEqual(oldPing);
  const before = coordinator.getSnapshot();
  previous.send({ ...oldPing, type: "PONG", phase: "processing" });
  expect(coordinator.getSnapshot()).toEqual(before);
  worker("A").send({ ...oldPing, type: "PONG", phase: "processing" });
  expect(probeHistory(coordinator, "probe_answered")).toHaveLength(1);
  coordinator.dispose();
});

test("M2.4-A: fallar postMessage de PING no deja una consulta ni retira al Worker", () => {
  const { coordinator, worker, expected } = lifecycleHarness();
  coordinator.start(events, expected);
  const a = worker("A");
  vi.spyOn(a, "postMessage").mockImplementationOnce(() => { throw new Error("envío rechazado"); });
  const before = coordinator.getSnapshot()!;
  expect(coordinator["requestProbe"]("A")).toBeUndefined();
  const after = coordinator.getSnapshot()!;
  expect(after).toEqual({ ...before, history: after.history });
  expect(after.history.slice(before.history.length)).toMatchObject([
    { type: "probe_sent", probeId: 1 },
    { type: "probe_send_failed", probeId: 1, detail: "Error: envío rechazado" },
  ]);
  expect(a.terminated).toBe(false);
  expect(coordinator["requestProbe"]("A")).toBe(2);
  coordinator.dispose();
});
