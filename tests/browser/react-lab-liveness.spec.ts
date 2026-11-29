import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { test } from "./console-audit";
import type { Page, Worker } from "@playwright/test";
import type { CoordinatorToWorker } from "../../src/workers/protocol";
import type { buildAuditExportPayload } from "../../src/domain/labAudit";

type AuditExport = ReturnType<typeof buildAuditExportPayload>;
type RecoveryWindow = Window & {
  recoveryGate?: {
    waiting: () => boolean;
    release: () => void;
  };
};

async function readAudit(page: Page): Promise<AuditExport> {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar bitácora JSON" }).click();
  const stream = await (await download).createReadStream();
  const parts: Buffer[] = [];
  for await (const part of stream) parts.push(Buffer.from(part));
  return JSON.parse(Buffer.concat(parts).toString("utf8")) as AuditExport;
}

function expectScientificParity(audit: AuditExport): void {
  expect(audit.outcome.status).toBe("verified");
  expect(audit.verification).toMatchObject({
    status: "verified",
    referenceSource: "python-snapshot",
    expectedTotal: 1901,
    returnedTotal: 1901,
    uniqueReturnedIds: 1901,
    missingIds: [],
    unexpectedIds: [],
    duplicateIds: [],
    mismatches: [],
    computedRecordsHash: reference.integrity.recordsHash,
    computedAggregatesHash: reference.integrity.aggregatesHash,
    computedStatistics: reference.statistics,
  });
  expect(audit.mergedAggregates).toEqual({
    totalEvents: reference.totalEvents,
    monthlyCounts: reference.monthlyCounts,
    magnitudeCounts: reference.magnitudeCounts,
    depthCounts: reference.depthCounts,
  });
  const commits = audit.eventsLog.filter((entry) => entry.kind === "CHUNK_COMMIT");
  expect(commits).toHaveLength(audit.outcome.totalChunks);
  expect(new Set(commits.map((entry) => entry.chunkId))).toEqual(new Set(audit.chunks.map((chunk) => chunk.chunkId)));
}

const reference = JSON.parse(readFileSync(new URL("../../data/reference.json", import.meta.url), "utf8"));

test.describe("Aplicación React real · Worker Liveness y recuperación física", () => {
  test("diagnóstico PONG durante pausa, recuperación tras terminate(B) y paridad científica completa", async ({
    page,
    baseURL,
  }, testInfo) => {
    test.setTimeout(90000);
    const created: Worker[] = [];
    page.on("worker", (worker) => created.push(worker));

    await page.addInitScript(() => {
      const nativePost = Worker.prototype.postMessage;
      let held: (() => void) | undefined;
      Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
        const message = args[0] as CoordinatorToWorker;
        if (message?.type === "ASSIGN" && message.workerId === "A" && message.attemptToken === 2) {
          if (held) throw new Error("Ya existe una reasignación retenida");
          held = () => Reflect.apply(nativePost, this, args);
          return;
        }
        Reflect.apply(nativePost, this, args);
      };
      (window as RecoveryWindow).recoveryGate = {
        waiting: () => held !== undefined,
        release: () => {
          if (!held) throw new Error("Falta la reasignación retenida");
          const send = held;
          held = undefined;
          send();
        },
      };
    });

    await page.goto(baseURL!);
    await expect(page.locator(".integrity-pill")).toContainText(/1[.,]?901 sismos registrados/, { timeout: 20000 });

    await page.getByRole("button", { name: /^Verificar \(/i }).click();
    await page.locator(".lab-field select").first().selectOption("0");
    const pauseCheckbox = page.getByLabel("Pausar Worker B en 1er lote (checkpoint)");
    await expect(pauseCheckbox).toBeChecked();

    await page.getByRole("button", { name: "Iniciar 2 Workers" }).click();

    await expect.poll(() => created.length).toBe(2);
    const namedWorkers = await Promise.all(
      created.map(async (worker) => ({
        name: await worker.evaluate(() => self.name),
        worker,
      })),
    );
    const workerBEntry = namedWorkers.find((w) => w.name.endsWith("/B"));
    const workerAEntry = namedWorkers.find((w) => w.name.endsWith("/A"));
    expect(workerAEntry).toBeDefined();
    expect(workerBEntry).toBeDefined();

    let bClosed = false;
    workerBEntry!.worker.once("close", () => {
      bClosed = true;
    });

    const workerBCards = page.locator(".worker-card").nth(1);
    await expect(workerBCards).toContainText("PAUSADO (CHECKPOINT)");
    await page.getByTestId("lab-technical-details").locator("summary").click();
    await expect(page.getByTestId("lab-technical-details")).toHaveAttribute("open", "");

    await page.getByRole("button", { name: "Diagnosticar Worker B (PING)" }).click();
    await expect(page.getByTestId("worker-B-probe-status")).toContainText("PONG #1 (en pausa)");
    await expect(page.locator(".log-scroll")).toContainText("probe_answered");
    await expect(workerBCards).toContainText("PAUSADO (CHECKPOINT)");

    await page.getByRole("button", { name: "DESCONECTAR WORKER B (terminate)" }).click();
    await expect.poll(() => page.evaluate(() => (window as RecoveryWindow).recoveryGate!.waiting())).toBe(true);
    await expect.poll(() => bClosed).toBe(true);
    const historicalPong = page.getByTestId("worker-B-probe-status");
    await expect(historicalPong).toContainText("Último PONG antes de la desconexión");
    await expect(historicalPong).toHaveClass(/probe-historical/);
    await expect(historicalPong.locator("time")).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}T/);
    await expect(page.getByRole("button", { name: "Diagnosticar Worker B (PING)" })).toBeDisabled();
    await expect(page.locator(".log-scroll")).not.toContainText("VERIFY_START");
    expect(page.workers()).toContain(workerAEntry!.worker);
    await page.evaluate(() => (window as RecoveryWindow).recoveryGate!.release());

    await expect(page.locator(".verify-badge.ok")).toContainText("VERIFICADO · 100 % COINCIDENTE", {
      timeout: 30000,
    });
    await expect.poll(() => page.workers().length).toBe(0);

    const kpiText = await page.locator(".audit-kpi-grid").innerText();
    expect(kpiText).toContain("1901 / 1901");
    expect(kpiText).toContain("1901");

    const hashesText = await page.locator(".hashes-box").innerText();
    expect(hashesText).toContain(reference.integrity.recordsHash);
    expect(hashesText).toContain(reference.integrity.aggregatesHash);

    const logText = await page.locator(".log-scroll").innerText();
    expect(logText).toContain("WORKER_TERMINATE");
    expect(logText).toContain("CHUNK_REQUEUE");
    expect(logText).toContain("token #2");

    const progress = page.getByRole("progressbar", { name: "Progreso de confirmación" });
    await expect(progress).toHaveAttribute("aria-valuenow", "100");
    await page.setViewportSize({ width: 390, height: 800 });
    const tableScroll = page.getByRole("region", { name: "Comparación de agregados (Workers vs. Referencia)" });
    await expect.poll(() => tableScroll.evaluate((el) =>
      el.scrollWidth > el.clientWidth && el.clientWidth <= window.innerWidth,
    )).toBe(true);
    expect(await tableScroll.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
      return el.scrollLeft;
    })).toBeGreaterThan(0);
    await tableScroll.focus();
    await expect(tableScroll).toBeFocused();

    const audit = await readAudit(page);
    expectScientificParity(audit);
    const pausePong = audit.eventsLog.find((entry) => entry.kind === "probe_answered");
    expect(pausePong).toMatchObject({ workerId: "B", attemptToken: 1, probeId: 1, reportedPhase: "paused" });
    const chunkId = pausePong?.chunkId;
    expect(chunkId).toBeDefined();
    expect(audit.chunks.find((chunk) => chunk.chunkId === chunkId)).toMatchObject({
      status: "committed", workerId: "A", attemptToken: 2, attempts: 2, reassigned: true,
    });
    expect(audit.eventsLog.filter((entry) => entry.chunkId === chunkId && entry.kind === "CHUNK_COMMIT"))
      .toMatchObject([{ workerId: "A", attemptToken: 2 }]);

    await testInfo.attach("react-liveness-pausa-y-recuperacion", {
      contentType: "application/json",
      body: JSON.stringify({ workers: namedWorkers.map((w) => w.name), bClosed, audit }),
    });
  });

  test("diagnóstico PONG durante procesamiento activo tras RESUME antes de RESULT", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(90000);
    const created: Worker[] = [];
    page.on("worker", (worker) => created.push(worker));

    // Reenviar las órdenes reales de B para comprobar que un duplicado no retire el Worker.
    await page.addInitScript(() => {
      const nativePost = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
        const message = args[0] as CoordinatorToWorker;
        Reflect.apply(nativePost, this, args);
        if (message?.workerId === "B" && (message.type === "ASSIGN" || message.type === "RESUME")) {
          Reflect.apply(nativePost, this, args);
        }
      };
    });
    await page.goto(baseURL!);
    await expect(page.locator(".integrity-pill")).toContainText(/1[.,]?901 sismos registrados/, { timeout: 20000 });

    await page.getByRole("button", { name: /^Verificar \(/i }).click();
    await page.locator(".lab-field select").first().selectOption("0");
    await page.getByRole("button", { name: "Iniciar 2 Workers" }).click();

    await expect.poll(() => created.length).toBe(2);
    const namedWorkers = await Promise.all(
      created.map(async (worker) => ({
        name: await worker.evaluate(() => self.name),
        worker,
      })),
    );
    const workerB = namedWorkers.find((w) => w.name.endsWith("/B"))!.worker;

    await expect(page.locator(".worker-card").nth(1)).toContainText("PAUSADO (CHECKPOINT)");
    await page.getByTestId("lab-technical-details").locator("summary").click();
    await expect(page.getByTestId("lab-technical-details")).toHaveAttribute("open", "");

    // Interceptar la primera cesión real setTimeout(0) tras RESUME para demostrar PONG en procesamiento antes de RESULT.
    await workerB.evaluate(() => {
      const scope = self as unknown as {
        setTimeout(handler: TimerHandler, delay?: number, ...args: unknown[]): number;
        releaseYieldGate?: () => void;
      };
      const nativeTimeout = scope.setTimeout.bind(scope);
      scope.setTimeout = (handler, delay, ...args) => {
        if (delay !== 0 || typeof handler !== "function") {
          return nativeTimeout(handler, delay, ...args);
        }
        scope.setTimeout = nativeTimeout;
        scope.releaseYieldGate = () => {
          nativeTimeout(handler, 0, ...args);
        };
        return 0;
      };
    });

    await page.getByRole("button", { name: "Reanudar Worker B" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("progressbar", { name: "Progreso de confirmación" })).toBeFocused();
    await expect
      .poll(async () =>
        workerB.evaluate(
          () => Boolean((self as typeof self & { releaseYieldGate?: () => void }).releaseYieldGate),
        ),
      )
      .toBe(true);

    await page.getByRole("button", { name: "Diagnosticar Worker B (PING)" }).click();
    await expect(page.getByTestId("worker-B-probe-status")).toContainText("PONG #1 (procesando)");
    await expect(page.locator(".log-scroll")).toContainText("probe_answered");

    await workerB.evaluate(() => {
      const scope = self as typeof self & { releaseYieldGate?: () => void };
      scope.releaseYieldGate?.();
      delete scope.releaseYieldGate;
    });

    await expect(page.locator(".verify-badge.ok")).toContainText("VERIFICADO · 100 % COINCIDENTE", {
      timeout: 30000,
    });
    const hashesText = await page.locator(".hashes-box").innerText();
    expect(hashesText).toContain(reference.integrity.recordsHash);
    expect(hashesText).toContain(reference.integrity.aggregatesHash);

    const audit = await readAudit(page);
    expectScientificParity(audit);
    const pong = audit.eventsLog.find((entry) => entry.kind === "probe_answered");
    expect(pong).toMatchObject({ workerId: "B", attemptToken: 1, probeId: 1, reportedPhase: "processing" });
    const commit = audit.eventsLog.find((entry) => entry.kind === "CHUNK_COMMIT" && entry.chunkId === pong?.chunkId);
    expect(commit).toMatchObject({ workerId: "B", attemptToken: 1 });
    expect(pong!.seq).toBeLessThan(commit!.seq);
    expect(audit.eventsLog.some((entry) => entry.kind === "WORKER_ERROR" || entry.kind === "WORKER_TERMINATE")).toBe(false);
  });
});
