import { useEffect, useMemo, useState } from "react";
import type { DepthBin, LoadedCatalogBundle, SeismicEvent } from "../types/app";
import { classifyDepth, compareAsciiOrdinal } from "../domain/canonical";
import {
  buildCatalogCuriosities,
  buildComparisonPresets,
  computeDepthBandBreakdown,
  computeEnergyComparison,
  describeEnergyAnalogy,
  formatEnergyRatio,
  sampleDepthSchematicEvents,
} from "../domain/education";

interface UnderstandViewProps {
  readonly bundle: LoadedCatalogBundle;
  readonly focusEventId?: string | null;
  readonly onGoToLab: () => void;
}

const DEPTH_EXPLANATIONS: Readonly<
  Record<
    DepthBin,
    {
      readonly title: string;
      readonly summary: string;
      readonly context: string;
      readonly color: string;
    }
  >
> = {
  shallow: {
    title: "Sismos superficiales (< 70 km)",
    summary:
      "Ocurren en la corteza terrestre y la parte superior rígida de las placas tectónicas, cerca de la superficie.",
    context:
      "A igual magnitud, suelen percibirse con mayor intensidad en superficie porque las ondas sísmicas recorren menor distancia antes de llegar a zonas habitadas.",
    color: "#c84b31",
  },
  intermediate: {
    title: "Sismos intermedios (70 – 300 km)",
    summary:
      "Se producen dentro de placas oceánicas que se hunden bajo placas continentales (zonas de subducción, como la fosa Perú-Chile o Centroamérica).",
    context:
      "Al generarse a mayor profundidad, la energía se atenúa durante el trayecto hacia la superficie, aunque los eventos fuertes pueden sentirse en áreas geográficas amplias.",
    color: "#d48a1f",
  },
  deep: {
    title: "Sismos profundos (≥ 300 km)",
    summary:
      "Acontecen en el manto superior y la zona de transición (hasta ~650–700 km) dentro de fragmentos fríos de placa subducida bajo altísima presión.",
    context:
      "Son poco frecuentes en comparación con los superficiales y suelen percibirse con menor aceleración local, aunque sus ondas viajan eficientemente a grandes distancias.",
    color: "#1e6091",
  },
};

function formatEventOption(ev: SeismicEvent): string {
  const place = ev.place ?? "Ubicación sin descripción";
  const shortPlace = place.length > 48 ? `${place.slice(0, 45)}…` : place;
  return `M ${ev.mag.toFixed(1)} (${ev.magType}) · ${shortPlace} · ${ev.timeUtc.slice(0, 10)}`;
}

function deterministicX(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) % 1000;
  }
  return hash / 1000;
}

export default function UnderstandView({ bundle, focusEventId, onGoToLab }: UnderstandViewProps) {
  const sortedEvents = useMemo(
    () =>
      [...bundle.events].sort(
        (a, b) => b.mag - a.mag || compareAsciiOrdinal(b.timeUtc, a.timeUtc),
      ),
    [bundle.events],
  );

  const presets = useMemo(() => buildComparisonPresets(sortedEvents), [sortedEvents]);
  const curiosities = useMemo(() => buildCatalogCuriosities(bundle.events), [bundle.events]);

  const [eventAId, setEventAId] = useState<string>(
    () => focusEventId ?? presets[0]?.eventAId ?? sortedEvents[0]?.id ?? "",
  );
  const [eventBId, setEventBId] = useState<string>(() => {
    const initialB = presets[0]?.eventBId ?? sortedEvents[1]?.id ?? "";
    if (focusEventId && initialB === focusEventId) {
      return sortedEvents.find((e) => e.id !== focusEventId)?.id ?? initialB;
    }
    return initialB;
  });
  const [activeDepthBand, setActiveDepthBand] = useState<DepthBin>("shallow");

  const eventById = useMemo(() => {
    const map = new Map<string, SeismicEvent>();
    for (const ev of sortedEvents) map.set(ev.id, ev);
    return map;
  }, [sortedEvents]);

  useEffect(() => {
    if (!focusEventId || !eventById.has(focusEventId)) return;
    setEventAId(focusEventId);
    setEventBId((prevB) =>
      prevB === focusEventId ? (sortedEvents.find((e) => e.id !== focusEventId)?.id ?? prevB) : prevB,
    );
  }, [focusEventId, eventById, sortedEvents]);

  const eventA = eventById.get(eventAId) ?? sortedEvents[0];
  const eventB = eventById.get(eventBId) ?? sortedEvents[1] ?? sortedEvents[0];

  const comparison = useMemo(
    () => computeEnergyComparison(eventA, eventB),
    [eventA, eventB],
  );

  const analogy = useMemo(() => describeEnergyAnalogy(comparison), [comparison]);

  const depthBreakdown = useMemo(
    () => computeDepthBandBreakdown(bundle.events),
    [bundle.events],
  );

  const schematicSample = useMemo(
    () => sampleDepthSchematicEvents(bundle.events, 180),
    [bundle.events],
  );

  const maxCircleR = 68;
  const rawSmallR = maxCircleR / Math.sqrt(Math.max(1, comparison.energyRatio));
  const visualClamped = rawSmallR < 4;
  const smallCircleR = Math.max(4, rawSmallR);
  const radiusA = comparison.higher === "B" ? smallCircleR : maxCircleR;
  const radiusB = comparison.higher === "A" ? smallCircleR : maxCircleR;

  const logRatio = Math.log10(Math.max(1, comparison.energyRatio));
  const logProgressPct = Math.min(100, (logRatio / 6) * 100);

  const activeBandStats = depthBreakdown.find((b) => b.bin === activeDepthBand) ?? depthBreakdown[0];
  const activeBandInfo = DEPTH_EXPLANATIONS[activeDepthBand];

  const maxDepthPlot = 700;
  const depthToY = (depthKm: number) => 24 + (Math.min(maxDepthPlot, Math.max(0, depthKm)) / maxDepthPlot) * 260;

  return (
    <div className="understand-layout">
      {/* Cabecera */}
      <section className="panel">
        <span className="eyebrow">02 · COMPRENDER LOS FENÓMENOS SÍSMICOS</span>
        <h2 className="obs-title">Cómo leer magnitud, energía, profundidad y resiliencia computacional</h2>
        <p className="panel-subtitle">
          Explicaciones visuales y comparaciones cotidianas conectadas directamente con los{" "}
          {bundle.events.length.toLocaleString("es-ES")} registros reales del catálogo auditado USGS ComCat.
        </p>
      </section>

      {/* Datos curiosos reales del catálogo */}
      <section className="panel" aria-labelledby="curiosities-heading">
        <div className="panel-header">
          <div>
            <h3 id="curiosities-heading" className="panel-title">
              El catálogo en perspectiva cotidiana
            </h3>
            <p className="panel-subtitle">
              Tres referencias calculadas directamente a partir de los datos históricos auditados
            </p>
          </div>
          <span className="method-badge">Calculado en vivo · Sin cifras estáticas</span>
        </div>

        <div className="curiosities-grid">
          {curiosities.map((item) => (
            <article key={item.id} className="curiosity-card">
              <span className="finding-tag">{item.tag}</span>
              <h4 className="curiosity-headline">{item.headline}</h4>
              <div className="curiosity-value mono">{item.value}</div>
              <p className="curiosity-detail">{item.detail}</p>
              {item.linkedEventId && (
                <button
                  type="button"
                  className="chip-btn finding-action"
                  onClick={() => {
                    setEventAId(item.linkedEventId!);
                    if (eventBId === item.linkedEventId) {
                      const fallbackB = sortedEvents.find((e) => e.id !== item.linkedEventId)?.id;
                      if (fallbackB) setEventBId(fallbackB);
                    }
                    document.getElementById("mag-comparator-heading")?.scrollIntoView({ behavior: "smooth" });
                  }}
                >
                  Cargar en comparador
                </button>
              )}
            </article>
          ))}
        </div>
      </section>

      {/* Fundamentos breves: Magnitud vs Intensidad */}
      <section className="panel" aria-labelledby="concepts-heading">
        <div className="panel-header">
          <div>
            <h3 id="concepts-heading" className="panel-title">
              ¿Qué miden magnitud, profundidad e intensidad?
            </h3>
            <p className="panel-subtitle">
              Por qué dos sismos de igual magnitud pueden percibirse de manera muy distinta en superficie
            </p>
          </div>
          <span className="method-badge">Guía de lectura científica</span>
        </div>

        <div className="concepts-grid">
          <article className="concept-card">
            <h4>Magnitud (energía en la fuente)</h4>
            <p>
              Número instrumental único por evento (p. ej. <span className="mono">Mw</span> o <span className="mono">mb</span>)
              asociado a la energía liberada en el hipocentro. No cambia según la ciudad donde te encuentres.
            </p>
          </article>
          <article className="concept-card">
            <h4>Intensidad (sacudida percibida)</h4>
            <p>
              Describe cómo se siente el movimiento en un lugar específico. Depende de la distancia al epicentro, la
              profundidad focal, el tipo de suelo (roca vs. sedimento blando) y el tipo de edificación.
            </p>
          </article>
          <article className="concept-card">
            <h4>Profundidad y atenuación</h4>
            <p>
              Un sismo superficial (<span className="mono">&lt; 70 km</span>) llega a la superficie con menor trayecto de
              atenuación que un evento intermedio o profundo (<span className="mono">≥ 300 km</span>) de igual magnitud.
            </p>
          </article>
        </div>
      </section>

      {/* 1. Comparador de magnitudes */}
      <section className="panel" aria-labelledby="mag-comparator-heading">
        <div className="panel-header">
          <div>
            <h3 id="mag-comparator-heading" className="panel-title">
              Comparador de magnitudes y relación energética aproximada
            </h3>
            {focusEventId && eventA.id === focusEventId && (
              <p className="focus-event-banner">
                Evento A cargado desde el Observatorio: <strong>{eventA.place ?? eventA.id}</strong> (
                <span className="mono">{eventA.id}</span>)
              </p>
            )}
            <p className="panel-subtitle">
              La escala de magnitud es logarítmica: cada unidad adicional implica aproximadamente 31.6 veces más energía
              sísmica liberada (<span className="mono">10^(1.5 × ΔM)</span>).
            </p>
          </div>
          <div className="preset-row" role="group" aria-label="Ejemplos rápidos de comparación">
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`chip-btn ${
                  eventA.id === preset.eventAId && eventB.id === preset.eventBId ? "active" : ""
                }`}
                onClick={() => {
                  setEventAId(preset.eventAId);
                  setEventBId(preset.eventBId);
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="comparator-selectors">
          <div className="event-select-card">
            <label htmlFor="select-event-a" className="field-label">
              Evento A
            </label>
            <select
              id="select-event-a"
              value={eventA.id}
              onChange={(e) => setEventAId(e.target.value)}
            >
              {sortedEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {formatEventOption(ev)}
                </option>
              ))}
            </select>
            <div className="event-mini-meta mono">
              <span>M {eventA.mag.toFixed(2)} ({eventA.magType})</span>
              <span>Prof. {eventA.depthKm.toFixed(1)} km</span>
              <span>{eventA.timeUtc.slice(0, 10)}</span>
            </div>
          </div>

          <div className="event-select-card">
            <label htmlFor="select-event-b" className="field-label">
              Evento B
            </label>
            <select
              id="select-event-b"
              value={eventB.id}
              onChange={(e) => setEventBId(e.target.value)}
            >
              {sortedEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {formatEventOption(ev)}
                </option>
              ))}
            </select>
            <div className="event-mini-meta mono">
              <span>M {eventB.mag.toFixed(2)} ({eventB.magType})</span>
              <span>Prof. {eventB.depthKm.toFixed(1)} km</span>
              <span>{eventB.timeUtc.slice(0, 10)}</span>
            </div>
          </div>
        </div>

        <div className="comparator-result-grid">
          <div className="energy-metrics-box">
            <div className="energy-kpi-row">
              <div>
                <div className="kpi-label">Diferencia (ΔM)</div>
                <div className="energy-big mono">{comparison.deltaM.toFixed(2)}</div>
              </div>
              <div>
                <div className="kpi-label">Relación energética aprox.</div>
                <div className="energy-big mono accent">{formatEnergyRatio(comparison.energyRatio)}</div>
              </div>
            </div>

            <div className="formula-strip mono">
              10^(1.5 × {comparison.deltaM.toFixed(2)}) ≈ {formatEnergyRatio(comparison.energyRatio)}
            </div>

            <p className="energy-plain-text">
              {comparison.higher === "equal" ? (
                <>
                  Ambos eventos registran la misma magnitud (<strong>M {eventA.mag.toFixed(2)}</strong>), por lo que la
                  aproximación energética es equivalente (<strong>1.00×</strong>).
                </>
              ) : (
                <>
                  El <strong>Evento {comparison.higher}</strong> (
                  <span className="mono">
                    M {(comparison.higher === "A" ? eventA : eventB).mag.toFixed(2)}
                  </span>
                  ) liberó aproximadamente{" "}
                  <strong>{formatEnergyRatio(comparison.energyRatio)}</strong> la energía sísmica del{" "}
                  <strong>Evento {comparison.higher === "A" ? "B" : "A"}</strong> (
                  <span className="mono">
                    M {(comparison.higher === "A" ? eventB : eventA).mag.toFixed(2)}
                  </span>
                  ).
                </>
              )}
            </p>

            {/* Analogía cotidiana (USGS) */}
            <div className="analogy-callout">
              <div className="analogy-title">{analogy.headline}</div>
              <p className="analogy-text">{analogy.spaghettiText}</p>
            </div>

            <div className="log-ruler-block">
              <div className="log-ruler-title">Posición en escala logarítmica de relación energética</div>
              <div className="log-ruler-track" aria-hidden="true">
                <div className="log-ruler-fill" style={{ width: `${logProgressPct}%` }} />
                <div className="log-ruler-marker" style={{ left: `${logProgressPct}%` }} />
              </div>
              <div className="log-ruler-ticks mono">
                <span>1× (Δ0)</span>
                <span>32× (Δ1)</span>
                <span>1,000× (Δ2)</span>
                <span>31.6k× (Δ3)</span>
                <span>1M× (Δ4)</span>
              </div>
            </div>
          </div>

          <div className="energy-visual-box">
            <div className="kpi-label">Comparación visual proporcional por área</div>
            <svg
              viewBox="0 0 360 190"
              className="energy-svg"
              role="img"
              aria-label={`Comparación proporcional entre Evento A de magnitud ${eventA.mag.toFixed(2)} y Evento B de magnitud ${eventB.mag.toFixed(2)} con relación aproximada ${formatEnergyRatio(comparison.energyRatio)}`}
            >
              <circle
                cx="105"
                cy="92"
                r={radiusA}
                fill="#0b6e79"
                fillOpacity="0.22"
                stroke="#0b6e79"
                strokeWidth="2.5"
              />
              <text x="105" y="176" textAnchor="middle" className="svg-label">
                Evento A · M {eventA.mag.toFixed(2)}
              </text>

              <circle
                cx="255"
                cy="92"
                r={radiusB}
                fill="#c84b31"
                fillOpacity="0.24"
                stroke="#c84b31"
                strokeWidth="2.5"
              />
              <text x="255" y="176" textAnchor="middle" className="svg-label">
                Evento B · M {eventB.mag.toFixed(2)}
              </text>
            </svg>
            <p className="energy-visual-note">
              {visualClamped
                ? `Nota visual: el salto de ${formatEnergyRatio(comparison.energyRatio)} supera la resolución de píxeles; el círculo menor se muestra con un radio mínimo visible para no desaparecer.`
                : "Las áreas de ambos círculos son proporcionales a la relación energética aproximada."}
            </p>
          </div>
        </div>

        <div className="science-caveats" role="note" aria-label="Advertencias científicas sobre magnitud y energía">
          {comparison.differentMagTypes && (
            <div className="magtype-warning">
              <strong>Atención metodológica en esta selección:</strong> el Evento A usa escala{" "}
              <code className="mono">{eventA.magType}</code> y el Evento B usa{" "}
              <code className="mono">{eventB.magType}</code>. Distintos tipos de magnitud no son directamente
              intercambiables sin calibración, por lo que la razón mostrada es estrictamente orientativa.
            </div>
          )}
          <h4 className="caveats-title">Límites científicos de esta aproximación</h4>
          <ul className="caveats-list">
            <li>
              <strong>Aproximación, no medida exacta:</strong> la relación <span className="mono">10^(1.5 × ΔM)</span>{" "}
              proviene de la escala de magnitud de momento (<span className="mono">Mw</span>) y estima energía radiada
              para escalas comparables; no es un cálculo exacto universal para cualquier par de sismos.
            </li>
            <li>
              <strong>Escalas distintas:</strong> el catálogo USGS incluye varios tipos de magnitud (
              <span className="mono">mww</span>, <span className="mono">mb</span>, <span className="mono">mw</span>,{" "}
              <span className="mono">ml</span>), cada uno sensible a distintas frecuencias de onda y límites de
              saturación.
            </li>
            <li>
              <strong>Energía ≠ intensidad percibida ni daños:</strong> el impacto en superficie depende además de la
              profundidad hipocentral, la distancia a zonas pobladas, el tipo de suelo y las condiciones constructivas.
            </li>
          </ul>
        </div>
      </section>

      {/* 2. Profundidad sísmica */}
      <section className="panel" aria-labelledby="depth-heading">
        <div className="panel-header">
          <div>
            <h3 id="depth-heading" className="panel-title">
              ¿Qué significa la profundidad de un sismo?
            </h3>
            <p className="panel-subtitle">
              Cruza los conceptos geofísicos con los conteos reales de los {bundle.events.length.toLocaleString("es-ES")}{" "}
              sismos auditados.
            </p>
          </div>
          <span className="method-badge">Esquema educativo + profundidades reales</span>
        </div>

        <div className="depth-ratio-bar-wrap">
          <div className="depth-ratio-bar" role="img" aria-label="Distribución porcentual real por banda de profundidad">
            {depthBreakdown.map((band) => (
              <div
                key={band.bin}
                className={`depth-ratio-seg seg-${band.bin}`}
                style={{ width: `${Math.max(band.percentage, band.count > 0 ? 1.5 : 0)}%` }}
                title={`${band.label}: ${band.count} eventos (${band.percentage.toFixed(1)}%)`}
              />
            ))}
          </div>
          <div className="depth-tabs" role="tablist" aria-label="Bandas de profundidad">
            {depthBreakdown.map((band) => (
              <button
                key={band.bin}
                type="button"
                role="tab"
                aria-selected={activeDepthBand === band.bin}
                className={`depth-tab-card ${activeDepthBand === band.bin ? "active" : ""}`}
                onClick={() => setActiveDepthBand(band.bin)}
              >
                <div className="depth-tab-head">
                  <span className="legend-swatch" style={{ background: DEPTH_EXPLANATIONS[band.bin].color }} />
                  <strong>{band.label}</strong>
                  <span className="mono depth-range-tag">{band.rangeLabel}</span>
                </div>
                <div className="depth-tab-nums mono">
                  <span>{band.count.toLocaleString("es-ES")} eventos</span>
                  <span>{band.percentage.toFixed(1)}%</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="depth-interactive-grid">
          <div className="depth-svg-card">
            <div className="depth-svg-caption">
              <strong>Esquema educativo ilustrativo</strong> · Profundidad real (0 a 700 km) de{" "}
              {schematicSample.length} eventos representativos del catálogo
            </div>
            <svg
              viewBox="0 0 520 310"
              className="depth-svg"
              role="img"
              aria-label="Diagrama didáctico de bandas de profundidad superficial, intermedia y profunda con puntos del catálogo"
            >
              <rect
                x="62"
                y={depthToY(0)}
                width="440"
                height={depthToY(70) - depthToY(0)}
                fill="#c84b31"
                fillOpacity={activeDepthBand === "shallow" ? 0.22 : 0.08}
                className="depth-band-rect"
                onClick={() => setActiveDepthBand("shallow")}
              />
              <rect
                x="62"
                y={depthToY(70)}
                width="440"
                height={depthToY(300) - depthToY(70)}
                fill="#d48a1f"
                fillOpacity={activeDepthBand === "intermediate" ? 0.22 : 0.08}
                className="depth-band-rect"
                onClick={() => setActiveDepthBand("intermediate")}
              />
              <rect
                x="62"
                y={depthToY(300)}
                width="440"
                height={depthToY(700) - depthToY(300)}
                fill="#1e6091"
                fillOpacity={activeDepthBand === "deep" ? 0.22 : 0.08}
                className="depth-band-rect"
                onClick={() => setActiveDepthBand("deep")}
              />

              {[0, 70, 300, 700].map((km) => (
                <g key={km}>
                  <line
                    x1="62"
                    y1={depthToY(km)}
                    x2="502"
                    y2={depthToY(km)}
                    stroke={km === 70 || km === 300 ? "#435766" : "#9eb3c2"}
                    strokeDasharray={km === 70 || km === 300 ? "4 4" : undefined}
                    strokeWidth={km === 0 ? 2 : 1}
                  />
                  <text x="54" y={depthToY(km) + 4} textAnchor="end" className="svg-axis-label">
                    {km} km
                  </text>
                </g>
              ))}

              <text x="494" y={depthToY(35) + 4} textAnchor="end" className="svg-band-label" fill="#9a3412">
                Superficial (&lt;70 km)
              </text>
              <text x="494" y={depthToY(185)} textAnchor="end" className="svg-band-label" fill="#92400e">
                Intermedia (70–300 km)
              </text>
              <text x="494" y={depthToY(500)} textAnchor="end" className="svg-band-label" fill="#1e40af">
                Profunda (≥300 km)
              </text>

              {schematicSample.map((ev) => {
                const bin = classifyDepth(ev.depthKm);
                const x = 80 + deterministicX(ev.id) * 320;
                const y = depthToY(ev.depthKm);
                const r = Math.max(2.6, Math.min(8, 2 + (ev.mag - 4.4) * 1.8));
                const isActive = bin === activeDepthBand;
                return (
                  <circle
                    key={ev.id}
                    cx={x}
                    cy={y}
                    r={r}
                    fill={DEPTH_EXPLANATIONS[bin].color}
                    fillOpacity={isActive ? 0.85 : 0.28}
                    stroke="#0d1b26"
                    strokeWidth={isActive ? 0.8 : 0.3}
                  >
                    <title>
                      {`M ${ev.mag.toFixed(1)} · ${ev.depthKm.toFixed(1)} km · ${ev.place ?? ev.id}`}
                    </title>
                  </circle>
                );
              })}
            </svg>
            <p className="energy-visual-note">
              El eje vertical representa profundidad real en kilómetros; el eje horizontal solo dispersa los puntos para
              evitar solapamiento visual (no es una sección geográfica real).
            </p>
          </div>

          <div className="depth-detail-card">
            <h4 className="depth-detail-title" style={{ color: activeBandInfo.color }}>
              {activeBandInfo.title}
            </h4>
            <p className="depth-detail-text">{activeBandInfo.summary}</p>
            <p className="depth-detail-text">{activeBandInfo.context}</p>

            <dl className="inspector-dl depth-stats-dl">
              <div>
                <dt>Registros en el catálogo auditado</dt>
                <dd className="mono">
                  {activeBandStats.count.toLocaleString("es-ES")} ({activeBandStats.percentage.toFixed(1)}%)
                </dd>
              </div>
              <div>
                <dt>Rango observado</dt>
                <dd className="mono">
                  {activeBandStats.minDepthKm !== null && activeBandStats.maxDepthKm !== null
                    ? `${activeBandStats.minDepthKm.toFixed(1)} km – ${activeBandStats.maxDepthKm.toFixed(1)} km`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Profundidad media de esta banda</dt>
                <dd className="mono">
                  {activeBandStats.meanDepthKm !== null ? `${activeBandStats.meanDepthKm.toFixed(1)} km` : "—"}
                </dd>
              </div>
              {activeBandStats.strongestEvent && (
                <div>
                  <dt>Evento más fuerte en esta banda</dt>
                  <dd className="mono">
                    M {activeBandStats.strongestEvent.mag.toFixed(1)} ·{" "}
                    {activeBandStats.strongestEvent.depthKm.toFixed(1)} km (
                    {activeBandStats.strongestEvent.timeUtc.slice(0, 10)})
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      </section>

      {/* 3. Contexto económico histórico documentado */}
      <section className="panel" aria-labelledby="pisco-econ-heading">
        <div className="panel-header">
          <div>
            <h3 id="pisco-econ-heading" className="panel-title">
              Caso económico histórico: Terremoto de Pisco (2007, Perú)
            </h3>
            <p className="panel-subtitle">
              Cifras ex-post documentadas por el Banco Mundial para contextualizar el impacto socioeconómico de un sismo destructivo en el Perú
            </p>
          </div>
          <span className="method-badge">Contexto histórico · Sin extrapolación al catálogo</span>
        </div>

        <div className="econ-kpi-grid">
          <div className="econ-kpi-card">
            <span className="kpi-label">Daños directos (activos físicos)</span>
            <strong className="econ-value mono">S/. 3,186.7 M</strong>
            <span className="econ-sub mono">S/. 3,186,655,523 · 1% del PBI (2007)</span>
            <p className="econ-detail">
              Concentrados principalmente en el sector social (vivienda, educación y salud: S/. 2,813.8 M directos) e infraestructura (S/. 333.7 M).
            </p>
          </div>

          <div className="econ-kpi-card">
            <span className="kpi-label">Daños indirectos y respuesta</span>
            <strong className="econ-value mono">S/. 791.2 M</strong>
            <span className="econ-sub mono">S/. 791,157,063 · 0.24% del PBI (2007)</span>
            <p className="econ-detail">
              Incluye interrupción de flujos productivos y sociales más gastos de emergencia (S/. 335.1 M · 8.42%) y gastos de intervención (S/. 157.6 M · 3.96%).
            </p>
          </div>

          <div className="econ-kpi-card accent">
            <span className="kpi-label">Pérdida total estimada (2007)</span>
            <strong className="econ-value mono">S/. 3,977.8 M</strong>
            <span className="econ-sub mono">S/. 3,977,812,588 · 1.24% del PBI peruano de 2007</span>
            <p className="econ-detail">
              Ámbito geográfico del evento del 15 de agosto de 2007 en el sur chico peruano (Pisco, Chincha, Ica y zonas vecinas); el sector social reunió el 77.06% del total.
            </p>
          </div>
        </div>

        <div className="science-caveats" role="note" aria-label="Nota metodológica sobre cifras de Pisco 2007">
          <p className="econ-disclaimer">
            <strong>Alcance, moneda y redondeo:</strong> estimación macroeconómica histórica en soles nominales (<span className="mono">S/.</span>) respecto al PBI peruano de <strong>2007</strong> (Cuadro 1, p. 12).
            Las cifras exactas conservan literalmente el total publicado por la fuente (<span className="mono">S/. 3,977,812,588</span>): al expresarse en millones redondeados a un decimal (<span className="mono">3,186.7 + 791.2 = 3,977.9 M</span> vs. <span className="mono">3,977.8 M</span>) existe una diferencia de <span className="mono">S/. 0.1 M</span> por redondeo independiente (y <span className="mono">S/. 2</span> respecto a la suma de las columnas originales en soles).
            Esta sección es estrictamente referencial y <strong>no debe extrapolarse</strong> para calcular pérdidas de los sismos 2025–2026 listados en USGS ComCat.{" "}
            <a
              href="https://documents.worldbank.org/curated/en/770641470123157437/pdf/107353-WP-PUBLIC-SPANISH.pdf"
              target="_blank"
              rel="noreferrer noopener"
            >
              Documento oficial del Banco Mundial (PDF) ↗
            </a>
          </p>
        </div>
      </section>

      {/* 4. Guía oficial de seguridad sísmica (separada del análisis USGS) */}
      <section className="panel" aria-labelledby="safety-guide-heading">
        <div className="panel-header">
          <div>
            <h3 id="safety-guide-heading" className="panel-title">
              Guía oficial de preparación sísmica: Antes · Durante · Después
            </h3>
            <p className="panel-subtitle">
              Recomendaciones de prevención civil emitidas por INDECI (Perú), independientes del catálogo científico histórico
            </p>
          </div>
          <span className="method-badge">Fuente oficial INDECI · Rev. 28-11-2026</span>
        </div>

        <div className="safety-grid">
          <article className="safety-card safety-before">
            <span className="safety-badge">Antes del sismo</span>
            <h4>Preparación del hogar y ruta segura</h4>
            <ul>
              <li>Ubica las zonas seguras internas y estructuras firmes para protegerte.</li>
              <li>Ten preparada una mochila de emergencia (agua embotellada, alimentos enlatados, botiquín, linterna, radio a pilas y artículos para bebés, adultos mayores o mascotas).</li>
              <li>Participa en los simulacros de sismo de tu barrio y educa a tu familia sobre medidas de precaución.</li>
              <li>Consulta con un ingeniero para evaluar y reforzar la estructura de tu vivienda.</li>
            </ul>
          </article>

          <article className="safety-card safety-during">
            <span className="safety-badge">Durante el sismo</span>
            <h4>Protección inmediata y calma</h4>
            <ul>
              <li>Mantén la calma: el pánico puede paralizarte o llevarte a cometer errores.</li>
              <li>Aléjate de ventanas, vidrios y objetos que puedan caer.</li>
              <li>Si no llegas rápido a una salida segura, ubícate en una zona segura interna.</li>
              <li>No uses ascensores durante el movimiento sísmico.</li>
              <li>Evita realizar llamadas telefónicas para no congestionar las redes; prioriza mensajes de texto.</li>
            </ul>
          </article>

          <article className="safety-card safety-after">
            <span className="safety-badge">Después del sismo</span>
            <h4>Evaluación, réplicas y emergencias</h4>
            <ul>
              <li>Revisa si existen fugas de gas u otras averías que puedan provocar incendios.</li>
              <li>Auxilia a los heridos y llama a emergencias solo si es necesario: <strong>Bomberos 116</strong>, <strong>SAMU 106</strong> o <strong>Cruz Roja (01) 2660481</strong>.</li>
              <li>Mantente alerta ante posibles réplicas y evita acercarte a edificaciones afectadas.</li>
              <li>Si te encuentras cerca del mar, aléjate hacia zonas altas hasta que las autoridades descarten un tsunami o maremoto.</li>
            </ul>
          </article>
        </div>

        <p className="narrative-footnote">
          <strong>Fuentes oficiales verificadas:</strong>{" "}
          <a
            href="https://www.gob.pe/1053-instituto-nacional-de-defensa-civil-que-hacer-en-caso-de-sismo"
            target="_blank"
            rel="noreferrer noopener"
          >
            INDECI — ¿Qué hacer en caso de sismo? (gob.pe) ↗
          </a>{" "}
          (último cambio registrado en plataforma oficial: 14 de enero de 2024) e{" "}
          <a href="https://censis.igp.gob.pe/" target="_blank" rel="noreferrer noopener">
            IGP — Centro Sismológico Nacional (CENSIS) ↗
          </a>
          . Revisión editorial: 28 de noviembre de 2026. Información educativa y de preparación ciudadana; este sitio no emite alertas sísmicas ni predicciones.
        </p>
      </section>

      {/* 5. Puente pedagógico hacia el Laboratorio */}
      <section className="panel resilience-bridge" aria-labelledby="resilience-edu-heading">
        <div className="panel-header">
          <div>
            <h3 id="resilience-edu-heading" className="panel-title">
              ¿Cómo procesamos estos datos sin perder resultados si falla un trabajador?
            </h3>
            <p className="panel-subtitle">
              Antes de pasar al laboratorio interactivo, así funciona la tolerancia a fallos en tres pasos:
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={onGoToLab}>
            Ir al Laboratorio de Resiliencia (03) →
          </button>
        </div>

        <div className="edu-steps-grid">
          <article className="edu-step-card">
            <span className="edu-step-num mono">Paso 1</span>
            <h4>Dividir el catálogo en lotes independientes</h4>
            <p>
              El coordinador reparte los {bundle.events.length.toLocaleString("es-ES")} eventos en lotes con un
              identificador y un token de intento (<span className="mono">attemptToken</span>), asignándolos a{" "}
              <strong>Worker A</strong> y <strong>Worker B</strong> en hilos reales del navegador.
            </p>
          </article>

          <article className="edu-step-card">
            <span className="edu-step-num mono">Paso 2</span>
            <h4>Interrupción real y conservación de lo confirmado</h4>
            <p>
              Si <strong>Worker B</strong> se desconecta bruscamente (<span className="mono">worker.terminate()</span>),
              los lotes ya confirmados no se pierden ni se repiten. Solo el lote inconcluso vuelve a la cola con un
              nuevo token para <strong>Worker A</strong>.
            </p>
          </article>

          <article className="edu-step-card">
            <span className="edu-step-num mono">Paso 3</span>
            <h4>Verificación matemática y criptográfica</h4>
            <p>
              Al cerrar el último lote, el sistema valida 0 registros perdidos, 0 duplicados y compara ambos hashes{" "}
              <span className="mono">SHA-256</span> frente a la referencia independiente calculada en Python.
            </p>
          </article>
        </div>
      </section>
    </div>
  );
}