import { afterEach, expect, test, vi } from "vitest";
import type { SeismicEvent } from "../../src/domain/catalog";
import type { Assignment } from "../../src/workers/protocol";
import { aggregateEvents } from "../../src/domain/scientific-engine";
import fixture from "../parity_fixture.json";

const assignment: Assignment = { runId: "liveness", workerId: "A", chunkId: 0, attemptToken: 1 };
const rows = Array.from({ length: 17 }, (_, index) => ({ ...fixture.events[0], id: "event-" + index })) as SeismicEvent[];

async function startWorker() {
  vi.resetModules();
  vi.useFakeTimers();
  const scope = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage: vi.fn(),
  };
  vi.stubGlobal("self", scope);
  await import("../../src/workers/catalog.worker");
  return { send: (data: unknown) => scope.onmessage!({ data }), post: scope.postMessage };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test.each([false, true])("M2.4-A: el Worker responde sin tocar el parcial (pausa=%s)", async pauseAfterFirst => {
  const { send, post } = await startWorker();
  send({ ...assignment, type: "ASSIGN", events: rows, pauseAfterFirst });
  const messagesBefore = pauseAfterFirst ? 1 : 0;
  expect(post).toHaveBeenCalledTimes(messagesBefore);
  if (pauseAfterFirst) expect(post).toHaveBeenCalledWith({ ...assignment, type: "CHECKPOINT", processed: 1 });

  send({ ...assignment, type: "PING", probeId: 10 });
  expect(post).toHaveBeenCalledTimes(messagesBefore + 1);
  expect(post).toHaveBeenLastCalledWith({
    ...assignment, type: "PONG", probeId: 10, phase: pauseAfterFirst ? "paused" : "processing",
  });

  if (pauseAfterFirst) send({ ...assignment, type: "RESUME" });
  await vi.runAllTimersAsync();
  expect(post).toHaveBeenCalledTimes(messagesBefore + 2);
  expect(post).toHaveBeenLastCalledWith({
    ...assignment, type: "RESULT", result: { records: rows, aggregates: aggregateEvents(rows) },
  });
  send({ ...assignment, type: "PING", probeId: 11 });
  expect(post).toHaveBeenCalledTimes(messagesBefore + 2);
});

test("M2.4-A: el Worker ignora PING sin asignación, obsoleto o con esquema inválido", async () => {
  const { send, post } = await startWorker();
  const ping = { ...assignment, type: "PING", probeId: 1 };
  send(ping);
  expect(post).not.toHaveBeenCalled();
  send({ ...assignment, type: "ASSIGN", events: rows, pauseAfterFirst: true });
  expect(post).toHaveBeenCalledTimes(1);

  for (const invalid of [
    { runId: "otra" }, { workerId: "B" }, { chunkId: 1 }, { attemptToken: 2 },
    { probeId: -1 }, { probeId: 0 }, { probeId: 0.5 }, { probeId: 2 ** 53 },
    { probeId: "1" }, { probeId: undefined }, { extra: true },
  ]) send({ ...ping, ...invalid });
  expect(post).toHaveBeenCalledTimes(1);
  send(ping);
  expect(post).toHaveBeenLastCalledWith({ ...assignment, type: "PONG", probeId: 1, phase: "paused" });
  send({ ...assignment, type: "RESUME" });
  await vi.runAllTimersAsync();
  expect(post).toHaveBeenCalledTimes(3);
});
