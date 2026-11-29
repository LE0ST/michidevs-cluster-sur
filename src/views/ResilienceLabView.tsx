import { useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type {
  CoordinatorAdapter,
  LabDatasetSelection,
  LoadedCatalogBundle,
  WorkerId,
} from "../types/app";
import { computeAggregates } from "../domain/canonical";
import {
  buildAuditExportPayload,
  deriveWorkerDisplayStatus,
  extractCommittedOutputs,
  resolveExpectedReference,
  runTamperVerificationDemo,
  type TamperTestOutcome,
} from "../domain/labAudit";
import { deriveLabVisualStage, deriveRecoveryNarrative } from "../domain/labVisualModel";
import LabHeroIntro from "../components/lab/LabHeroIntro";
import LabVisualStage from "../components/lab/LabVisualStage";
import LabVerificationResult from "../components/lab/LabVerificationResult";
import LabEducationAccordion from "../components/lab/LabEducationAccordion";
import LabTechnicalDetails from "../components/lab/LabTechnicalDetails";

interface ResilienceLabViewProps {
  readonly bundle: LoadedCatalogBundle;
  readonly selection: LabDatasetSelection;
  readonly coordinator: CoordinatorAdapter;
  readonly onResetToFullCatalog: () => void;
}

export default function ResilienceLabView({
  bundle,
  selection,
  coordinator,
  onResetToFullCatalog,
}: ResilienceLabViewProps) {
  const snapshot = useSyncExternalStore(coordinator.subscribe, coordinator.getSnapshot);
  const progressRef = useRef<HTMLDivElement>(null);
  const progressLabel = useId();

  function preserveFocus(control: HTMLButtonElement): void {
    if (document.activeElement === control) progressRef.current?.focus();
  }

  const [demoDelayMs, setDemoDelayMs] = useState<number>(360);
  const [chunkSize, setChunkSize] = useState<number>(120);
  const [pauseWorkerBFirstChunk, setPauseWorkerBFirstChunk] = useState<boolean>(true);
  const [tamperOutcome, setTamperOutcome] = useState<TamperTestOutcome | null>(null);
  const [tamperRunning, setTamperRunning] = useState<boolean>(false);
  const [techDetailsOpen, setTechDetailsOpen] = useState<boolean>(false);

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
  const workerBPaused = workerBStatus === "PAUSADO (CHECKPOINT)";
  const canKillB = snapshot.status === "running" && snapshot.workers.B.state !== "terminated";
  const canKillA = snapshot.status === "running" && snapshot.workers.A.state !== "terminated";

  const progressPct =
    snapshot.chunks.length > 0 ? Math.round((committedCount / snapshot.chunks.length) * 100) : 0;

  const visualStage = useMemo(() => deriveLabVisualStage(snapshot), [snapshot]);
  const recoveryNarrative = useMemo(() => deriveRecoveryNarrative(snapshot), [snapshot]);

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

  return (
    <div className="lab-layout">
      {/* Nivel 1: Pregunta guía, etapas del experimento y controles reales */}
      <LabHeroIntro
        selection={selection}
        snapshot={snapshot}
        visualStage={visualStage}
        demoDelayMs={demoDelayMs}
        chunkSize={chunkSize}
        pauseWorkerBFirstChunk={pauseWorkerBFirstChunk}
        isRunning={isRunning}
        isFinished={isFinished}
        workerBPaused={workerBPaused}
        canKillA={canKillA}
        canKillB={canKillB}
        onChangeSpeed={setDemoDelayMs}
        onChangeChunkSize={setChunkSize}
        onTogglePauseB={setPauseWorkerBFirstChunk}
        onStart={handleStart}
        onResumeB={(btn) => {
          preserveFocus(btn);
          coordinator.resumePausedWorker("B");
        }}
        onTerminate={handleTerminate}
        onReset={handleReset}
        onResetToFullCatalog={onResetToFullCatalog}
      />

      {/* Aviso explícito de fallo cuando ambos trabajadores se pierden */}
      {snapshot.status === "failed" && snapshot.failureReason && (
        <section className="lab-callout danger" role="alert">
          <strong>Corrida detenida con fallo explícito:</strong> {snapshot.failureReason}
        </section>
      )}

      {/* Nivel 2: Topología viva Coordinador <-> Workers, narrativa de recuperación y lotes reales */}
      <LabVisualStage
        snapshot={snapshot}
        visualStage={visualStage}
        recoveryNarrative={recoveryNarrative}
        committedCount={committedCount}
        committedRecordsCount={committedRecords.length}
        totalEvents={snapshot.totalEvents || selection.events.length}
        previewChunkSize={chunkSize}
        progressPct={progressPct}
        progressRef={progressRef}
        progressLabelId={progressLabel}
        workerBPaused={workerBPaused}
        onRequestProbe={(workerId) => coordinator.requestWorkerProbe(workerId)}
      />

      {/* Nivel 3: Resultado verificable solo cuando termina la verificación real */}
      {snapshot.verification && (
        <LabVerificationResult
          snapshot={snapshot}
          verification={snapshot.verification}
          committedCount={committedCount}
          recoveryNarrative={recoveryNarrative}
        />
      )}

      {/* Preguntas educativas contextuales (aula y divulgación) */}
      <LabEducationAccordion />

      {/* Nivel 4: Detalles científicos colapsables bajo demanda */}
      <LabTechnicalDetails
        snapshot={snapshot}
        selection={selection}
        mergedAggregates={mergedAggregates}
        expectedAggregates={expectedAggregates}
        tamperOutcome={tamperOutcome}
        tamperRunning={tamperRunning}
        isOpen={techDetailsOpen}
        onToggleOpen={setTechDetailsOpen}
        onRunTamperTest={() => void handleRunTamperTest()}
        onClearTamperTest={(btn) => {
          preserveFocus(btn);
          setTamperOutcome(null);
        }}
        onDownloadLog={handleDownloadLog}
      />
    </div>
  );
}
