import { snapshotUrl, readVerifiedBytes } from "../../../src/data/resource";
import { bindChannel } from "../../../src/workers/channel";
import type { WorkerId } from "../../../src/workers/protocol";
import type { FileDigest } from "../../../src/data/resource";

const run = crypto.randomUUID();
const trace: unknown[] = [];
const values = [2, 3, 5];
const workers = new Map<WorkerId, Worker>();
const controls = new Map<WorkerId, ReturnType<typeof bindChannel>>();
for (const id of ["A", "B"] as const) {
  const worker = new Worker(new URL("./probe.worker.js", import.meta.url), { type: "module", name: run + "/" + id });
  workers.set(id, worker);
  controls.set(id, bindChannel(worker, data => trace.push(data), reason => {
    trace.push({ name: run + "/" + id, type: "LOSS", reason });
    workers.get(id === "A" ? "B" : "A")!.postMessage({ mode: "sum", values, attemptToken: 2 });
  }));
}

const probe = {
  run, trace,
  assign(id: WorkerId, mode: string) { workers.get(id)!.postMessage({ mode, values, attemptToken: 1 }); },
  terminate(id: WorkerId) { controls.get(id)!.terminate(); },
  async catalogSize() {
    const manifest = await (await fetch(snapshotUrl("manifest.json"))).json() as { files: Record<string, FileDigest> };
    const bytes = await readVerifiedBytes(snapshotUrl("events.json"), manifest.files["events.json"]);
    return JSON.parse(new TextDecoder().decode(bytes)).length as number;
  },
};
declare global { interface Window { probe: typeof probe } }
window.probe = probe;
