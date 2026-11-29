import type { LabRunSnapshot, VerificationReport } from "../../types/app";
import type { RecoveryNarrativeSummary } from "../../domain/labVisualModel";

interface LabVerificationResultProps {
  readonly snapshot: LabRunSnapshot;
  readonly verification: VerificationReport;
  readonly committedCount: number;
  readonly recoveryNarrative: RecoveryNarrativeSummary | null;
}

export default function LabVerificationResult({
  snapshot,
  verification,
  committedCount,
  recoveryNarrative,
}: LabVerificationResultProps) {
  const isOk = verification.status === "verified";
  const isPartial = verification.status === "partial";

  const recordsMatch =
    Boolean(verification.computedRecordsHash) &&
    verification.computedRecordsHash === verification.expectedRecordsHash;
  const aggregatesMatch =
    Boolean(verification.computedAggregatesHash) &&
    verification.computedAggregatesHash === verification.expectedAggregatesHash;

  const badge = isOk ? (
    <span className="verify-badge ok">VERIFICADO · 100 % COINCIDENTE</span>
  ) : isPartial ? (
    <span className="verify-badge warn">VERIFICACIÓN PARCIAL</span>
  ) : (
    <span className="verify-badge fail">NO VERIFICADO · DISCREPANCIA DETECTADA</span>
  );

  const humanConclusion = isOk
    ? recoveryNarrative
      ? "El cálculo produjo exactamente el mismo resultado que nuestra referencia independiente, incluso después de perder un Worker."
      : "El cálculo distribuido en dos Web Workers produjo exactamente el mismo resultado que nuestra referencia independiente."
    : "Se detectó una diferencia o corrida incompleta frente a la referencia esperada; revisa los detalles técnicos más abajo.";

  return (
    <section
      className={`panel result-hero-card ${isOk ? "is-verified" : isPartial ? "is-partial" : "is-failed"}`}
      aria-labelledby="result-hero-heading"
      data-testid="lab-verification-result"
    >
      <div className="panel-header">
        <div>
          <span className="result-eyebrow mono">NIVEL 3 · RESULTADO VERIFICABLE</span>
          <h3 id="result-hero-heading" className="panel-title">
            {isOk ? "Integridad científica comprobada sin pérdida de datos" : "Resultado con discrepancia o error"}
          </h3>
          <p className="result-human-conclusion">{humanConclusion}</p>
        </div>
        {badge}
      </div>

      <div className="result-summary-grid mono">
        <div className="result-summary-tile">
          <span className="wm-label">Eventos procesados</span>
          <strong>
            {verification.returnedTotal} / {verification.expectedTotal} eventos
          </strong>
        </div>
        <div className="result-summary-tile">
          <span className="wm-label">Lotes confirmados</span>
          <strong>
            {committedCount} / {snapshot.chunks.length} lotes
          </strong>
        </div>
        <div className="result-summary-tile">
          <span className="wm-label">Estado de recuperación</span>
          <strong>
            {recoveryNarrative
              ? `${snapshot.reassignedChunksCount} lote(s) recuperado(s) · ${snapshot.discardedAttemptsCount} obsoleto(s)`
              : "Corrida limpia sin fallos"}
          </strong>
        </div>
        <div className={`result-summary-tile ${recordsMatch && aggregatesMatch ? "is-match" : "is-mismatch"}`}>
          <span className="wm-label">Hashes SHA-256 vs. Referencia</span>
          <strong>
            {recordsMatch ? "✓ recordsHash" : "✕ recordsHash"} ·{" "}
            {aggregatesMatch ? "✓ aggregatesHash" : "✕ aggregatesHash"}
          </strong>
        </div>
      </div>

      <p className="result-sha-caveat">
        <strong>Referencia utilizada:</strong>{" "}
        {verification.referenceSource === "python-snapshot"
          ? "archivo independiente reference.json generado en Python (build_reference.py)."
          : "cálculo secuencial independiente sobre el subconjunto filtrado."}{" "}
        La igualdad de <span className="mono">SHA-256</span> comprueba coincidencia exacta e integridad interna de los
        datos frente al snapshot, pero no constituye por sí sola una firma criptográfica externa de autenticidad del USGS.
      </p>
    </section>
  );
}
