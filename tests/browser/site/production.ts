import type { ReferenceV1, SeismicEvent } from "../../../src/domain/catalog";
import { browserWorkerFactory, SeismicCoordinator } from "../../../src/coordinator/engine";
import type { CoordinatorSnapshot } from "../../../src/coordinator/engine";
import { readVerifiedBytes, snapshotUrl } from "../../../src/data/resource";

interface Manifest {
  readonly files: Record<string, { readonly sizeBytes: number; readonly sha256: string }>;
}

const statusNode = document.getElementById("status");
const progressNode = document.getElementById("progress");
const traceNode = document.getElementById("trace");

function render(snapshot: CoordinatorSnapshot): void {
  if (statusNode) statusNode.textContent = "Estado: " + snapshot.status;
  if (progressNode) {
    progressNode.textContent = snapshot.committedEvents + " / " + snapshot.totalEvents +
      " eventos confirmados · " + snapshot.totalChunks + " lotes";
  }
  if (traceNode) traceNode.textContent = JSON.stringify(snapshot.history.slice(-12), null, 2);
}

const coordinator = new SeismicCoordinator(browserWorkerFactory, render);

const productionProbe = {
  snapshot: () => coordinator.getSnapshot(),
  terminateA: () => coordinator.terminateWorker("A"),
  terminateB: () => coordinator.terminateWorker("B"),
  resumeA: () => coordinator.resumeWorker("A"),
  pingA: () => coordinator["requestProbe"]("A"),
};

Object.assign(window, { productionProbe });

async function start(): Promise<void> {
  try {
    const manifestResponse = await fetch(snapshotUrl("manifest.json"));
    if (!manifestResponse.ok) throw new Error("No se pudo cargar manifest.json");
    const manifest = await manifestResponse.json() as Manifest;
    const eventsBytes = await readVerifiedBytes(snapshotUrl("events.json"), manifest.files["events.json"]);
    const referenceBytes = await readVerifiedBytes(snapshotUrl("reference.json"), manifest.files["reference.json"]);
    const events = JSON.parse(new TextDecoder().decode(eventsBytes)) as SeismicEvent[];
    const reference = JSON.parse(new TextDecoder().decode(referenceBytes)) as ReferenceV1;
    coordinator.start(events, reference, {
      chunkSize: 128,
      pauseOn: { workerId: "A", chunkId: 0 },
      runId: "browser-production-" + crypto.randomUUID(),
    });
  } catch (error) {
    if (statusNode) statusNode.textContent = "Error: " + String(error);
  }
}

void start();
