import { lazy, Suspense, useMemo, useState } from "react";
import type {
  DatePreset,
  DepthBin,
  FilterState,
  LabDatasetSelection,
  LoadedCatalogBundle,
  SeismicEvent,
} from "../types/app";
import {
  buildObservatorySummary,
  createPresetFilters,
  DEFAULT_FILTERS,
  describeFilterSelection,
  filterEvents,
} from "../domain/analytics";
import { classifyDepth, compareAsciiOrdinal } from "../domain/canonical";

const SeismicMap = lazy(() => import("../components/SeismicMap"));
const ObservatoryCharts = lazy(() => import("../components/ObservatoryCharts"));

interface ObservatoryViewProps {
  readonly bundle: LoadedCatalogBundle;
  readonly filters: FilterState;
  readonly onChangeFilters: (next: FilterState) => void;
  readonly onSendToLab: (selection: LabDatasetSelection) => void;
  readonly onCompareInUnderstand?: (eventId: string) => void;
}

const EXPLORER_PAGE_SIZE = 15;

const DEPTH_BADGE_TEXT: Readonly<Record<DepthBin, string>> = {
  shallow: "Superficial (< 70 km)",
  intermediate: "Intermedia (70–300 km)",
  deep: "Profunda (≥ 300 km)",
};

export default function ObservatoryView({
  bundle,
  filters,
  onChangeFilters,
  onSendToLab,
  onCompareInUnderstand,
}: ObservatoryViewProps) {
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [listMode, setListMode] = useState<"top5" | "browse">("top5");
  const [searchQuery, setSearchQuery] = useState("");
  const [browsePage, setBrowsePage] = useState(0);

  const filteredEvents = useMemo(
    () => filterEvents(bundle.events, filters),
    [bundle.events, filters],
  );

  const summary = useMemo(
    () => buildObservatorySummary(filteredEvents),
    [filteredEvents],
  );

  const selectedEvent: SeismicEvent | null = useMemo(() => {
    if (selectedEventId) {
      const found = filteredEvents.find((e) => e.id === selectedEventId);
      if (found) return found;
    }
    return summary.topEvents[0] ?? null;
  }, [filteredEvents, selectedEventId, summary.topEvents]);

  const browsableEvents = useMemo(() => {
    if (listMode !== "browse") return [];
    const term = searchQuery.trim().toLowerCase();
    const base = term
      ? filteredEvents.filter(
          (ev) =>
            (ev.place ?? "").toLowerCase().includes(term) ||
            ev.id.toLowerCase().includes(term),
        )
      : filteredEvents;
    return [...base].sort((a, b) => b.mag - a.mag || compareAsciiOrdinal(b.timeUtc, a.timeUtc));
  }, [filteredEvents, listMode, searchQuery]);

  const browsePageCount = Math.max(1, Math.ceil(browsableEvents.length / EXPLORER_PAGE_SIZE));
  const safeBrowsePage = Math.min(browsePage, browsePageCount - 1);
  const visibleBrowseEvents = useMemo(
    () =>
      browsableEvents.slice(
        safeBrowsePage * EXPLORER_PAGE_SIZE,
        (safeBrowsePage + 1) * EXPLORER_PAGE_SIZE,
      ),
    [browsableEvents, safeBrowsePage],
  );

  const isFullSnapshot = filteredEvents.length === bundle.events.length;

  const handlePreset = (preset: Exclude<DatePreset, "custom">) => {
    onChangeFilters(createPresetFilters(preset, filters));
  };

  const handleToggleDepth = (bin: DepthBin) => {
    onChangeFilters({
      ...filters,
      depths: {
        ...filters.depths,
        [bin]: !filters.depths[bin],
      },
    });
  };

  const handleBridgeToLab = () => {
    if (filteredEvents.length === 0) return;
    const label = isFullSnapshot
      ? "Catálogo completo auditado (2025–2026)"
      : filters.preset === "2025" &&
          filters.minMag === 4.5 &&
          filters.maxMag >= 8.0 &&
          filters.depths.shallow &&
          filters.depths.intermediate &&
          filters.depths.deep
        ? "Corte histórico oficial 2025 (UTC)"
        : `Selección filtrada (${filteredEvents.length} eventos)`;

    onSendToLab({
      label,
      isFullSnapshot,
      events: filteredEvents,
      filterSummary: describeFilterSelection(filters, filteredEvents.length, bundle.events.length),
    });
  };

  return (
    <div className="observatory-layout">
      {/* Encabezado de vista + puente destacado al laboratorio */}
      <section className="panel obs-hero">
        <div>
          <span className="eyebrow">01 · OBSERVAR EL CATÁLOGO HISTÓRICO</span>
          <h2 className="obs-title">Actividad sísmica en la región latinoamericana (USGS ComCat)</h2>
          <p className="panel-subtitle">
            Ventana rectangular lat [{bundle.manifest.coverage.minLatitude}°, {bundle.manifest.coverage.maxLatitude}°] ·
            lon [{bundle.manifest.coverage.minLongitude}°, {bundle.manifest.coverage.maxLongitude}°] ·
            magnitud ≥ {bundle.manifest.coverage.minMagnitude} · snapshot verificado por SHA-256.
          </p>
        </div>

        <div className="obs-hero-actions">
          <button
            type="button"
            className="btn btn-primary btn-bridge"
            disabled={filteredEvents.length === 0}
            onClick={handleBridgeToLab}
          >
            Comprobar cálculo en el laboratorio
          </button>
          <span className="bridge-hint mono">
            {isFullSnapshot
              ? "Contraste directo con reference.json (Python)"
              : `Contraste secuencial sobre n = ${filteredEvents.length}`}
          </span>
        </div>
      </section>

      {/* Barra de filtros sincronizados */}
      <section className="panel filter-panel" aria-label="Filtros del catálogo sísmico">
        <div className="filter-presets">
          <span className="toolbar-label">Período UTC:</span>
          <button
            type="button"
            className={`chip-btn ${filters.preset === "all" ? "active" : ""}`}
            aria-pressed={filters.preset === "all"}
            onClick={() => handlePreset("all")}
          >
            Catálogo auditado 2025–2026 (1,901)
          </button>
          <button
            type="button"
            className={`chip-btn ${filters.preset === "2025" ? "active" : ""}`}
            aria-pressed={filters.preset === "2025"}
            onClick={() => handlePreset("2025")}
          >
            Corte oficial 2025 (899)
          </button>
          <button
            type="button"
            className={`chip-btn ${filters.preset === "2026" ? "active" : ""}`}
            aria-pressed={filters.preset === "2026"}
            onClick={() => handlePreset("2026")}
          >
            Registro 2026 (1,002)
          </button>

          <button
            type="button"
            className="btn filter-reset-btn"
            onClick={() => {
              onChangeFilters(DEFAULT_FILTERS);
              setSelectedEventId(null);
            }}
          >
            Restablecer
          </button>
        </div>

        <div className="filter-controls-grid">
          <label className="field">
            <span className="field-label">Desde (UTC)</span>
            <input
              type="date"
              min="2025-01-01"
              max="2026-11-26"
              value={filters.startDate}
              onChange={(e) =>
                onChangeFilters({ ...filters, preset: "custom", startDate: e.target.value })
              }
            />
          </label>

          <label className="field">
            <span className="field-label">Hasta (UTC)</span>
            <input
              type="date"
              min="2025-01-01"
              max="2026-11-26"
              value={filters.endDate}
              onChange={(e) =>
                onChangeFilters({ ...filters, preset: "custom", endDate: e.target.value })
              }
            />
          </label>

          <label className="field">
            <span className="field-label">
              Magnitud mínima: <strong className="mono">{filters.minMag.toFixed(1)}</strong>
            </span>
            <input
              type="range"
              min={4.5}
              max={8.0}
              step={0.1}
              value={filters.minMag}
              onChange={(e) => {
                const nextMin = Number(e.target.value);
                onChangeFilters({
                  ...filters,
                  minMag: nextMin,
                  maxMag: Math.max(nextMin, filters.maxMag),
                });
              }}
            />
          </label>

          <label className="field">
            <span className="field-label">
              Magnitud máxima: <strong className="mono">{filters.maxMag.toFixed(1)}</strong>
            </span>
            <input
              type="range"
              min={4.5}
              max={8.5}
              step={0.1}
              value={filters.maxMag}
              onChange={(e) => {
                const nextMax = Number(e.target.value);
                onChangeFilters({
                  ...filters,
                  maxMag: nextMax,
                  minMag: Math.min(filters.minMag, nextMax),
                });
              }}
            />
          </label>

          <fieldset className="depth-fieldset">
            <legend className="field-label">Bandas de profundidad</legend>
            <div className="depth-checks">
              <label className="check-pill">
                <input
                  type="checkbox"
                  checked={filters.depths.shallow}
                  onChange={() => handleToggleDepth("shallow")}
                />
                <span>Superficial (&lt; 70 km)</span>
              </label>
              <label className="check-pill">
                <input
                  type="checkbox"
                  checked={filters.depths.intermediate}
                  onChange={() => handleToggleDepth("intermediate")}
                />
                <span>Intermedia (70–300 km)</span>
              </label>
              <label className="check-pill">
                <input
                  type="checkbox"
                  checked={filters.depths.deep}
                  onChange={() => handleToggleDepth("deep")}
                />
                <span>Profunda (≥ 300 km)</span>
              </label>
            </div>
          </fieldset>
        </div>
      </section>

      {/* Indicadores clave reactivos */}
      <section className="kpi-grid obs-kpis" aria-label="Indicadores de la selección actual">
        <div className="kpi-card">
          <div className="kpi-label">Eventos visibles</div>
          <div className="kpi-value mono">
            {summary.count.toLocaleString("es-ES")}{" "}
            <span className="kpi-sub">/ {bundle.events.length.toLocaleString("es-ES")}</span>
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Magnitud máxima / media</div>
          <div className="kpi-value mono">
            {summary.stats ? `M ${summary.stats.maxMagnitude.toFixed(1)}` : "—"}
            {summary.stats && (
              <span className="kpi-sub"> · media {summary.stats.meanMagnitude.toFixed(2)}</span>
            )}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Profundidad media / máxima</div>
          <div className="kpi-value mono">
            {summary.stats ? `${summary.stats.meanDepthKm.toFixed(1)} km` : "—"}
            {summary.stats && (
              <span className="kpi-sub"> · máx {summary.stats.maxDepthKm.toFixed(0)} km</span>
            )}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Sismos superficiales (&lt; 70 km)</div>
          <div className="kpi-value mono">
            {summary.count > 0
              ? `${((summary.aggregates.depthCounts.shallow / summary.count) * 100).toFixed(1)}%`
              : "—"}
            <span className="kpi-sub">
              {" "}({summary.aggregates.depthCounts.shallow.toLocaleString("es-ES")})
            </span>
          </div>
        </div>
      </section>

      {summary.count === 0 && (
        <section className="panel empty-state-banner" role="status">
          <div>
            <h3>Ningún evento coincide con los filtros actuales</h3>
            <p>
              El mapa base y las capas seleccionadas se mantienen activos. Amplía el rango de fechas UTC, ajusta los
              límites de magnitud o activa al menos una banda de profundidad.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onChangeFilters(DEFAULT_FILTERS);
              setSelectedEventId(null);
            }}
          >
            Restablecer filtros
          </button>
        </section>
      )}

      {/* Mapa + Inspector lateral permanecen siempre montados para conservar zoom, encuadre y capas */}
      <section className="map-inspector-grid">
        <Suspense fallback={<div className="panel">Cargando cartografía sísmica…</div>}>
          <SeismicMap
            events={filteredEvents}
            manifest={bundle.manifest}
            selectedEventId={selectedEvent?.id ?? null}
            onSelectEvent={(ev) => setSelectedEventId(ev.id)}
          />
        </Suspense>

        <aside className="panel inspector-panel" aria-label="Inspector del evento seleccionado">
          <div className="panel-header">
            <div>
              <h3 className="panel-title">Inspector de evento</h3>
              <p className="panel-subtitle">Selecciona cualquier círculo en el mapa o en la lista</p>
            </div>
          </div>

          {!selectedEvent ? (
            <div className="inspector-empty" role="status">
              <p>
                No hay terremotos visibles con los filtros actuales (<span className="mono">0 / {bundle.events.length}</span>).
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onChangeFilters(DEFAULT_FILTERS);
                  setSelectedEventId(null);
                }}
              >
                Restablecer filtros
              </button>
            </div>
          ) : (
            <>
              <div className="inspector-body">
                  <div className="inspector-mag-row">
                    <span className="mag-pill mono">
                      M {selectedEvent.mag.toFixed(2)} {selectedEvent.magType}
                    </span>
                    <span className={`depth-tag depth-${classifyDepth(selectedEvent.depthKm)}`}>
                      {DEPTH_BADGE_TEXT[classifyDepth(selectedEvent.depthKm)]}
                    </span>
                  </div>

                  <h4 className="inspector-place">{selectedEvent.place ?? "Ubicación sin descripción"}</h4>

                  <dl className="inspector-dl">
                    <div>
                      <dt>Fecha y hora (UTC)</dt>
                      <dd className="mono">{selectedEvent.timeUtc}</dd>
                    </div>
                    <div>
                      <dt>Coordenadas</dt>
                      <dd className="mono">
                        {selectedEvent.lat.toFixed(4)}°, {selectedEvent.lon.toFixed(4)}°
                      </dd>
                    </div>
                    <div>
                      <dt>Profundidad</dt>
                      <dd className="mono">{selectedEvent.depthKm.toFixed(2)} km</dd>
                    </div>
                    <div>
                      <dt>Identificador USGS</dt>
                      <dd className="mono">{selectedEvent.id}</dd>
                    </div>
                    <div>
                      <dt>Tipo de evento</dt>
                      <dd className="mono">{selectedEvent.type}</dd>
                    </div>
                  </dl>

                  <div className="inspector-actions">
                    {onCompareInUnderstand && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => onCompareInUnderstand(selectedEvent.id)}
                      >
                        Comparar en Comprender →
                      </button>
                    )}
                    <a
                      className="btn btn-primary usgs-link"
                      href={`https://earthquake.usgs.gov/earthquakes/eventpage/${encodeURIComponent(selectedEvent.id)}`}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      Abrir registro oficial en USGS ↗
                    </a>
                  </div>
                </div>

              <div className="top-events-section">
                <div className="explorer-header">
                  <h4 className="top-events-title">
                    {listMode === "top5"
                      ? "5 sismos más fuertes"
                      : `Eventos filtrados (${browsableEvents.length})`}
                  </h4>
                  <div className="explorer-tabs" role="group" aria-label="Modo de lista de eventos">
                    <button
                      type="button"
                      className={`chip-btn explorer-tab-btn ${listMode === "top5" ? "active" : ""}`}
                      aria-pressed={listMode === "top5"}
                      onClick={() => setListMode("top5")}
                    >
                      Top 5
                    </button>
                    <button
                      type="button"
                      className={`chip-btn explorer-tab-btn ${listMode === "browse" ? "active" : ""}`}
                      aria-pressed={listMode === "browse"}
                      onClick={() => {
                        setListMode("browse");
                        setBrowsePage(0);
                      }}
                    >
                      Explorar ({filteredEvents.length})
                    </button>
                  </div>
                </div>

                {listMode === "browse" && (
                  <label className="field">
                    <span className="field-label">Buscar en la selección (lugar o ID USGS)</span>
                    <input
                      type="search"
                      className="explorer-search"
                      placeholder="Ej. Peru, Ica, us6000…"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setBrowsePage(0);
                      }}
                    />
                  </label>
                )}

                <ul className={`top-events-list ${listMode === "browse" ? "explorer-scroll" : ""}`}>
                  {(listMode === "top5" ? summary.topEvents : visibleBrowseEvents).map((ev) => (
                    <li key={ev.id}>
                      <button
                        type="button"
                        className={`top-event-btn ${selectedEvent?.id === ev.id ? "active" : ""}`}
                        aria-pressed={selectedEvent?.id === ev.id}
                        onClick={() => setSelectedEventId(ev.id)}
                      >
                        <span className="mono top-event-mag">M {ev.mag.toFixed(1)}</span>
                        <span className="top-event-info">
                          <span className="top-event-place">{ev.place ?? ev.id}</span>
                          <span className="top-event-meta mono">
                            {ev.timeUtc.slice(0, 10)} · {ev.depthKm.toFixed(0)} km · {ev.id}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>

                {listMode === "browse" && browsePageCount > 1 && (
                  <div className="explorer-pager">
                    <button
                      type="button"
                      className="chip-btn explorer-tab-btn"
                      disabled={safeBrowsePage <= 0}
                      onClick={() => setBrowsePage((p) => Math.max(0, p - 1))}
                    >
                      Anterior
                    </button>
                    <span className="mono">
                      Pág. {safeBrowsePage + 1} / {browsePageCount}
                    </span>
                    <button
                      type="button"
                      className="chip-btn explorer-tab-btn"
                      disabled={safeBrowsePage >= browsePageCount - 1}
                      onClick={() => setBrowsePage((p) => Math.min(browsePageCount - 1, p + 1))}
                    >
                      Siguiente
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </aside>
      </section>

      {summary.count > 0 && (
        <>
          {/* Narrativa periodística calculada en vivo */}
          <section className="panel narrative-panel" aria-label="Hallazgos calculados sobre la selección">
            <div className="panel-header">
              <div>
                <h3 className="panel-title">Lectura periodística de la selección actual</h3>
                <p className="panel-subtitle">
                  Hallazgos recalculados dinámicamente a partir de n = {summary.count.toLocaleString("es-ES")} eventos reales
                </p>
              </div>
              <span className="method-badge">Observación estadística · Sin inferencia causal</span>
            </div>

            <div className="findings-grid">
              {summary.findings.map((finding) => (
                <article key={finding.id} className="finding-card">
                  <span className="finding-tag">{finding.tag}</span>
                  <h4 className="finding-headline">{finding.headline}</h4>
                  <div className="finding-metric mono">{finding.metric}</div>
                  <p className="finding-detail">{finding.detail}</p>
                  {finding.linkedEventId && (
                    <button
                      type="button"
                      className="chip-btn finding-action"
                      onClick={() => setSelectedEventId(finding.linkedEventId!)}
                    >
                      Ubicar en el mapa
                    </button>
                  )}
                </article>
              ))}
            </div>

            <p className="narrative-footnote">
              <strong>Nota metodológica:</strong> la consulta delimita una ventana geográfica rectangular (no fronteras políticas)
              y registra sismos históricos con M ≥ 4.5. Los patrones de frecuencia y profundidad describen exclusivamente el
              catálogo observado y no constituyen predicción ni evaluación de riesgo sísmico.
            </p>
          </section>

          {/* Gráficos Chart.js */}
          <Suspense fallback={<div className="panel">Cargando gráficos estadísticos…</div>}>
            <ObservatoryCharts aggregates={summary.aggregates} />
          </Suspense>
        </>
      )}
    </div>
  );
}