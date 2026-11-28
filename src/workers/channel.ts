/** Conservar una clausura por instancia. El propietario retira el lote en onLoss. */
export function bindChannel(
  worker: Worker,
  onMessage: (data: unknown) => void,
  onLoss: (reason: "terminate" | "error" | "messageerror") => void,
) {
  let live = true;
  function close() {
    if (!live) return;
    live = false;
    worker.removeEventListener("message", message);
    worker.removeEventListener("messageerror", messageError);
    worker.removeEventListener("error", error);
    worker.terminate();
  }
  function retire(reason: Parameters<typeof onLoss>[0]) {
    if (!live) return;
    close();
    onLoss(reason);
  }
  function message(event: MessageEvent<unknown>) {
    if (live) onMessage(event.data);
  }
  function messageError() { retire("messageerror"); }
  function error() { retire("error"); }
  worker.addEventListener("message", message);
  worker.addEventListener("messageerror", messageError);
  worker.addEventListener("error", error);
  return { close, terminate: () => retire("terminate") };
}
