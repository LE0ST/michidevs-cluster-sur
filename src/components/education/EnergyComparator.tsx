import { useEffect, useId, useMemo, useState } from "react";
import type { SeismicEvent } from "../../types/app";
import { classifyDepth, compareAsciiOrdinal } from "../../domain/canonical";
import {
  computeMagnitudeComparison,
  formatEnergyRatio,
  type MagnitudeComparisonResult,
} from "../../domain/education";

interface EnergyComparatorProps {
  readonly events: readonly SeismicEvent[];
  readonly focusEventId?: string | null;
}

function formatRatio(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value < 10) return `${value.toFixed(2)}×`;
  if (value < 100) return `${value.toFixed(1)}×`;
  return `${Math.round(value).toLocaleString("es-ES")}×`;
}

function findMatchingEvent(events: readonly SeismicEvent[], targetMag: number, excludeId?: string): SeismicEvent | null {
  if (events.length === 0) return null;
  let best: SeismicEvent | null = null;
  let bestDist = Infinity;
  for (const ev of events) {
    if (excludeId && ev.id === excludeId) continue;
    const d = Math.abs(ev.mag - targetMag);
    if (d < bestDist || (d === bestDist && best && compareAsciiOrdinal(ev.timeUtc, best.timeUtc) > 0)) {
      bestDist = d;
      best = ev;
    }
  }
  return best;
}

function SpaghettiSideSvg({
  countLabel,
  mode,
  strandsCount,
  isHigher,
  sideLabel,
  mag,
  color,
}: {
  readonly countLabel: string;
  readonly mode: "unit" | "single" | "strands" | "bundles" | "packs";
  readonly strandsCount: number;
  readonly isHigher: boolean;
  readonly sideLabel: string;
  readonly mag: number;
  readonly color: string;
}) {
  // Representación agrupada acotada: nunca renderiza miles de nodos DOM individuales.
  const visibleItems =
    mode === "unit" || mode === "single"
      ? 1
      : mode === "strands"
        ? Math.min(31, Math.max(2, Math.round(strandsCount)))
        : mode === "bundles"
          ? Math.min(12, Math.max(1, Math.round(strandsCount / 32)))
          : Math.min(12, Math.max(1, Math.round(strandsCount / 400)));

  const subtext =
    mode === "unit" || mode === "single"
      ? "1 espagueti seco"
      : mode === "strands"
        ? `${visibleItems} espaguetis quebrados`
        : mode === "bundles"
          ? `${(strandsCount / 32).toFixed(1)} manojos (32 c/u)`
          : `${(strandsCount / 400).toFixed(1)} paquetes (400 c/u)`;

  return (
    <div className={`spaghetti-side ${isHigher ? "is-higher" : ""}`}>
      <div className="spaghetti-side-head">
        <span className="mono">{sideLabel}</span>
        <strong className="mono" style={{ color }}>
          M {mag.toFixed(1)}
        </strong>
      </div>
      <svg
        viewBox="0 0 180 86"
        className="spaghetti-svg"
        role="img"
        aria-label={`${sideLabel}, magnitud ${mag.toFixed(1)}: ${countLabel} (${subtext})`}
      >
        <rect x="6" y="8" width="168" height="70" rx="10" fill="#fffaf7" stroke="#f0d9cf" />
        {(mode === "unit" || mode === "single") && (
          <g>
            <line x1="28" y1="43" x2="86" y2="39" stroke="#d97706" strokeWidth="3.2" strokeLinecap="round" />
            <line x1="94" y1="47" x2="152" y2="43" stroke="#d97706" strokeWidth="3.2" strokeLinecap="round" />
            <path d="M88 33 L92 43 L87 53" stroke="#b9114a" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          </g>
        )}

        {mode === "strands" && (
          <g>
            {Array.from({ length: visibleItems }, (_, idx) => {
              const offset = ((idx - (visibleItems - 1) / 2) / Math.max(1, visibleItems)) * 42;
              const y = 43 + offset;
              return (
                <line
                  key={idx}
                  x1="24"
                  y1={y}
                  x2="156"
                  y2={y + (idx % 2 === 0 ? -1.5 : 1.5)}
                  stroke={idx % 3 === 0 ? "#b45309" : "#d97706"}
                  strokeWidth="1.9"
                  strokeLinecap="round"
                />
              );
            })}
          </g>
        )}

        {mode === "bundles" && (
          <g>
            {Array.from({ length: visibleItems }, (_, idx) => {
              const cols = Math.min(4, visibleItems);
              const col = idx % cols;
              const row = Math.floor(idx / cols);
              const bx = 22 + col * 36;
              const by = 22 + row * 22;
              return (
                <g key={idx} transform={`translate(${bx}, ${by})`}>
                  <rect x="0" y="2" width="28" height="12" rx="4" fill="#f59e0b" stroke="#92400e" strokeWidth="1.1" />
                  <line x1="2" y1="6" x2="26" y2="6" stroke="#fef3c7" strokeWidth="1" />
                  <line x1="2" y1="10" x2="26" y2="10" stroke="#fef3c7" strokeWidth="1" />
                  <rect x="11" y="0" width="5" height="16" rx="1.5" fill="#b9114a" />
                </g>
              );
            })}
          </g>
        )}

        {mode === "packs" && (
          <g>
            {Array.from({ length: visibleItems }, (_, idx) => {
              const cols = 6;
              const col = idx % cols;
              const row = Math.floor(idx / cols);
              const px = 16 + col * 25;
              const py = 16 + row * 30;
              return (
                <g key={idx} transform={`translate(${px}, ${py})`}>
                  <rect x="0" y="0" width="20" height="24" rx="3" fill="#ffe4d6" stroke="#b9114a" strokeWidth="1.3" />
                  <rect x="3" y="4" width="14" height="14" rx="2" fill="#f59e0b" />
                  <rect x="4" y="10" width="12" height="5" rx="1" fill="#101b2d" />
                </g>
              );
            })}
          </g>
        )}
      </svg>
      <div className="spaghetti-meta">
        <strong className="mono">{countLabel}</strong>
        <span>{subtext}</span>
      </div>
    </div>
  );
}

export default function EnergyComparator({ events, focusEventId = null }: EnergyComparatorProps) {
  const headingId = useId();
  const focusedEvent = useMemo(
    () => (focusEventId ? events.find((e) => e.id === focusEventId) ?? null : null),
    [events, focusEventId],
  );

  const [magA, setMagA] = useState<number>(() => (focusedEvent ? Number(focusedEvent.mag.toFixed(1)) : 6.7));
  const [magB, setMagB] = useState<number>(() =>
    focusedEvent ? Number(Math.max(4.5, focusedEvent.mag - 1.5).toFixed(1)) : 4.7,
  );
  const [selectedEventAId, setSelectedEventAId] = useState<string>(() => focusedEvent?.id ?? "");
  const [selectedEventBId, setSelectedEventBId] = useState<string>("");

  useEffect(() => {
    if (!focusedEvent) return;
    setMagA(Number(focusedEvent.mag.toFixed(1)));
    setMagB(Number(Math.max(4.5, focusedEvent.mag - 1.5).toFixed(1)));
    setSelectedEventAId(focusedEvent.id);
    const companion = findMatchingEvent(events, Math.max(4.5, focusedEvent.mag - 1.5), focusedEvent.id);
    setSelectedEventBId(companion?.id ?? "");
  }, [focusedEvent, events]);

  const sortedEvents = useMemo(
    () => [...events].sort((a, b) => b.mag - a.mag || compareAsciiOrdinal(b.timeUtc, a.timeUtc)),
    [events],
  );

  const eventA = useMemo(
    () => (selectedEventAId ? events.find((e) => e.id === selectedEventAId) ?? null : null),
    [events, selectedEventAId],
  );
  const eventB = useMemo(
    () => (selectedEventBId ? events.find((e) => e.id === selectedEventBId) ?? null : null),
    [events, selectedEventBId],
  );

  const result: MagnitudeComparisonResult = useMemo(
    () => computeMagnitudeComparison(magA, magB),
    [magA, magB],
  );

  const applyPreset = (a: number, b: number) => {
    setMagA(Number(a.toFixed(1)));
    setMagB(Number(b.toFixed(1)));
    setSelectedEventAId("");
    setSelectedEventBId("");
  };

  const handleSwap = () => {
    setMagA(magB);
    setMagB(magA);
    setSelectedEventAId(selectedEventBId);
    setSelectedEventBId(selectedEventAId);
  };

  const higherSideText =
    result.higher === "equal"
      ? "Ambos sismos tienen la misma magnitud y energía teórica equivalente (1×)."
      : result.higher === "A"
        ? `Sismo A (M ${result.magA.toFixed(1)}) libera ~${formatEnergyRatio(result.energyRatio)} la energía de Sismo B (M ${result.magB.toFixed(1)}).`
        : `Sismo B (M ${result.magB.toFixed(1)}) libera ~${formatEnergyRatio(result.energyRatio)} la energía de Sismo A (M ${result.magA.toFixed(1)}).`;

  const modeHigher: "unit" | "single" | "strands" | "bundles" | "packs" =
    result.higher === "equal" ? "unit" : result.spaghetti.mode;
  const higherLabelCount =
    result.higher === "equal"
      ? "1 espagueti"
      : `${result.spaghetti.equivalentStrands.toLocaleString("es-ES")} espaguetis`;

  return (
    <section id="exp-comparador" className="panel edu-story-card" aria-labelledby={headingId}>
      <div className="edu-card-header">
        <div>
          <span className="edu-question-tag">Descubrimiento 1 · Energía sísmica</span>
          <h3 id={headingId} className="edu-card-title">
            Si un sismo sube 1 o 2 puntos de magnitud, ¿cuánta más energía libera?
          </h3>
          <p className="edu-card-lead">
            Mueve las magnitudes con el teclado o el ratón para ver por qué la escala sísmica crece de forma exponencial y
            no lineal.
          </p>
        </div>
        <button type="button" className="chip-btn" onClick={handleSwap}>
          Invertir A ↔ B
        </button>
      </div>

      {focusedEvent && (
        <div className="focus-event-banner" role="status">
          <div>
            <span className="focus-tag mono">DESDE ACTIVIDAD SÍSMICA</span>
            <strong>
              M {focusedEvent.mag.toFixed(1)} · {focusedEvent.place ?? focusedEvent.id}
            </strong>{" "}
            <span className="mono">
              ({classifyDepth(focusedEvent.depthKm)} · {focusedEvent.depthKm.toFixed(1)} km · {focusedEvent.timeUtc.slice(0, 10)})
            </span>
          </div>
        </div>
      )}

      {/* Atajos de prueba rápida */}
      <div className="edu-preset-strip" role="group" aria-label="Ejemplos rápidos de comparación">
        <button type="button" className="chip-btn" onClick={() => applyPreset(6.0, 6.0)}>
          Iguales (6.0 vs 6.0)
        </button>
        <button type="button" className="chip-btn" onClick={() => applyPreset(6.1, 6.0)}>
          +0.1 (6.1 vs 6.0)
        </button>
        <button type="button" className="chip-btn" onClick={() => applyPreset(7.0, 6.0)}>
          +1.0 (~32× energía)
        </button>
        <button type="button" className="chip-btn" onClick={() => applyPreset(7.5, 5.5)}>
          +2.0 (~1,000× energía)
        </button>
        <button type="button" className="chip-btn" onClick={() => applyPreset(4.5, 8.5)}>
          Extremos (4.5 vs 8.5)
        </button>
      </div>

      {/* Dos controles sincronizados */}
      <div className="comparator-dual-controls">
        <div className="edu-control-box is-side-a">
          <div className="edu-control-top">
            <label htmlFor="mag-slider-a" className="edu-slider-label">
              Sismo A
            </label>
            <strong className="mono edu-mag-readout" style={{ color: "#b9114a" }}>
              M {magA.toFixed(1)}
            </strong>
          </div>
          <input
            id="mag-slider-a"
            type="range"
            min={4.5}
            max={8.5}
            step={0.1}
            value={magA}
            aria-label="Magnitud del Sismo A"
            onChange={(e) => {
              setMagA(Number(e.target.value));
              setSelectedEventAId("");
            }}
          />
          <label className="edu-real-picker">
            <span>O cargar evento real del catálogo:</span>
            <select
              aria-label="Cargar evento real para Sismo A"
              value={selectedEventAId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedEventAId(id);
                const found = events.find((ev) => ev.id === id);
                if (found) setMagA(Number(found.mag.toFixed(1)));
              }}
            >
              <option value="">Magnitud libre (M {magA.toFixed(1)})</option>
              {sortedEvents.slice(0, 60).map((ev) => (
                <option key={ev.id} value={ev.id}>
                  M {ev.mag.toFixed(1)} ({ev.magType}) · {ev.place ?? ev.id}
                </option>
              ))}
            </select>
          </label>
          {eventA && (
            <p className="edu-picked-meta mono">
              {eventA.magType} · {eventA.depthKm.toFixed(1)} km · {eventA.timeUtc.slice(0, 10)}
            </p>
          )}
        </div>

        <div className="edu-control-box is-side-b">
          <div className="edu-control-top">
            <label htmlFor="mag-slider-b" className="edu-slider-label">
              Sismo B
            </label>
            <strong className="mono edu-mag-readout" style={{ color: "#2563eb" }}>
              M {magB.toFixed(1)}
            </strong>
          </div>
          <input
            id="mag-slider-b"
            type="range"
            min={4.5}
            max={8.5}
            step={0.1}
            value={magB}
            aria-label="Magnitud del Sismo B"
            onChange={(e) => {
              setMagB(Number(e.target.value));
              setSelectedEventBId("");
            }}
          />
          <label className="edu-real-picker">
            <span>O cargar evento real del catálogo:</span>
            <select
              aria-label="Cargar evento real para Sismo B"
              value={selectedEventBId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedEventBId(id);
                const found = events.find((ev) => ev.id === id);
                if (found) setMagB(Number(found.mag.toFixed(1)));
              }}
            >
              <option value="">Magnitud libre (M {magB.toFixed(1)})</option>
              {sortedEvents.slice(0, 60).map((ev) => (
                <option key={ev.id} value={ev.id}>
                  M {ev.mag.toFixed(1)} ({ev.magType}) · {ev.place ?? ev.id}
                </option>
              ))}
            </select>
          </label>
          {eventB && (
            <p className="edu-picked-meta mono">
              {eventB.magType} · {eventB.depthKm.toFixed(1)} km · {eventB.timeUtc.slice(0, 10)}
            </p>
          )}
        </div>
      </div>

      {/* Resultado visual dual: círculos por área + física separada + espaguetis IRIS/USGS */}
      <div className="comparator-visual-stage">
        <div className="area-circles-panel">
          <div className="edu-subpanel-title">Comparación por área (proporcional a la energía)</div>
          <svg
            viewBox="0 0 360 172"
            className="energy-area-svg"
            role="img"
            aria-label={`Círculos proporcionales por área: Sismo A magnitud ${result.magA.toFixed(1)} con radio ${result.circleRadii.rA} px, Sismo B magnitud ${result.magB.toFixed(1)} con radio ${result.circleRadii.rB} px`}
          >
            <g transform="translate(98, 66)">
              <circle
                r={result.circleRadii.rA}
                fill="#ff706f"
                fillOpacity={0.28}
                stroke="#b9114a"
                strokeWidth="2.4"
              />
              <text y="72" textAnchor="middle" fill="#b9114a" fontSize="13" fontWeight="800">
                A · M {result.magA.toFixed(1)}
              </text>
            </g>
            <text x="180" y="70" textAnchor="middle" fill="#475569" fontSize="12" fontWeight="700">
              vs
            </text>
            <g transform="translate(262, 66)">
              <circle
                r={result.circleRadii.rB}
                fill="#2563eb"
                fillOpacity={0.22}
                stroke="#2563eb"
                strokeWidth="2.4"
              />
              <text y="72" textAnchor="middle" fill="#2563eb" fontSize="13" fontWeight="800">
                B · M {result.magB.toFixed(1)}
              </text>
            </g>
            <text x="180" y="160" textAnchor="middle" fill="#475569" fontSize="11">
              El área (πr²), no el diámetro, representa la relación de energía radiada
            </text>
          </svg>
          {result.circleRadii.clamped && (
            <p className="clamp-disclosure" role="note">
              Aviso visual: por debajo de 4 px el círculo menor sería invisible, así que fijamos un mínimo de{" "}
              <span className="mono">{result.circleRadii.minVisibleRadiusPx} px</span> para no perderlo de vista; guíate
              por la cifra exacta de energía.
            </p>
          )}
        </div>

        <div className="physics-readout-panel">
          <p className="energy-headline-plain" data-testid="comparator-energy-headline">
            {higherSideText}
          </p>

          <div className="physics-separation-grid">
            <div className="physics-stat energy-stat">
              <span className="kpi-label">Energía liberada (espaguetis)</span>
              <strong className="mono physics-big" data-testid="comparator-energy-ratio">
                {formatEnergyRatio(result.energyRatio)}
              </strong>
              <span className="physics-sub">Diferencia ΔM = {result.deltaM.toFixed(1)}</span>
            </div>
            <div className="physics-stat amplitude-stat">
              <span className="kpi-label">Amplitud de onda (sismograma)</span>
              <strong className="mono physics-big" data-testid="comparator-amplitude-ratio">
                {formatRatio(result.amplitudeRatio)}
              </strong>
              <span className="physics-sub">Desplazamiento en registro (base 10)</span>
            </div>
          </div>

          <p className="edu-caveat-inline">
            <strong>Magnitud ≠ Intensidad ≠ Daños:</strong> la magnitud estima la energía en la falla; la sacudida o el
            daño en superficie dependen además de la profundidad, el tipo de suelo y las edificaciones.
          </p>
        </div>
      </div>

      {/* Analogía ilustrada Pasta Quake (IRIS / USGS) */}
      <div className="spaghetti-analogy-panel" aria-label="Analogía visual Pasta Quake de IRIS y USGS">
        <div className="edu-subpanel-head">
          <h4>Analogía de los espaguetis (Pasta Quake · IRIS / USGS)</h4>
          <span className="method-badge">Representa energía focal, no amplitud</span>
        </div>
        <div className="spaghetti-pair">
          <SpaghettiSideSvg
            sideLabel="Sismo A"
            mag={result.magA}
            color="#b9114a"
            isHigher={result.higher === "A"}
            mode={result.higher === "B" ? "unit" : modeHigher}
            strandsCount={result.higher === "B" ? 1 : result.spaghetti.equivalentStrands}
            countLabel={result.higher === "B" ? "1 espagueti" : higherLabelCount}
          />
          <SpaghettiSideSvg
            sideLabel="Sismo B"
            mag={result.magB}
            color="#2563eb"
            isHigher={result.higher === "B"}
            mode={result.higher === "A" ? "unit" : modeHigher}
            strandsCount={result.higher === "A" ? 1 : result.spaghetti.equivalentStrands}
            countLabel={result.higher === "A" ? "1 espagueti" : higherLabelCount}
          />
        </div>
      </div>

      {/* Metodología colapsada bajo demanda */}
      <details className="edu-methodology-details">
        <summary>¿Cómo calculamos esto?</summary>
        <div className="edu-methodology-body">
          <p>
            Cada salto de <span className="mono">+1.0</span> en magnitud multiplica la{" "}
            <strong>amplitud</strong> máxima de las ondas registradas por{" "}
            <span className="mono">10^ΔM = 10×</span>, y multiplica la{" "}
            <strong>energía sísmica radiada</strong> estimada según la relación empírica clásica de Gutenberg–Richter
            por aproximadamente <span className="mono">10^(1.5 × ΔM) ≈ 31.6×</span> (un salto de{" "}
            <span className="mono">+2.0</span> equivale a <span className="mono">1,000×</span> energía y{" "}
            <span className="mono">100×</span> amplitud).
          </p>
          {eventA && eventB && eventA.magType.toLowerCase() !== eventB.magType.toLowerCase() && (
            <p className="edu-warning-note">
              Nota instrumental: el Sismo A usa escala <span className="mono">{eventA.magType}</span> y el Sismo B usa{" "}
              <span className="mono">{eventB.magType}</span>; la relación energética es una aproximación educativa entre
              escalas instrumentales.
            </p>
          )}
          <p className="edu-sources-line">
            Fuentes educativas:{" "}
            <a
              href="https://www.iris.edu/hq/inclass/fact-sheet/how_often_do_earthquakes_occur"
              target="_blank"
              rel="noreferrer noopener"
            >
              IRIS / EarthScope (Pasta Quake) ↗
            </a>{" "}
            ·{" "}
            <a
              href="https://www.usgs.gov/programs/earthquake-hazards/earthquake-magnitude-energy-release-and-shaking-intensity"
              target="_blank"
              rel="noreferrer noopener"
            >
              USGS Magnitude, Energy & Shaking Intensity ↗
            </a>
          </p>
        </div>
      </details>
    </section>
  );
}
