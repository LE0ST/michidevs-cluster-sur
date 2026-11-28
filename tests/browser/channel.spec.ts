import { expect, test } from "@playwright/test";

test("el cargador verifica los bytes en la base del build", async ({ page, baseURL }) => {
  await page.goto(baseURL!);
  await expect.poll(() => page.evaluate(() => window.probe.catalogSize())).toBe(1901);
  expect(await page.evaluate(() => performance.getEntriesByType("resource").map(entry => entry.name)))
    .toContain(new URL("data/events.json", baseURL).href);
});

for (const mode of ["active", "checkpoint", "exception"] as const) {
  test("cierre físico por " + mode, async ({ page, baseURL }, testInfo) => {
    await page.goto(baseURL!);
    await expect.poll(() => page.workers().length).toBe(2);
    const run = await page.evaluate(() => window.probe.run);
    const id = mode === "checkpoint" ? "B" : "A";
    const other = id === "A" ? "B" : "A";
    const targets = new Map(await Promise.all(page.workers().map(async worker =>
      [await worker.evaluate(() => self.name), worker] as const)));
    expect([...targets.keys()].sort()).toEqual([run + "/A", run + "/B"]);
    const victim = targets.get(run + "/" + id)!;
    const survivor = targets.get(run + "/" + other)!;
    const closed = new Promise<void>(resolve => victim.once("close", () => resolve()));
    await page.evaluate(({ id, mode }) => window.probe.assign(id, mode), { id, mode } as const);
    const trace = () => page.evaluate(() => window.probe.trace);
    if (mode !== "exception") {
      await expect.poll(trace).toContainEqual(expect.objectContaining({
        name: run + "/" + id, type: mode === "active" ? "ACTIVE" : "CHECKPOINT", attemptToken: 1,
      }));
      await page.evaluate(({ id }) => window.probe.terminate(id), { id } as const);
    }
    await closed;
    await expect.poll(trace).toContainEqual({ type: "RESULT", name: run + "/" + other, attemptToken: 2, total: 10 });
    const events = await trace();
    expect(events).toContainEqual({ type: "LOSS", name: run + "/" + id, reason: mode === "exception" ? "error" : "terminate" });
    expect(events).not.toContainEqual(expect.objectContaining({ type: "FINISHED_ACTIVE" }));
    expect(page.workers()).toEqual([survivor]);
    await testInfo.attach("canal-y-cierre", { contentType: "application/json", body: JSON.stringify({ closed: run + "/" + id, events }) });
  });
}
