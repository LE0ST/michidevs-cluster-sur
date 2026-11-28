// Carga de diagnóstico del canal. Los números del lote son sintéticos.
self.onmessage = ({ data }) => {
  const { mode, values, attemptToken } = data;
  const identity = { name: self.name, attemptToken };
  const first = values[0];
  if (mode === "checkpoint") {
    self.postMessage({ ...identity, type: "CHECKPOINT", partial: first });
    return;
  }
  if (mode === "exception") throw new Error("Excepción de prueba del Worker " + self.name);
  if (mode === "active") {
    // Tras una primera iteración real, continuar trabajando hasta la terminación.
    // El límite libera el hilo también si se interrumpe el runner.
    let value = Math.sqrt(first);
    self.postMessage({ ...identity, type: "ACTIVE", partial: value });
    const limit = performance.now() + 15000;
    while (performance.now() < limit) {
      for (let i = 0; i < 1000; i++) value = Math.sqrt(value + i);
    }
    self.postMessage({ ...identity, type: "FINISHED_ACTIVE", value });
    return;
  }
  self.postMessage({ ...identity, type: "RESULT", total: values.reduce((a, b) => a + b, 0) });
};
