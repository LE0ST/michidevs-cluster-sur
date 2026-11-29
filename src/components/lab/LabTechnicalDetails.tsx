import { useId } from "react";
import type { Aggregates, LabDatasetSelection, LabRunSnapshot } from "../../types/app";
import { MAGNITUDE_BINS } from "../../domain/canonical";
import type { TamperTestOutcome } from "../../domain/labAudit";

interface LabTechnicalDetailsProps {
  readonly snapshot: LabRunSnapshot;
  readonly selection: LabDatasetSelection;
  readonly mergedAggregates: Aggregates;
  readonly expectedAggregates: Aggregates;
  readonly tamperOutcome: TamperTestOutcome | null;
  readonly tamperRunning: boolean;
  readonly isOpen: boolean;
  readonly onToggleOpen: (open: boolean) => void;
  readonly onRunTamperTest: () => void;
  readonly onClearTamperTest: (button: HTMLButtonElement) => void;
  readonly onDownloadLog: () => void;
}

export default function LabTechnicalDetails({
  snapshot,
  selection,
  mergedAggregates,
  expectedAggregates,
  tamperOutcome,
  tamperRunning,
  isOpen,
  onToggleOpen,
  onRunTamperTest,
  onClearTamperTest,
  onDownloadLog,
}: LabTechnicalDetailsProps) {
  const aggregateTableLabel = useId();
  const verification = snapshot.verification;

  return (
    <details
      className="panel lab-tech-details"
      data-testid="lab-technical-details"
      open={isOpen}
    >
      <summary
        className="lab-tech-summary"
        onClick={(e) => {
          e.preventDefault();
          onToggleOpen(!isOpen);
        }}
      >
        <div>
          <span className="topology-eyebrow mono">NIVEL 4 · DETALLES CIENTÍFICOS Y AUDITORÍA</span>
          <span className="lab-tech-title">
            Hashes SHA-256, tabla de agregados, fencing tokens, bitácora ({snapshot.logs.length} eventos) y prueba de alteración
          </span>
        </div>
        <span className="lab-tech-pill mono">
          {isOpen ? "Ocultar detalles técnicos" : "Desplegar detalles técnicos"}
        </span>
      </summary>

      <div className="lab-tech-body">
        <div className="lab-tech-run-meta mono">
          <span>runId: {snapshot.runId}</span>
          <span>gen: {snapshot.generation}</span>
          <span>chunkSize: {snapshot.chunkSize}</span>
          <span>catálogo: {selection.label}</span>
        </div>

        {/* Panel completo de auditoría e integridad */}
        {verification && (
          <section className="audit-panel-inner" aria-labelledby="audit-heading">
            <h3 id="audit-heading" className="audit-subhead">
              Métricas de auditoría e idempotencia
            </h3>

            <div className="audit-kpi-grid mono">
              <div className="audit-kpi">
                <span>Esperados / Devueltos</span>
                <strong>
                  {verification.expectedTotal} / {verification.returnedTotal}
                </strong>
              </div>
              <div className="audit-kpi">
                <span>IDs únicos verificados</span>
                <strong>{verification.uniqueReturnedIds}</strong>
              </div>
              <div className={`audit-kpi ${verification.missingIds.length > 0 ? "bad" : "good"}`}>
                <span>Registros perdidos</span>
                <strong>{verification.missingIds.length}</strong>
              </div>
              <div className={`audit-kpi ${verification.duplicateIds.length > 0 ? "bad" : "good"}`}>
                <span>Registros duplicados</span>
                <strong>{verification.duplicateIds.length}</strong>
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

            <div className="audit-tables-grid">
              <div>
                <h4 className="audit-subhead" id={aggregateTableLabel}>
                  Comparación de agregados (Workers vs. Referencia)
                </h4>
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

              <div className="hashes-box">
                <h4 className="audit-subhead">Integridad criptográfica SHA-256 (Canonicalización v1.0)</h4>
                <div className="hash-row">
                  <span className="hash-label">recordsHash (obtenido por Workers)</span>
                  <code className="mono hash-val">{verification.computedRecordsHash ?? "No disponible"}</code>
                </div>
                <div className="hash-row">
                  <span className="hash-label">recordsHash (referencia esperada)</span>
                  <code className="mono hash-val">{verification.expectedRecordsHash}</code>
                </div>
                <div className="hash-row">
                  <span className="hash-label">aggregatesHash (obtenido por Workers)</span>
                  <code className="mono hash-val">{verification.computedAggregatesHash ?? "No disponible"}</code>
                </div>
                <div className="hash-row">
                  <span className="hash-label">aggregatesHash (referencia esperada)</span>
                  <code className="mono hash-val">{verification.expectedAggregatesHash}</code>
                </div>

                {verification.computedStatistics && (
                  <div className="stats-parity-strip mono">
                    Media mag: {verification.computedStatistics.meanMagnitude} (ref:{" "}
                    {verification.expectedStatistics.meanMagnitude}) · Media prof:{" "}
                    {verification.computedStatistics.meanDepthKm} km (ref:{" "}
                    {verification.expectedStatistics.meanDepthKm} km) · Tolerancia: 0 (paridad exacta BigInt/binary64)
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
                        onClick={onRunTamperTest}
                      >
                        {tamperRunning ? "Calculando SHA-256…" : "Simular alteración de 1 registro (+0.00001 M)"}
                      </button>
                      {tamperOutcome && (
                        <button
                          type="button"
                          className="chip-btn"
                          onClick={(event) => onClearTamperTest(event.currentTarget)}
                        >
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
                        <strong>
                          {tamperOutcome.report.status === "unverified"
                            ? "NO VERIFICADO (ALTERACIÓN DETECTADA)"
                            : tamperOutcome.report.status}
                        </strong>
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

        {/* Bitácora cronológica y descarga JSON */}
        <section className="log-panel-inner" aria-labelledby="log-heading">
          <div className="panel-header">
            <div>
              <h4 id="log-heading" className="audit-subhead">
                Bitácora de ejecución reproducible ({snapshot.logs.length} eventos)
              </h4>
              <p className="panel-subtitle">
                Registro cronológico completo de asignaciones, checkpoints, desconexión, reasignaciones y verificación
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={snapshot.logs.length === 0}
              onClick={onDownloadLog}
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
    </details>
  );
}
