import { expect, test, vi } from "vitest";
import type { SeismicEvent } from "../../src/domain/catalog";
import type { CoordinatorToWorker, WorkerId } from "../../src/workers/protocol";
import { aggregateEvents, buildReference } from "../../src/domain/scientific-engine";
import { SeismicCoordinator } from "../../src/coordinator/engine";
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

function emitResult(worker: FakeWorker, command: Extract<CoordinatorToWorker, { type: "ASSIGN" }>): void {
  worker.send({
    runId: command.runId,
    workerId: command.workerId,
    chunkId: command.chunkId,
    attemptToken: command.attemptToken,
    type: "RESULT",
    result: {
      records: command.events,
      aggregates: aggregateEvents(command.events),
    },
  });
}

const events = fixture.events as unknown as readonly SeismicEvent[];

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
