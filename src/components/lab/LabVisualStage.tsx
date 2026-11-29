import { useEffect, useState, type RefObject } from "react";
import type { ChunkSnapshot, LabRunSnapshot, WorkerId } from "../../types/app";
import {
  deriveChunkVisualCell,
  deriveWorkerVisualNode,
  type ChunkVisualCell,
  type LabVisualStage,
  type RecoveryNarrativeSummary,
  type WorkerVisualNode,
  type WorkerVisualTone,
} from "../../domain/labVisualModel";

interface LabVisualStageProps {
  readonly snapshot: LabRunSnapshot;
  readonly visualStage: LabVisualStage;
  readonly recoveryNarrative: RecoveryNarrativeSummary | null;
  readonly committedCount: number;
  readonly committedRecordsCount: number;
  readonly totalEvents: number;
  readonly previewChunkSize: number;
  readonly progressPct: number;
  readonly progressRef: RefObject<HTMLDivElement | null>;
  readonly progressLabelId: string;
  readonly workerBPaused: boolean;
  readonly onRequestProbe: (workerId: WorkerId) => void;
}

const probeTimeFormat = new Intl.DateTimeFormat("es-ES", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "UTC",
});

function connectorColor(tone: WorkerVisualTone): string {
  if (tone === "terminated") return "#dc2626";
  if (tone === "paused") return "#d97706";
  if (tone === "recovering") return "#b9114a";
  if (tone === "processing") return "#ff706f";
  if (tone === "completed") return "#059669";
  if (tone === "error") return "#b91c1c";
  return "#64748b";
}

function WorkerStageCard({
  node,
  snapshot,
  onRequestProbe,
}: {
  readonly node: WorkerVisualNode;
  readonly snapshot: LabRunSnapshot;
  readonly onRequestProbe: (workerId: WorkerId) => void;
}) {
  const worker = snapshot.workers[node.id];
  const historicalProbe = node.tone === "terminated" && worker.probe.lastAnsweredProbeId !== null;
  const totalChunks = snapshot.chunks.length;
  const chunkDotCount = Math.max(0, worker.assignedChunks);

  return (
    <article className={`panel worker-card worker-${node.tone}`}>
      <div className="worker-card-head">
        <div>
          <div className="worker-title-row">
            <h3 className="worker-name">Worker {node.id}</h3>
            <span className="worker-human-chip">{node.humanLabel}</span>
          </div>
          <span className="worker-role">{node.roleLabel}</span>
        </div>
        <span className={`status-pill pill-${node.tone}`}>{node.displayStatus}</span>
      </div>

      <p className="worker-human-summary">{node.humanSummary}</p>

      {/* Progreso discreto por lotes reales (nunca barra ficticia) */}
      <div className="worker-discrete-progress" aria-label={`Lotes asignados a Worker ${node.id}`}>
        <div className="worker-discrete-head mono">
          <span>
            Confirmados: <strong>{node.committedChunks}</strong> / {node.assignedChunks} asignados
            {totalChunks > 0 ? ` (de ${totalChunks})` : ""}
          </span>
          <span>{node.processedRecords.toLocaleString("es-ES")} eventos</span>
        </div>
        {chunkDotCount > 0 && (
          <div className="worker-dots-row" aria-hidden="true">
            {Array.from({ length: chunkDotCount }, (_, i) => (
              <span
                key={i}
                className={`worker-chunk-dot ${i < node.committedChunks ? "is-committed" : "is-assigned"}`}
              />
            ))}
          </div>
        )}
      </div>

      <div className="worker-metrics-grid mono">
        <div>
          <span className="wm-label">Lote activo</span>
          <strong>
            {node.activeChunkId !== null
              ? `#${node.activeChunkId} (token #${node.activeAttemptToken})`
              : "—"}
          </strong>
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
          aria-label={`Diagnosticar Worker ${node.id} (PING)`}
          disabled={
            snapshot.status !== "running" ||
            worker.state !== "busy" ||
            worker.currentChunkId === null ||
            worker.probe.status === "pending"
          }
          onClick={() => onRequestProbe(node.id)}
        >
          {worker.probe.status === "pending" ? "Consultando PING…" : `Diagnosticar ${node.id} (PING)`}
        </button>
        <div
          className={`worker-probe-status probe-${historicalProbe ? "historical" : worker.probe.status}`}
          data-testid={`worker-${node.id}-probe-status`}
          aria-live="polite"
        >
          {historicalProbe ? (
            <>
              Último PONG antes de la desconexión: #{worker.probe.lastAnsweredProbeId}
              {worker.probe.lastAnsweredAtUtc && (
                <>
                  {" "}
                  ·{" "}
                  <time dateTime={worker.probe.lastAnsweredAtUtc}>
                    {probeTimeFormat.format(new Date(worker.probe.lastAnsweredAtUtc))} UTC
                  </time>
                </>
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
}

export default function LabVisualStage({
  snapshot,
  visualStage,
  recoveryNarrative,
  committedCount,
  committedRecordsCount,
  totalEvents,
  previewChunkSize,
  progressPct,
  progressRef,
  progressLabelId,
  workerBPaused,
  onRequestProbe,
}: LabVisualStageProps) {
  const [selectedChunkId, setSelectedChunkId] = useState<number | null>(null);

  useEffect(() => {
    setSelectedChunkId(null);
  }, [snapshot.runId]);

  const nodeA = deriveWorkerVisualNode(snapshot.workers.A, snapshot);
  const nodeB = deriveWorkerVisualNode(snapshot.workers.B, snapshot);
  const chunkCells: readonly ChunkVisualCell[] = snapshot.chunks.map(deriveChunkVisualCell);
  const previewTotalChunks = Math.max(1, Math.ceil(totalEvents / Math.max(1, previewChunkSize)));

  const selectedChunk: ChunkVisualCell | null =
    selectedChunkId !== null
      ? chunkCells.find((c) => c.chunkId === selectedChunkId) ?? null
      : chunkCells.find((c) => c.isRecovered || c.isActiveReassign) ?? chunkCells[0] ?? null;

  const selectedRawChunk: ChunkSnapshot | null =
    selectedChunk !== null
      ? snapshot.chunks.find((c) => c.chunkId === selectedChunk.chunkId) ?? null
      : null;

  return (
    <section className="lab-visual-stage" aria-label="Sistema visual de procesamiento distribuido">
      {/* Banner guiado cuando Worker B está pausado esperando desconexión */}
      {workerBPaused && (
        <section className="lab-callout warn" role="status" aria-live="polite">
          <strong>Worker B está pausado en checkpoint tras su primer registro.</strong> Worker A continúa confirmando
          otros lotes. Pulsa <strong>DESCONECTAR WORKER B (terminate)</strong> para provocar la falla real y ver la
          reasignación automática con <code className="mono">attemptToken #2</code>.
        </section>
      )}

      {/* Resumen persistente de recuperación (sigue visible aunque termine rápido) */}
      {recoveryNarrative && (
        <section
          className={`lab-callout recovery-narrative ${snapshot.status === "failed" ? "danger" : "recovery-amber"}`}
          data-testid="lab-recovery-narrative"
          role="status"
        >
          <div className="recovery-narrative-head">
            <strong>{recoveryNarrative.headline}</strong>
            <span className="mono recovery-token-pill">
              token máx. #{recoveryNarrative.maxObservedToken} · conservados:{" "}
              {recoveryNarrative.preservedCommitsAtFailure}
            </span>
          </div>
          <p className="recovery-citizen-copy">{recoveryNarrative.citizenExplanation}</p>
          <p className="recovery-tech-note mono">{recoveryNarrative.tokenExplanation}</p>
        </section>
      )}

      {/* Diagrama vivo Coordinador <-> Worker A / Worker B */}
      <section className="panel topology-stage-card" aria-label="Topología viva del coordinador">
        <div className="topology-header-row">
          <div>
            <span className="topology-eyebrow mono">NIVEL 2 · SISTEMA EN VIVO</span>
            <h3 className="topology-headline">{visualStage.headline}</h3>
          </div>
          <span className="mono topology-progress-pill">
            {committedCount} / {snapshot.chunks.length || previewTotalChunks} lotes ·{" "}
            {committedRecordsCount.toLocaleString("es-ES")} / {totalEvents.toLocaleString("es-ES")} eventos
          </span>
        </div>

        <div className="topology-diagram-wrap">
          <div className="coordinator-hub" data-stage={visualStage.stage}>
            <span className="coordinator-badge mono">COORDINADOR CENTRAL</span>
            <strong>Orquestador de cola e idempotencia</strong>
            <span>
              {snapshot.status === "idle"
                ? `Dividirá ${totalEvents.toLocaleString("es-ES")} eventos en ~${previewTotalChunks} lotes de ${previewChunkSize}`
                : snapshot.status === "running"
                  ? "Reparte lotes y vigila fencing tokens para descartar duplicados"
                  : snapshot.status === "verified"
                    ? "Consolidó los lotes en orden determinista y validó SHA-256"
                    : snapshot.status === "failed"
                      ? "Ejecución detenida sin trabajadores activos"
                      : "Consolidando y verificando integridad final"}
            </span>
          </div>

          <svg
            viewBox="0 0 600 66"
            className="topology-connectors-svg"
            aria-hidden="true"
          >
            {/* Conector izquierda (Worker A) */}
            <path
              d="M300 4 C300 34, 150 28, 150 62"
              fill="none"
              stroke={connectorColor(nodeA.tone)}
              strokeWidth="3.2"
              strokeDasharray={nodeA.tone === "terminated" || nodeA.tone === "paused" ? "6 6" : undefined}
              className={nodeA.tone === "processing" || nodeA.tone === "recovering" ? "flow-animated" : ""}
            />
            {nodeA.tone === "terminated" ? (
              <g transform="translate(150, 44)">
                <line x1="-7" y1="-7" x2="7" y2="7" stroke="#dc2626" strokeWidth="3" strokeLinecap="round" />
                <line x1="7" y1="-7" x2="-7" y2="7" stroke="#dc2626" strokeWidth="3" strokeLinecap="round" />
              </g>
            ) : (
              <circle cx="150" cy="60" r="5" fill={connectorColor(nodeA.tone)} />
            )}

            {/* Conector derecha (Worker B) */}
            <path
              d="M300 4 C300 34, 450 28, 450 62"
              fill="none"
              stroke={connectorColor(nodeB.tone)}
              strokeWidth="3.2"
              strokeDasharray={nodeB.tone === "terminated" || nodeB.tone === "paused" ? "6 6" : undefined}
              className={nodeB.tone === "processing" || nodeB.tone === "recovering" ? "flow-animated" : ""}
            />
            {nodeB.tone === "terminated" ? (
              <g transform="translate(450, 44)">
                <line x1="-7" y1="-7" x2="7" y2="7" stroke="#dc2626" strokeWidth="3" strokeLinecap="round" />
                <line x1="7" y1="-7" x2="-7" y2="7" stroke="#dc2626" strokeWidth="3" strokeLinecap="round" />
              </g>
            ) : (
              <circle cx="450" cy="60" r="5" fill={connectorColor(nodeB.tone)} />
            )}
          </svg>
        </div>

        {/* Barra de progreso global real */}
        <div className="lab-progress-panel">
          <div className="lab-progress-head">
            <div>
              <strong id={progressLabelId}>Progreso de confirmación</strong>
              <span className="mono lab-run-id"> · {snapshot.runId}</span>
            </div>
            <span className="mono">{progressPct}% confirmado</span>
          </div>
          <div
            ref={progressRef}
            className="lab-progress-track"
            role="progressbar"
            tabIndex={-1}
            aria-labelledby={progressLabelId}
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={`lab-progress-fill ${
                snapshot.status === "failed" ? "fail" : snapshot.status === "verified" ? "ok" : ""
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Dos unidades reales Web Worker */}
        <div className="workers-grid" aria-label="Estado de trabajadores Web Worker">
          <WorkerStageCard node={nodeA} snapshot={snapshot} onRequestProbe={onRequestProbe} />
          <WorkerStageCard node={nodeB} snapshot={snapshot} onRequestProbe={onRequestProbe} />
        </div>
      </section>

      {/* Cola visual de lotes reales */}
      <section className="panel" aria-labelledby="queue-heading">
        <div className="panel-header">
          <div>
            <h3 id="queue-heading" className="panel-title">
              Cola de lotes e idempotencia por token de intento ({snapshot.chunks.length || previewTotalChunks} lotes)
            </h3>
            <p className="panel-subtitle">
              Haz clic o enfoca cualquier lote para ver su asignación real. Los lotes confirmados quedan sellados y toda
              reasignación incrementa <code className="mono">attemptToken</code>.
            </p>
          </div>
          <div className="queue-legend">
            <span className="q-dot q-pending">○ Pendiente</span>
            <span className="q-dot q-processing">▶ En curso</span>
            <span className="q-dot q-paused">⏸ Pausado</span>
            <span className="q-dot q-reassigned">↻ Reasignado</span>
            <span className="q-dot q-committed">✓ Confirmado</span>
          </div>
        </div>

        {chunkCells.length === 0 ? (
          <div className="chunks-preview-note">
            <p className="panel-subtitle">
              Al iniciar la corrida, los <strong>{totalEvents.toLocaleString("es-ES")}</strong> eventos se dividirán
              automáticamente en <strong>{previewTotalChunks}</strong> lotes de hasta{" "}
              <span className="mono">{previewChunkSize}</span> registros.
            </p>
          </div>
        ) : (
          <>
            <div className="chunks-grid" role="list" aria-label="Estado de lotes de procesamiento">
              {chunkCells.map((cell) => {
                const isSelected = selectedChunk?.chunkId === cell.chunkId;
                return (
                  <button
                    key={cell.chunkId}
                    type="button"
                    role="listitem"
                    className={`chunk-tile chunk-${cell.tone} ${cell.isRecovered ? "was-reassigned" : ""} ${
                      isSelected ? "is-selected" : ""
                    }`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedChunkId(cell.chunkId)}
                  >
                    <div className="chunk-top mono">
                      <strong>#{cell.chunkId}</strong>
                      <span>{cell.recordCount} ev.</span>
                    </div>
                    <div className="chunk-status">
                      <span aria-hidden="true">{cell.icon}</span> {cell.rawStatus}
                    </div>
                    <div className="chunk-meta mono">
                      <span>{cell.owner ? `W-${cell.owner}` : "Cola"}</span>
                      <span>
                        tok:{cell.token} · int:{cell.attempts}
                      </span>
                    </div>
                    {cell.isRecovered && <div className="chunk-recovered-tag">↺ Recuperado</div>}
                  </button>
                );
              })}
            </div>

            {selectedChunk && selectedRawChunk && (
              <div className="chunk-inspector-bar" role="status" data-testid="chunk-detail-inspector">
                <div className="chunk-inspector-title">
                  <strong className="mono">Lote #{selectedChunk.chunkId}</strong> ·{" "}
                  <span>
                    {selectedChunk.icon} {selectedChunk.shortLabel} ({selectedChunk.rawStatus})
                  </span>
                </div>
                <div className="chunk-inspector-meta mono">
                  <span>Eventos: {selectedChunk.recordCount}</span>
                  <span>Worker: {selectedChunk.owner ? `Worker ${selectedChunk.owner}` : "En cola"}</span>
                  <span>attemptToken: #{selectedChunk.token}</span>
                  <span>Intentos: {selectedChunk.attempts}</span>
                  <span>Recuperado tras falla: {selectedChunk.isRecovered ? "Sí" : "No"}</span>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </section>
  );
}
