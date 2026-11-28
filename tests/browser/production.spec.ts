import { expect, test } from "@playwright/test";

test("dos Workers de producción procesan el catálogo y recuperan un lote interrumpido", async ({ page, baseURL }, testInfo) => {
  test.setTimeout(90000);
  await page.goto(new URL("production.html", baseURL!).toString());

  await page.waitForFunction(() => {
    const probe = (window as unknown as { productionProbe?: { snapshot: () => { runId: string } | null } }).productionProbe;
    return Boolean(probe?.snapshot()?.runId);
  });
  await page.waitForFunction(() => {
    const probe = (window as unknown as { productionProbe: { snapshot: () => any } }).productionProbe;
    return probe.snapshot()?.chunks.some((chunk: any) =>
      chunk.chunkId === 0 && chunk.workerId === "A" && chunk.phase === "paused",
    );
  });

  expect(page.workers()).toHaveLength(2);
  await page.evaluate(() => {
    (window as unknown as { productionProbe: { terminateA: () => void } }).productionProbe.terminateA();
  });
  await expect.poll(() => page.workers().length).toBe(1);

  await page.waitForFunction(() => {
    const probe = (window as unknown as { productionProbe: { snapshot: () => any } }).productionProbe;
    const snapshot = probe.snapshot();
    return snapshot?.chunks.some((chunk: any) =>
      chunk.chunkId === 0 && chunk.workerId === "B" && chunk.attemptToken === 2,
    );
  });
  await page.waitForFunction(() => {
    const probe = (window as unknown as { productionProbe: { snapshot: () => any } }).productionProbe;
    return probe.snapshot()?.status === "verified";
  });

  const snapshot = await page.evaluate(() =>
    (window as unknown as { productionProbe: { snapshot: () => any } }).productionProbe.snapshot(),
  );
  expect(snapshot.totalEvents).toBe(1901);
  expect(snapshot.committedEvents).toBe(1901);
  expect(snapshot.totalChunks).toBe(15);
  expect(snapshot.result.integrity.recordsHash)
    .toBe("8269a5bd1435b42dadc6f43ecd8bfb4429758ea0a39f1c303b0aa3065690c6be");
  expect(snapshot.result.integrity.aggregatesHash)
    .toBe("40d5dcc605758374278e28d3050195ee59d6c36d614a98d2c7b53a8608e6786e");
  expect(snapshot.history).toContainEqual(expect.objectContaining({
    type: "worker_lost", workerId: "A", detail: "terminate",
  }));
  expect(snapshot.history).toContainEqual(expect.objectContaining({
    type: "chunk_committed", workerId: "B", chunkId: 0, attemptToken: 2,
  }));
  expect(snapshot.history.filter((event: any) => event.type === "chunk_committed")).toHaveLength(15);
  expect(page.workers()).toHaveLength(0);

  await testInfo.attach("recuperacion-produccion", {
    contentType: "application/json",
    body: JSON.stringify(snapshot, null, 2),
  });
});
