import { useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type {
  CoordinatorAdapter,
  LabDatasetSelection,
  LoadedCatalogBundle,
  WorkerId,
} from "../types/app";
import { computeAggregates, MAGNITUDE_BINS } from "../domain/canonical";
import {
  buildAuditExportPayload,
  deriveChunkDisplayStatus,
  deriveWorkerDisplayStatus,
  extractCommittedOutputs,
  resolveExpectedReference,
  runTamperVerificationDemo,
  type TamperTestOutcome,
} from "../domain/labAudit";

interface ResilienceLabViewProps {
  readonly bundle: LoadedCatalogBundle;
  readonly selection: LabDatasetSelection;
  readonly coordinator: CoordinatorAdapter;
  readonly onResetToFullCatalog: () => void;
}

const SPEED_OPTIONS = [
  { label: "Máxima (0 ms)", value: 0 },
  { label: "Ágil (160 ms/lote)", value: 160 },
  { label: "Demostración (360 ms/lote)", value: 360 },
  { label: "Paso lento (650 ms/lote)", value: 650 },
] as const;

const CHUNK_SIZE_OPTIONS = [80, 120, 160, 240] as const;
const probeTimeFormat = new Intl.DateTimeFormat("es-ES", {
  dateStyle: "medium", timeStyle: "medium", timeZone: "UTC",
});

export default function ResilienceLabView({
  bundle,
  selection,
  coordinator,
  onResetToFullCatalog,
}: ResilienceLabViewProps) {
  const snapshot = useSyncExternalStore(coordinator.subscribe, coordinator.getSnapshot);
  const progressRef = useRef<HTMLDivElement>(null);
  const progressLabel = useId();
  const aggregateTableLabel = useId();

  function preserveFocus(control: HTMLButtonElement): void {
    if (document.activeElement === control) progressRef.current?.focus();
  }

  const [demoDelayMs, setDemoDelayMs] = useState<number>(360);
  const [chunkSize, setChunkSize] = useState<number>(120);
  const [pauseWorkerBFirstChunk, setPauseWorkerBFirstChunk] = useState<boolean>(true);
  const [tamperOutcome, setTamperOutcome] = useState<TamperTestOutcome | null>(null);
  const [tamperRunning, setTamperRunning] = useState<boolean>(false);

  const isRunning = snapshot.status === "running" || snapshot.status === "verifying";
  const isFinished = snapshot.status === "verified" || snapshot.status === "failed";

  const { committedCount, committedRecords, mergedAggregates } = useMemo(
    () => extractCommittedOutputs(snapshot.chunks),
    [snapshot.chunks],
  );

  const expectedAggregates = useMemo(
    () => (selection.isFullSnapshot ? bundle.reference : computeAggregates(selection.events)),
    [selection, bundle.reference],
  );

  const workerBStatus = deriveWorkerDisplayStatus(snapshot.workers.B, snapshot);
  const workerAStatus = deriveWorkerDisplayStatus(snapshot.workers.A, snapshot);
  const workerBPaused = workerBStatus === "PAUSADO (CHECKPOINT)";
  const canKillB = snapshot.status === "running" && snapshot.workers.B.state !== "terminated";
  const canKillA = snapshot.status === "running" && snapshot.workers.A.state !== "terminated";

  const progressPct =
    snapshot.chunks.length > 0 ? Math.round((committedCount / snapshot.chunks.length) * 100) : 0;

  const handleStart = () => {
    setTamperOutcome(null);
    coordinator.start({
      selection,
      pythonReference: bundle.reference,
      chunkSize,
      demoDelayMs,
      pauseWorkerBFirstChunk,
    });
  };

  const handleReset = () => {
    setTamperOutcome(null);
    coordinator.reset();
  };

  const handleTerminate = (workerId: WorkerId) => {
    coordinator.terminateWorker(workerId);
  };

  const handleRunTamperTest = async () => {
    if (committedRecords.length === 0) return;
    setTamperRunning(true);
    try {
      const expectedRef = await resolveExpectedReference(selection, bundle.reference);
      const outcome = await runTamperVerificationDemo({
        committedRecords,
        plannedIds: selection.events.map((e) => e.id),
        expectedReference: expectedRef,
        referenceSource: selection.isFullSnapshot ? "python-snapshot" : "sequential-subset",
      });
      setTamperOutcome(outcome);
    } finally {
      setTamperRunning(false);
    }
  };

  const handleDownloadLog = () => {
    const payload = buildAuditExportPayload({
      snapshot,
      selection,
      manifest: bundle.manifest,
      pauseWorkerBFirstChunk,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `cluster-sur-bitacora-${snapshot.runId}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const verificationBadge = () => {
    if (!snapshot.verification) return null;
    if (snapshot.verification.status === "verified") {
      return <span className="verify-badge ok">VERIFICADO · 100 % COINCIDENTE</span>;
    }
    if (snapshot.verification.status === "partial") {
      return <span className="verify-badge warn">VERIFICACIÓN PARCIAL</span>;
    }
    return <span className="verify-badge fail">NO VERIFICADO · DISCREPANCIA DETECTADA</span>;
  };

  return (
    <div className="lab-layout">
      {/* Cabecera técnica de instrumento */}
      <section className="lab-command-header">
        <div className="lab-command-top">
          <div>
            <span className="lab-eyebrow">03 · VERIFICAR EN EL LABORATORIO DE RESILIENCIA</span>
            <h2 className="lab-title">Procesamiento distribuido real con dos Web Workers y recuperación ante fallos</h2>
            <p className="lab-subtitle">
              Conjunto activo: <strong>{selection.label}</strong> ({selection.events.length.toLocaleString("es-ES")}{" "}
              registros) · {selection.filterSummary}
            </p>
          </div>
          {!selection.isFullSnapshot && (
            <button
              type="button"
              className="btn lab-ghost-btn"
              disabled={isRunning}
              onClick={onResetToFullCatalog}
            >
              Usar catálogo completo (1,901 · Python)
            </button>
          )}
        </div>

        {/* Barra de controles reales */}
        <div className="lab-controls-bar">
          <div className="lab-config-group">
            <label className="lab-field">
              <span>Ritmo demostrativo</span>
              <select
                value={demoDelayMs}
                disabled={isRunning}
                onChange={(e) => setDemoDelayMs(Number(e.target.value))}
              >
                {SPEED_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="lab-field">
              <span>Tamaño de lote</span>
              <select
                value={chunkSize}
                disabled={isRunning}
                onChange={(e) => setChunkSize(Number(e.target.value))}
              >
                {CHUNK_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size} eventos/lote
                  </option>
                ))}
              </select>
            </label>

            <label className="lab-checkbox">
              <input
                type="checkbox"
                checked={pauseWorkerBFirstChunk}
                disabled={isRunning}
                onChange={(e) => setPauseWorkerBFirstChunk(e.target.checked)}
              />
              <span>Pausar Worker B en 1er lote (checkpoint)</span>
            </label>
          </div>

          <div className="lab-action-buttons">
            <button
              type="button"
              className="btn btn-primary"
              disabled={isRunning || selection.events.length === 0}
              onClick={handleStart}
            >
              {isRunning ? "Ejecutando…" : isFinished ? "Ejecutar nueva corrida" : "Iniciar 2 Workers"}
            </button>

            {workerBPaused && (
              <button
                type="button"
                className="btn lab-resume-btn"
                onClick={(event) => {
                  preserveFocus(event.currentTarget);
                  coordinator.resumePausedWorker("B");
                }}
              >
                Reanudar Worker B
              </button>
            )}

            <button
              type="button"
              className="btn btn-danger btn-kill"
              disabled={!canKillB}
              onClick={() => handleTerminate("B")}
            >
              DESCONECTAR WORKER B (terminate)
            </button>

            <button
              type="button"
              className="btn lab-ghost-btn"
              disabled={!canKillA}
              onClick={() => handleTerminate("A")}
              title="Prueba avanzada: desconectar también al trabajador A"
            >
              Desconectar A
            </button>

            <button
              type="button"
              className="btn lab-ghost-btn"
              disabled={snapshot.status === "idle"}
              onClick={handleReset}
            >
              Reiniciar
            </button>
          </div>
        </div>

        <p className="lab-disclaimer-line">
          Nota técnica: la pausa configurable por lote hace observable el protocolo en vivo y no representa un benchmark de velocidad. El botón rojo ejecuta <code className="mono">worker.terminate()</code> real sobre el hilo del navegador.
        </p>
      </section>

      {/* Banner guiado cuando Worker B está en pausa esperando desconexión */}
      {workerBPaused && (
        <section className="lab-callout warn" role="status" aria-live="polite">
          <strong>Worker B está pausado tras procesar el primer registro de su lote (CHECKPOINT).</strong>{" "}
          Worker A sigue confirmando otros lotes en paralelo. Pulsa el botón rojo{" "}
          <strong>DESCONECTAR WORKER B</strong> para terminar su hilo real y observar cómo el coordinador conserva
          los lotes confirmados y reasigna únicamente el lote inconcluso con <code className="mono">attemptToken #2</code>.
        </section>
      )}

      {/* Banner de fallo explícito (p. ej. si se desconectan ambos workers) */}
      {snapshot.status === "failed" && snapshot.failureReason && (
        <section className="lab-callout danger" role="alert">
          <strong>Corrida detenida con fallo explícito:</strong> {snapshot.failureReason}
        </section>
      )}

      {/* Barra de progreso global */}
      <section className="panel lab-progress-panel">
        <div className="lab-progress-head">
          <div>
            <strong id={progressLabel}>Progreso de confirmación</strong>
            <span className="mono lab-run-id"> · {snapshot.runId}</span>
          </div>
          <span className="mono">
            {committedCount} / {snapshot.chunks.length} lotes confirmados ({progressPct}%) ·{" "}
            {committedRecords.length.toLocaleString("es-ES")} /{" "}
            {(snapshot.totalEvents || selection.events.length).toLocaleString("es-ES")} registros
          </span>
        </div>
        <div
          ref={progressRef}
          className="lab-progress-track"
          role="progressbar"
          tabIndex={-1}
          aria-labelledby={progressLabel}
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={`lab-progress-fill ${snapshot.status === "failed" ? "fail" : snapshot.status === "verified" ? "ok" : ""}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </section>

      {/* Panel de Trabajadores: Worker A y Worker B */}
      <section className="workers-grid" aria-label="Estado de trabajadores Web Worker">
        {(["A", "B"] as const).map((id) => {
          const worker = snapshot.workers[id];
          const historicalProbe = worker.state === "terminated" && worker.probe.lastAnsweredProbeId !== null;
          const displayStatus = id === "A" ? workerAStatus : workerBStatus;
          const statusClass =
            displayStatus === "DESCONECTADO"
              ? "terminated"
              : displayStatus === "PAUSADO (CHECKPOINT)"
                ? "paused"
                : displayStatus === "RECUPERANDO"
                  ? "recovering"
                  : displayStatus === "PROCESANDO"
                    ? "processing"
                    : "idle";

          return (
            <article key={id} className={`panel worker-card worker-${statusClass}`}>
              <div className="worker-card-head">
                <div>
                  <h3 className="worker-name">Worker {id}</h3>
                  <span className="worker-role">Hilo Web Worker independiente ({id === "A" ? "Primario" : "Secundario / Objetivo de falla"})</span>
                </div>
                <span className={`status-pill pill-${statusClass}`}>{displayStatus}</span>
              </div>

              <div className="worker-metrics-grid mono">
                <div>
                  <span className="wm-label">Lote activo</span>
                  <strong>
                    {worker.currentChunkId !== null
                      ? `#${worker.currentChunkId} (token #${worker.currentAttemptToken})`
                      : "—"}
                  </strong>
                </div>
                <div>
                  <span className="wm-label">Lotes confirmados</span>
                  <strong>
                    {worker.committedChunks} / {worker.assignedChunks} asignados
                  </strong>
                </div>
                <div>
                  <span className="wm-label">Registros confirmados</span>
                  <strong>{worker.processedRecords.toLocaleString("es-ES")}</strong>
                </div>
                <div>
                  <span className="wm-label">Tiempo activo / Errores</span>
                  <strong>
                    {worker.activeTimeMs} ms · {worker.errors} err
                  </strong>
                </div>
              </div>

              <div className="worker-probe-bar">
                <button
                  type="button"
                  className="btn worker-probe-btn"
                  aria-label={`Diagnosticar Worker ${id} (PING)`}
                  disabled={
                    snapshot.status !== "running" ||
                    worker.state !== "busy" ||
                    worker.currentChunkId === null ||
                    worker.probe.status === "pending"
                  }
                  onClick={() => coordinator.requestWorkerProbe(id)}
                >
                  {worker.probe.status === "pending" ? "Consultando PING…" : `Diagnosticar ${id} (PING)`}
                </button>
                <div
                  className={`worker-probe-status probe-${historicalProbe ? "historical" : worker.probe.status}`}
                  data-testid={`worker-${id}-probe-status`}
                  aria-live="polite"
                >
                  {historicalProbe ? (
                    <>
                      Último PONG antes de la desconexión: #{worker.probe.lastAnsweredProbeId}
                      {worker.probe.lastAnsweredAtUtc && (
                        <> · <time dateTime={worker.probe.lastAnsweredAtUtc}>
                          {probeTimeFormat.format(new Date(worker.probe.lastAnsweredAtUtc))} UTC
                        </time></>
                      )}
                    </>
                  ) : (
                    <>
                      {worker.probe.status === "idle" && "Diagnóstico liveness: sin consulta manual."}
                      {worker.probe.status === "pending" &&
                        `Diagnóstico liveness: PING #${worker.probe.pendingProbeId} pendiente…`}
                      {worker.probe.status === "answered" &&
                        `Diagnóstico liveness: PONG #${worker.probe.lastAnsweredProbeId} (${
                          worker.probe.lastReportedPhase === "paused" ? "en pausa" : "procesando"
                        }) · solo disponibilidad (no implica avance ni commit).`}
                      {worker.probe.status === "send_failed" &&
                        `Diagnóstico liveness: fallo al enviar PING (${
                          worker.probe.lastError ?? "canal no disponible"
                        }). El Worker y el lote continúan sin cambios.`}
                    </>
                  )}
                  {worker.probe.rejectedCount > 0 && (
                    <span className="mono">
                      {" "}
                      · {worker.probe.rejectedCount} respuesta(s) descartada(s)
                    </span>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {/* Cola de procesamiento (Lotes) */}
      <section className="panel" aria-labelledby="queue-heading">
        <div className="panel-header">
          <div>
            <h3 id="queue-heading" className="panel-title">
              Cola de lotes e idempotencia por token de intento
            </h3>
            <p className="panel-subtitle">
              Los lotes confirmados quedan sellados y nunca regresan a la cola. Toda reasignación incrementa <code className="mono">attemptToken</code>.
            </p>
          </div>
          <div className="queue-legend">
            <span className="q-dot q-pending">Pendiente</span>
            <span className="q-dot q-processing">En curso</span>
            <span className="q-dot q-paused">Pausado</span>
            <span className="q-dot q-reassigned">Reasignado</span>
            <span className="q-dot q-committed">Confirmado</span>
          </div>
        </div>

        {snapshot.chunks.length === 0 ? (
          <p className="panel-subtitle">
            Pulsa <strong>Iniciar 2 Workers</strong> para dividir los {selection.events.length.toLocaleString("es-ES")}{" "}
            eventos en lotes reales y observar su procesamiento paralelo.
          </p>
        ) : (
          <div className="chunks-grid">
            {snapshot.chunks.map((chunk) => {
              const display = deriveChunkDisplayStatus(chunk);
              const owner =
                chunk.state.status === "assigned" || chunk.state.status === "committed"
                  ? chunk.state.assignment.workerId
                  : null;
              const token =
                chunk.state.status === "assigned" || chunk.state.status === "committed"
                  ? chunk.state.assignment.attemptToken
                  : chunk.state.lastToken;

              const cssState =
                display === "CONFIRMADO"
                  ? "committed"
                  : display === "ERROR"
                    ? "error"
                    : display === "PAUSADO"
                      ? "paused"
                      : display === "REASIGNADO"
                        ? "reassigned"
                        : display === "PENDIENTE"
                          ? "pending"
                          : "processing";

              return (
                <div
                  key={chunk.chunkId}
                  className={`chunk-tile chunk-${cssState} ${chunk.reassigned ? "was-reassigned" : ""}`}
                >
                  <div className="chunk-top mono">
                    <strong>#{chunk.chunkId}</strong>
                    <span>{chunk.recordCount} ev.</span>
                  </div>
                  <div className="chunk-status">{display}</div>
                  <div className="chunk-meta mono">
                    <span>{owner ? `W-${owner}` : "Cola"}</span>
                    <span>tok:{token} · int:{chunk.attempts}</span>
                  </div>
                  {chunk.reassigned && chunk.state.status === "committed" && (
                    <div className="chunk-recovered-tag">Recuperado</div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Panel de Auditoría y Verificación Independiente */}
      {snapshot.verification && (
        <section className="panel audit-panel" aria-labelledby="audit-heading">
          <div className="panel-header">
            <div>
              <h3 id="audit-heading" className="panel-title">
                Auditoría de integridad y verificación independiente
              </h3>
              <p className="panel-subtitle">
                Fuente de contraste:{" "}
                <strong>
                  {snapshot.verification.referenceSource === "python-snapshot"
                    ? "reference.json generado independientemente en Python (build_reference.py)"
                    : "Cálculo secuencial independiente sobre el subconjunto filtrado"}
                </strong>
              </p>
            </div>
            {verificationBadge()}
          </div>

          <div className="audit-kpi-grid mono">
            <div className="audit-kpi">
              <span>Esperados / Devueltos</span>
              <strong>
                {snapshot.verification.expectedTotal} / {snapshot.verification.returnedTotal}
              </strong>
            </div>
            <div className="audit-kpi">
              <span>IDs únicos verificados</span>
              <strong>{snapshot.verification.uniqueReturnedIds}</strong>
            </div>
            <div className={`audit-kpi ${snapshot.verification.missingIds.length > 0 ? "bad" : "good"}`}>
              <span>Registros perdidos</span>
              <strong>{snapshot.verification.missingIds.length}</strong>
            </div>
            <div className={`audit-kpi ${snapshot.verification.duplicateIds.length > 0 ? "bad" : "good"}`}>
              <span>Registros duplicados</span>
              <strong>{snapshot.verification.duplicateIds.length}</strong>
            </div>
            <div className="audit-kpi">
              <span>Lotes conservados al fallo</span>
              <strong>{snapshot.preservedCommitsAtFailure}</strong>
            </div>
            <div className="audit-kpi">
              <span>Lotes reasignados</span>
              <strong>{snapshot.reassignedChunksCount}</strong>
            </div>
            <div className="audit-kpi">
              <span>Intentos descartados</span>
              <strong>{snapshot.discardedAttemptsCount}</strong>
            </div>
            <div className="audit-kpi">
              <span>Tiempo de recuperación</span>
              <strong>{snapshot.recoveryTimeMs !== null ? `${snapshot.recoveryTimeMs} ms` : "Sin fallo"}</strong>
            </div>
          </div>

          {/* Tabla comparativa de agregados */}
          <div className="audit-tables-grid">
            <div>
              <h4 className="audit-subhead" id={aggregateTableLabel}>Comparación de agregados (Workers vs. Referencia)</h4>
              <div className="audit-table-scroll" role="region" aria-labelledby={aggregateTableLabel} tabIndex={0}>
                <table className="audit-table mono">
                  <thead>
                    <tr>
                      <th>Categoría</th>
                      <th>Workers</th>
                      <th>Referencia</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {MAGNITUDE_BINS.map((bin) => {
                      const act = mergedAggregates.magnitudeCounts[bin];
                      const exp = expectedAggregates.magnitudeCounts[bin];
                      return (
                        <tr key={bin}>
                          <td>Mag {bin}</td>
                          <td>{act}</td>
                          <td>{exp}</td>
                          <td className={act === exp ? "cell-ok" : "cell-bad"}>{act === exp ? "OK" : "DIFF"}</td>
                        </tr>
                      );
                    })}
                    {(
                      [
                        ["shallow", "Prof. superficial (<70 km)"],
                        ["intermediate", "Prof. intermedia (70–300 km)"],
                        ["deep", "Prof. profunda (≥300 km)"],
                      ] as const
                    ).map(([bin, label]) => {
                      const act = mergedAggregates.depthCounts[bin];
                      const exp = expectedAggregates.depthCounts[bin];
                      return (
                        <tr key={bin}>
                          <td>{label}</td>
                          <td>{act}</td>
                          <td>{exp}</td>
                          <td className={act === exp ? "cell-ok" : "cell-bad"}>{act === exp ? "OK" : "DIFF"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Hashes SHA-256 + Prueba de alteración */}
            <div className="hashes-box">
              <h4 className="audit-subhead">Integridad criptográfica SHA-256 (Canonicalización v1.0)</h4>
              <div className="hash-row">
                <span className="hash-label">recordsHash (obtenido por Workers)</span>
                <code className="mono hash-val">{snapshot.verification.computedRecordsHash ?? "No disponible"}</code>
              </div>
              <div className="hash-row">
                <span className="hash-label">recordsHash (referencia esperada)</span>
                <code className="mono hash-val">{snapshot.verification.expectedRecordsHash}</code>
              </div>
              <div className="hash-row">
                <span className="hash-label">aggregatesHash (obtenido por Workers)</span>
                <code className="mono hash-val">{snapshot.verification.computedAggregatesHash ?? "No disponible"}</code>
              </div>
              <div className="hash-row">
                <span className="hash-label">aggregatesHash (referencia esperada)</span>
                <code className="mono hash-val">{snapshot.verification.expectedAggregatesHash}</code>
              </div>

              {snapshot.verification.computedStatistics && (
                <div className="stats-parity-strip mono">
                  Media mag: {snapshot.verification.computedStatistics.meanMagnitude} (ref:{" "}
                  {snapshot.verification.expectedStatistics.meanMagnitude}) · Media prof:{" "}
                  {snapshot.verification.computedStatistics.meanDepthKm} km (ref:{" "}
                  {snapshot.verification.expectedStatistics.meanDepthKm} km) · Tolerancia: 0 (paridad exacta BigInt/binary64)
                </div>
              )}

              <div className="tamper-box">
                <div className="tamper-head">
                  <strong>Prueba de alteración en vivo</strong>
                  <div className="tamper-actions">
                    <button
                      type="button"
                      className="btn"
                      disabled={tamperRunning}
                      onClick={() => void handleRunTamperTest()}
                    >
                      {tamperRunning ? "Calculando SHA-256…" : "Simular alteración de 1 registro (+0.00001 M)"}
                    </button>
                    {tamperOutcome && (
                      <button type="button" className="chip-btn" onClick={(event) => {
                        preserveFocus(event.currentTarget);
                        setTamperOutcome(null);
                      }}>
                        Limpiar prueba
                      </button>
                    )}
                  </div>
                </div>

                {tamperOutcome && (
                  <div className="tamper-result" role="status">
                    <div className="tamper-verdict">
                      Estado tras alterar <code className="mono">{tamperOutcome.mutatedEventId}</code> (M{" "}
                      {tamperOutcome.originalMag} → {tamperOutcome.tamperedMag}):{" "}
                      <strong>{tamperOutcome.report.status === "unverified" ? "NO VERIFICADO (ALTERACIÓN DETECTADA)" : tamperOutcome.report.status}</strong>
                    </div>
                    <div className="mono tamper-hash-diff">
                      Nuevo recordsHash: {tamperOutcome.report.computedRecordsHash}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Bitácora cronológica y exportación JSON */}
      <section className="panel" aria-labelledby="log-heading">
        <div className="panel-header">
          <div>
            <h3 id="log-heading" className="panel-title">
              Bitácora de ejecución reproducible ({snapshot.logs.length} eventos)
            </h3>
            <p className="panel-subtitle">
              Registro cronológico completo de asignaciones, checkpoints, desconexión, reasignaciones y verificación
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={snapshot.logs.length === 0}
            onClick={handleDownloadLog}
          >
            Descargar bitácora JSON
          </button>
        </div>

        {snapshot.logs.length === 0 ? (
          <p className="panel-subtitle">Aún no hay eventos registrados en la bitácora.</p>
        ) : (
          <div className="log-scroll" role="log" aria-live="polite">
            {[...snapshot.logs].reverse().map((entry) => (
              <div key={entry.seq} className={`log-line log-${entry.kind.toLowerCase()}`}>
                <span className="mono log-time">+{entry.elapsedMs}ms</span>
                <span className="mono log-kind">{entry.kind}</span>
                <span className="log-msg">{entry.message}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}