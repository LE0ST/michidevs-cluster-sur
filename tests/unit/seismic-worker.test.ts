import { afterEach, describe, expect, it, vi } from "vitest";
import type { SeismicEvent } from "../../src/domain/catalog";
import type { Assignment } from "../../src/workers/protocol";
import { computeAggregates } from "../../src/domain/canonical";
import fixture from "../parity_fixture.json";

const baseAssignment: Assignment = {
  runId: "worker-liveness-run",
  workerId: "A",
  chunkId: 0,
  attemptToken: 1,
};

function makeEvents(count: number): SeismicEvent[] {
  const template = fixture.events[0] as SeismicEvent;
  return Array.from({ length: count }, (_, index) => ({
    ...template,
    id: `ev-${String(index).padStart(3, "0")}`,
  }));
}

async function bootWorker() {
  vi.resetModules();
  vi.useFakeTimers();
  const listeners: Array<(event: { data: unknown }) => void> = [];
  const postMessage = vi.fn();
  const scope = {
    addEventListener(type: string, listener: (event: { data: unknown }) => void) {
      if (type === "message") listeners.push(listener);
    },
    postMessage,
  };
  vi.stubGlobal("self", scope);
  await import("../../src/workers/seismic.worker");
  return {
    send(data: unknown) {
      for (const listener of listeners) {
        listener({ data });
      }
    },
    post: postMessage,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("seismic.worker · cesión al event loop y protocolo PING/PONG", () => {
  it("responde PONG durante procesamiento real con cesión y conserva registros/agregados", async () => {
    const rows = makeEvents(17);
    const { send, post } = await bootWorker();

    send({ ...baseAssignment, type: "ASSIGN", events: rows, pauseAfterFirst: false });
    // Con tanda de 16 registros y 17 eventos, el Worker cede al bucle antes de emitir RESULT.
    expect(post).not.toHaveBeenCalled();

    send({ ...baseAssignment, type: "PING", probeId: 1 });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenLastCalledWith({
      ...baseAssignment,
      type: "PONG",
      probeId: 1,
      phase: "processing",
    });

    await vi.runAllTimersAsync();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenLastCalledWith({
      ...baseAssignment,
      type: "RESULT",
      result: {
        records: rows,
        aggregates: computeAggregates(rows),
      },
    });

    // Tras emitir RESULT no hay asignación activa; un PING posterior se ignora.
    send({ ...baseAssignment, type: "PING", probeId: 2 });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("responde PONG en pausa (CHECKPOINT) y durante el procesamiento posterior a RESUME", async () => {
    const rows = makeEvents(18);
    const { send, post } = await bootWorker();

    send({ ...baseAssignment, type: "ASSIGN", events: rows, pauseAfterFirst: true });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenLastCalledWith({
      ...baseAssignment,
      type: "CHECKPOINT",
      processed: 1,
    });

    send({ ...baseAssignment, type: "PING", probeId: 1 });
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenLastCalledWith({
      ...baseAssignment,
      type: "PONG",
      probeId: 1,
      phase: "paused",
    });

    send({ ...baseAssignment, type: "RESUME" });
    await Promise.resolve();
    // Tras RESUME procesa índices 1..16 (16 registros) y cede antes del índice 17.
    expect(post).toHaveBeenCalledTimes(2);

    send({ ...baseAssignment, type: "PING", probeId: 2 });
    expect(post).toHaveBeenCalledTimes(3);
    expect(post).toHaveBeenLastCalledWith({
      ...baseAssignment,
      type: "PONG",
      probeId: 2,
      phase: "processing",
    });

    await vi.runAllTimersAsync();
    expect(post).toHaveBeenCalledTimes(4);
    expect(post).toHaveBeenLastCalledWith({
      ...baseAssignment,
      type: "RESULT",
      result: {
        records: rows,
        aggregates: computeAggregates(rows),
      },
    });
  });

  it("ignora PING sin asignación, con identidad distinta o con campos inválidos sin emitir ERROR", async () => {
    const rows = makeEvents(17);
    const { send, post } = await bootWorker();
    const validPing = { ...baseAssignment, type: "PING", probeId: 1 };

    send(validPing);
    expect(post).not.toHaveBeenCalled();

    send({ ...baseAssignment, type: "ASSIGN", events: rows, pauseAfterFirst: true });
    expect(post).toHaveBeenCalledTimes(1);

    for (const invalid of [
      { runId: "otra-corrida" },
      { workerId: "B" },
      { chunkId: 9 },
      { attemptToken: 2 },
      { probeId: 0 },
      { probeId: -1 },
      { probeId: 1.5 },
      { probeId: 2 ** 53 },
      { probeId: "1" },
      { probeId: undefined },
      { extra: true },
    ]) {
      send({ ...validPing, ...invalid });
    }
    expect(post).toHaveBeenCalledTimes(1);

    send(validPing);
    expect(post).toHaveBeenLastCalledWith({
      ...baseAssignment,
      type: "PONG",
      probeId: 1,
      phase: "paused",
    });

    send({ ...baseAssignment, type: "RESUME" });
    await vi.runAllTimersAsync();
    expect(post).toHaveBeenCalledTimes(3);
  });

  it("rechaza asignaciones superpuestas y RESUME incorrectos conservando la asignación vigente", async () => {
    const rows = makeEvents(17);
    const { send, post } = await bootWorker();

    send({ ...baseAssignment, type: "ASSIGN", events: rows, pauseAfterFirst: true });
    expect(post).toHaveBeenCalledTimes(1);

    const overlapping: Assignment = { ...baseAssignment, chunkId: 1, attemptToken: 1 };
    send({ ...overlapping, type: "ASSIGN", events: rows, pauseAfterFirst: false });
    const wrongResume: Assignment = { ...baseAssignment, attemptToken: 2 };
    send({ ...wrongResume, type: "RESUME" });
    expect(post).toHaveBeenCalledTimes(1);

    // La asignación original pausada sigue intacta y completa correctamente.
    send({ ...baseAssignment, type: "RESUME" });
    await vi.runAllTimersAsync();
    expect(post).toHaveBeenLastCalledWith({
      ...baseAssignment,
      type: "RESULT",
      result: {
        records: rows,
        aggregates: computeAggregates(rows),
      },
    });
  });
});

it("un ASSIGN o RESUME repetido no etiqueta el intento sano como ERROR ni lo ejecuta otra vez", async () => {
  const rows = makeEvents(34);
  const { send, post } = await bootWorker();
  const assign = { ...baseAssignment, type: "ASSIGN", events: rows, pauseAfterFirst: true };
  const resume = { ...baseAssignment, type: "RESUME" };

  send(assign);
  send(assign);
  send({ ...resume, extra: true });
  expect(post.mock.calls.map(([msg]) => msg.type)).toEqual(["CHECKPOINT"]);

  send(resume);
  await Promise.resolve();
  send(resume);
  send({ ...baseAssignment, type: "PING", probeId: 1 });
  expect(post.mock.calls.map(([msg]) => msg.type)).toEqual(["CHECKPOINT", "PONG"]);
  expect(post).toHaveBeenLastCalledWith({ ...baseAssignment, type: "PONG", probeId: 1, phase: "processing" });

  await vi.runAllTimersAsync();
  expect(post).toHaveBeenLastCalledWith({
    ...baseAssignment, type: "RESULT", result: { records: rows, aggregates: computeAggregates(rows) },
  });
  send(assign);
  send(resume);
  await vi.runAllTimersAsync();
  expect(post.mock.calls.map(([msg]) => msg.type)).toEqual(["CHECKPOINT", "PONG", "RESULT"]);
});
