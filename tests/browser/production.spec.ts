import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { test } from "./console-audit";
import type { Worker as PlaywrightWorker } from "@playwright/test";
import type { CoordinatorSnapshot } from "../../src/coordinator/engine";
import type { CoordinatorToWorker } from "../../src/workers/protocol";

const reference = JSON.parse(readFileSync(new URL("../../data/reference.json", import.meta.url), "utf8"));

type ProductionWindow = Window & {
  productionProbe?: {
    snapshot: () => CoordinatorSnapshot | null;
    terminateA: () => void;
    resumeA: () => void;
    pingA: () => number | undefined;
  };
  recoveryGate?: {
    state: () => { holding: boolean; nativeTerminations: string[] };
    release: () => void;
  };
};

test("dos Workers de producción procesan el catálogo y recuperan un lote interrumpido", async ({ page, baseURL }, testInfo) => {
  test.setTimeout(90000);
  const created: PlaywrightWorker[] = [];
  page.on("worker", worker => created.push(worker));
  await page.addInitScript(() => {
    const nativePost = Worker.prototype.postMessage;
    const nativeTerminate = Worker.prototype.terminate;
    const names = new WeakMap<Worker, string>();
    const nativeTerminations: string[] = [];
    let held: (() => void) | undefined;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      const message = args[0] as CoordinatorToWorker;
      if (message?.type === "ASSIGN") {
        names.set(this, message.runId + "/" + message.workerId);
        if (message.workerId === "B" && message.chunkId === 0 && message.attemptToken === 2) {
          if (held) throw new Error("La recuperación ya está retenida");
          // A sigue siendo observable aunque B ya tenga una asignación lógica.
          held = () => Reflect.apply(nativePost, this, args);
          return;
        }
      }
      Reflect.apply(nativePost, this, args);
    };
    Worker.prototype.terminate = function (this: Worker) {
      nativeTerminate.call(this);
      const name = names.get(this);
      if (name) nativeTerminations.push(name);
    };
    (window as ProductionWindow).recoveryGate = {
      state: () => ({ holding: held !== undefined, nativeTerminations: [...nativeTerminations] }),
      release: () => {
        if (!held) throw new Error("No hay un lote de recuperación retenido");
        const dispatch = held;
        held = undefined;
        dispatch();
      },
    };
  });
  await page.goto(new URL("production.html", baseURL!).toString());

  const readSnapshot = () => page.evaluate(() => (window as ProductionWindow).productionProbe?.snapshot());
  const history = async () => (await readSnapshot())?.history ?? [];
  await expect.poll(async () => (await readSnapshot())?.chunks[0]).toMatchObject({
    chunkId: 0, workerId: "A", attemptToken: 1, phase: "paused",
  });
  const paused = await readSnapshot();
  if (!paused) throw new Error("La corrida pausada no tiene snapshot");
  expect(paused.history).toContainEqual(expect.objectContaining({ type: "checkpoint_reached", workerId: "A", chunkId: 0 }));
  expect(paused.history).toContainEqual(expect.objectContaining({ type: "chunk_assigned", workerId: "B" }));

  await expect.poll(() => created.length).toBe(2);
  const workers = await Promise.all(created.map(async worker => ({
    name: await worker.evaluate(() => self.name),
    worker,
  })));
  const expectedWorkers = [paused.runId + "/A", paused.runId + "/B"];
  expect(workers.map(({ name }) => name).sort()).toEqual(expectedWorkers);

  const closed = new Set<string>();
  for (const { name, worker } of workers) worker.once("close", () => closed.add(name));

  await page.evaluate(() => (window as ProductionWindow).productionProbe!.terminateA());
  const loss = { type: "worker_lost", workerId: "A", detail: "terminate" };
  const reassigned = { type: "chunk_assigned", workerId: "B", chunkId: 0, attemptToken: 2 };
  const recovered = { ...reassigned, type: "chunk_committed" };
  for (const event of [loss, reassigned]) {
    await expect.poll(history).toContainEqual(expect.objectContaining(event));
  }
  const readGate = () => page.evaluate(() => (window as ProductionWindow).recoveryGate!.state());
  await expect.poll(async () => (await readGate()).holding).toBe(true);
  await expect.poll(() => closed.has(expectedWorkers[0])).toBe(true);
  const beforeRelease = await readSnapshot();
  if (!beforeRelease) throw new Error("Falta el snapshot en la barrera de recuperación");
  expect(beforeRelease.status).toBe("running");
  expect(beforeRelease.chunks[0]).toMatchObject({ chunkId: 0, status: "assigned", workerId: "B", attemptToken: 2 });
  expect(beforeRelease.history).not.toContainEqual(expect.objectContaining({ type: "verification_started" }));
  const gate = await readGate();
  expect(gate).toEqual({ holding: true, nativeTerminations: [expectedWorkers[0]] });
  const closedAtBarrier = [...closed];
  expect(closedAtBarrier).toEqual([expectedWorkers[0]]);

  await page.evaluate(() => (window as ProductionWindow).recoveryGate!.release());
  await expect.poll(history).toContainEqual(expect.objectContaining(recovered));
  await expect.poll(async () => (await readSnapshot())?.status).toBe("verified");
  await expect.poll(() => [...closed].sort()).toEqual(expectedWorkers);

  const snapshot = await readSnapshot();
  if (!snapshot?.result) throw new Error("Falta el resultado científico");
  expect(snapshot.totalEvents).toBe(1901);
  expect(snapshot.committedEvents).toBe(1901);
  expect(snapshot.totalChunks).toBe(15);
  expect(snapshot.chunks[0]).toMatchObject({ chunkId: 0, status: "committed", workerId: "B", attemptToken: 2 });
  expect(snapshot.result).toEqual(reference);
  expect(snapshot.result.integrity.recordsHash)
    .toBe("8269a5bd1435b42dadc6f43ecd8bfb4429758ea0a39f1c303b0aa3065690c6be");
  expect(snapshot.result.integrity.aggregatesHash)
    .toBe("40d5dcc605758374278e28d3050195ee59d6c36d614a98d2c7b53a8608e6786e");
  const recoveryHistory = snapshot.history.filter(event =>
    event.type === "worker_lost" ||
    (event.chunkId === 0 && event.attemptToken === 2 &&
      (event.type === "chunk_assigned" || event.type === "chunk_committed")),
  );
  expect(recoveryHistory).toMatchObject([loss, reassigned, recovered]);
  const commits = snapshot.history.filter(event => event.type === "chunk_committed");
  expect(commits).toHaveLength(15);
  expect(snapshot.chunks.filter(chunk => chunk.status === "committed")).toHaveLength(15);
  expect(new Set(commits.map(event => event.chunkId))).toEqual(new Set(snapshot.chunks.map(chunk => chunk.chunkId)));
  expect(page.workers()).toHaveLength(0);

  await testInfo.attach("recuperacion-produccion", {
    contentType: "application/json",
    body: JSON.stringify(snapshot, null, 2),
  });
  await testInfo.attach("workers-fisicos", {
    contentType: "application/json",
    body: JSON.stringify({
      created: workers.map(({ name }) => name),
      closed: [...closed],
      beforeRelease: {
        status: beforeRelease.status,
        chunk: beforeRelease.chunks[0],
        nativeTerminations: gate.nativeTerminations,
        closed: closedAtBarrier,
      },
    }),
  });
});

test("el Worker nativo responde PONG durante pausa y procesamiento", async ({ page, baseURL }) => {
  const created: PlaywrightWorker[] = [];
  page.on("worker", worker => created.push(worker));
  await page.goto(new URL("production.html", baseURL!).toString());
  const read = () => page.evaluate(() => (window as ProductionWindow).productionProbe?.snapshot());
  await expect.poll(async () => (await read())?.chunks[0]?.phase).toBe("paused");
  const paused = (await read())!;
  await expect.poll(() => created.length).toBe(2);
  const workers = await Promise.all(created.map(async worker => ({
    worker, name: await worker.evaluate(() => self.name),
  })));
  const a = workers.find(({ name }) => name === paused.runId + "/A")?.worker;
  if (!a) throw new Error("No se encontró el Worker nativo pausado");

  const answer = async (probeId: number, reportedPhase: string) => {
    await expect.poll(async () => (await read())?.history).toContainEqual(expect.objectContaining({
      type: "probe_answered", workerId: "A", chunkId: 0, attemptToken: 1, probeId, reportedPhase,
    }));
    expect((await read())?.chunks[0]).toMatchObject({ status: "assigned", phase: reportedPhase });
  };
  expect(await page.evaluate(() => (window as ProductionWindow).productionProbe!.pingA())).toBe(1);
  await answer(1, "paused");

  // Retener una cesión que el Worker real ya hace al bucle de eventos.
  await a.evaluate(() => {
    const scope = self as unknown as {
      setTimeout(handler: TimerHandler, delay?: number, ...args: unknown[]): number;
      releaseLivenessYield?: () => void;
    };
    const nativeTimeout = scope.setTimeout.bind(scope);
    scope.setTimeout = (handler, delay, ...args) => {
      if (delay !== 0 || typeof handler !== "function") return nativeTimeout(handler, delay, ...args);
      scope.setTimeout = nativeTimeout;
      scope.releaseLivenessYield = () => { nativeTimeout(handler, 0, ...args); };
      return 0;
    };
  });
  expect(await page.evaluate(() => {
    const probe = (window as ProductionWindow).productionProbe!;
    probe.resumeA();
    return probe.pingA();
  })).toBe(2);
  await answer(2, "processing");
  await a.evaluate(() => {
    const scope = self as typeof self & { releaseLivenessYield?: () => void };
    if (!scope.releaseLivenessYield) throw new Error("El Worker no llegó a la barrera de procesamiento");
    scope.releaseLivenessYield();
    delete scope.releaseLivenessYield;
  });

  await expect.poll(async () => (await read())?.status).toBe("verified");
  const completed = (await read())!;
  expect(completed.result).toEqual(reference);
  expect(completed.committedEvents).toBe(1901);
  const commits = completed.history.filter(event => event.type === "chunk_committed");
  expect(commits).toHaveLength(15);
  expect(new Set(commits.map(event => event.chunkId)).size).toBe(15);
  expect(completed.chunks[0]).toMatchObject({ status: "committed", workerId: "A", attemptToken: 1 });
});
