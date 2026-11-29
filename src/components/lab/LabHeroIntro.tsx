import type { LabDatasetSelection, LabRunSnapshot, WorkerId } from "../../types/app";
import type { LabVisualStage } from "../../domain/labVisualModel";

const SPEED_OPTIONS = [
  { label: "Máxima (0 ms)", value: 0 },
  { label: "Ágil (160 ms/lote)", value: 160 },
  { label: "Demostración (360 ms/lote)", value: 360 },
  { label: "Paso lento (650 ms/lote)", value: 650 },
] as const;

const CHUNK_SIZE_OPTIONS = [80, 120, 160, 240] as const;

interface LabHeroIntroProps {
  readonly selection: LabDatasetSelection;
  readonly snapshot: LabRunSnapshot;
  readonly visualStage: LabVisualStage;
  readonly demoDelayMs: number;
  readonly chunkSize: number;
  readonly pauseWorkerBFirstChunk: boolean;
  readonly isRunning: boolean;
  readonly isFinished: boolean;
  readonly workerBPaused: boolean;
  readonly canKillA: boolean;
  readonly canKillB: boolean;
  readonly onChangeSpeed: (ms: number) => void;
  readonly onChangeChunkSize: (size: number) => void;
  readonly onTogglePauseB: (checked: boolean) => void;
  readonly onStart: () => void;
  readonly onResumeB: (button: HTMLButtonElement) => void;
  readonly onTerminate: (workerId: WorkerId) => void;
  readonly onReset: () => void;
  readonly onResetToFullCatalog: () => void;
}

const STEPS = [
  { step: 1, label: "1 · Distribuir trabajo" },
  { step: 2, label: "2 · Pausa / Provocar falla" },
  { step: 3, label: "3 · Reasignar y recuperar" },
  { step: 4, label: "4 · Verificar vs. Python" },
] as const;

export default function LabHeroIntro({
  selection,
  snapshot,
  visualStage,
  demoDelayMs,
  chunkSize,
  pauseWorkerBFirstChunk,
  isRunning,
  isFinished,
  workerBPaused,
  canKillA,
  canKillB,
  onChangeSpeed,
  onChangeChunkSize,
  onTogglePauseB,
  onStart,
  onResumeB,
  onTerminate,
  onReset,
  onResetToFullCatalog,
}: LabHeroIntroProps) {
  return (
    <section className="lab-command-header" aria-labelledby="lab-hero-heading">
      <div className="lab-command-top">
        <div className="lab-hero-copy">
          <span className="lab-eyebrow">04 · CIENCIA VERIFICABLE · EXPERIMENTO DE RESILIENCIA</span>
          <h2 id="lab-hero-heading" className="lab-title">
            ¿Puede sobrevivir un cálculo a una falla?
          </h2>
          <p className="lab-hero-lead">
            Distribuye el trabajo, desconecta un Worker y descubre cómo recuperamos el resultado.
          </p>
          <p className="lab-subtitle">
            Los datos científicos deben conservar su integridad incluso cuando falla un componente de procesamiento.{" "}
            <span className="lab-dataset-tag">
              Conjunto activo: <strong>{selection.label}</strong> (
              {selection.events.length.toLocaleString("es-ES")} eventos)
            </span>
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

      {/* Línea de 4 momentos del experimento guiado */}
      <ol className="lab-stepper" aria-label="Etapas del experimento">
        {STEPS.map((item) => {
          const isCurrent = visualStage.activeStep === item.step;
          const isDone =
            snapshot.status === "verified" ||
            visualStage.activeStep > item.step;
          return (
            <li
              key={item.step}
              className={`lab-step-item ${isCurrent ? "is-current" : ""} ${isDone ? "is-done" : ""}`}
            >
              <span className="mono">{item.label}</span>
            </li>
          );
        })}
      </ol>

      {/* Controles reales conectados al coordinador de Web Workers */}
      <div className="lab-controls-bar">
        <div className="lab-config-group">
          <label className="lab-field">
            <span>Ritmo demostrativo</span>
            <select
              value={demoDelayMs}
              disabled={isRunning}
              onChange={(e) => onChangeSpeed(Number(e.target.value))}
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
              onChange={(e) => onChangeChunkSize(Number(e.target.value))}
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
              onChange={(e) => onTogglePauseB(e.target.checked)}
            />
            <span>Pausar Worker B en 1er lote (checkpoint)</span>
          </label>
        </div>

        <div className="lab-action-buttons">
          <button
            type="button"
            className="btn btn-primary lab-start-btn"
            disabled={isRunning || selection.events.length === 0}
            onClick={onStart}
          >
            {isRunning ? "Ejecutando…" : isFinished ? "Ejecutar nueva corrida" : "Iniciar 2 Workers"}
          </button>

          {workerBPaused && (
            <button
              type="button"
              className="btn lab-resume-btn"
              onClick={(event) => onResumeB(event.currentTarget)}
            >
              Reanudar Worker B
            </button>
          )}

          <button
            type="button"
            className="btn btn-danger btn-kill"
            disabled={!canKillB}
            onClick={() => onTerminate("B")}
          >
            DESCONECTAR WORKER B (terminate)
          </button>

          <button
            type="button"
            className="btn lab-ghost-btn"
            disabled={!canKillA}
            onClick={() => onTerminate("A")}
            title="Prueba avanzada: desconectar también al trabajador A"
          >
            Desconectar A
          </button>

          <button
            type="button"
            className="btn lab-ghost-btn"
            disabled={snapshot.status === "idle"}
            onClick={onReset}
          >
            Reiniciar
          </button>
        </div>
      </div>

      <p className="lab-disclaimer-line">
        Alcance del experimento: utiliza dos <strong>Web Workers reales</strong> dentro de tu navegador y terminación
        manual controlada (<code className="mono">worker.terminate()</code>). No simula detección automática por
        heartbeat/timeout ni representa un clúster físico multinodo.
      </p>
    </section>
  );
}
