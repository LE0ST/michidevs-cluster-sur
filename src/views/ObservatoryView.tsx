import { formatPlace } from "../domain/place";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import type {
  DatePreset,
  DepthBin,
  FilterState,
  GeoFilterSelection,
  LabDatasetSelection,
  LoadedCatalogBundle,
  SeismicEvent,
} from "../types/app";
import type { LoadedLocalBasemap } from "../data/basemapLoader";
import {
  buildObservatorySummary,
  createPresetFilters,
  DEFAULT_FILTERS,
  describeFilterSelection,
  filterEvents,
} from "../domain/analytics";
import { classifyDepth, compareAsciiOrdinal } from "../domain/canonical";
import {
  buildGeographicIndex,
  filterEventsByGeography,
  summarizeGeoCounts,
} from "../domain/geoFilter";

const SeismicMap = lazy(() => import("../components/SeismicMap"));
const ObservatoryCharts = lazy(() => import("../components/ObservatoryCharts"));

interface ObservatoryViewProps {
  readonly bundle: LoadedCatalogBundle;
  readonly filters: FilterState;
  readonly geoSelection: GeoFilterSelection;
  readonly onChangeFilters: (next: FilterState) => void;
  readonly onChangeGeoSelection: (next: GeoFilterSelection) => void;
  readonly onSendToLab: (selection: LabDatasetSelection) => void;
  readonly onCompareInUnderstand?: (eventId: string) => void;
  readonly tectonicsFocusRequest?: { readonly seq: number } | null;
  readonly onConsumeTectonicsFocus?: () => void;
}

const EXPLORER_PAGE_SIZE = 15;

const DEPTH_BADGE_TEXT: Readonly<Record<DepthBin, string>> = {
  shallow: "Superficial (< 70 km)",
  intermediate: "Intermedia (70–300 km)",
  deep: "Profunda (≥ 300 km)",
};

const DEPTH_EXPLANATION: Readonly<Record<DepthBin, string>> = {
  shallow:
    "Sismo superficial (< 70 km): ocurre en la parte superior de la corteza; la energía viaja menor distancia hasta la superficie.",
  intermediate:
    "Sismo intermedio (70–300 km): asociado típicamente a zonas de subducción en profundidad media.",
  deep:
    "Sismo profundo (≥ 300 km): se origina muy adentro del manto; suele percibirse en áreas amplias aunque más atenuado en superficie.",
};

function formatHumanUtcDate(isoUtc: string): string {
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return isoUtc;
  try {
    return `${new Intl.DateTimeFormat("es-PE", {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(d)} UTC`;
  } catch {
    return isoUtc;
  }
}

function periodBadgeText(filters: FilterState): string {
  if (filters.preset === "all") return "Período: 2025–2026 (catálogo completo)";
  if (filters.preset === "2025") return "Período: Año oficial 2025";
  if (filters.preset === "2026") return "Período: 2026 (hasta 2026-11-26)";
  return `Período: ${filters.startDate} → ${filters.endDate}`;
}

export default function ObservatoryView({
  bundle,
  filters,
  geoSelection,
  onChangeFilters,
  onChangeGeoSelection,
  onSendToLab,
  onCompareInUnderstand,
  tectonicsFocusRequest = null,
  onConsumeTectonicsFocus,
}: ObservatoryViewProps) {
  const [loadedBasemap, setLoadedBasemap] = useState<LoadedLocalBasemap | null>(null);
  const [includeCoastal200km, setIncludeCoastal200km] = useState<boolean>(
    geoSelection.scope === "country" ? geoSelection.includeCoastal200km : true,
  );

  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [explorerOpen, setExplorerOpen] = useState(false);

  const [listMode, setListMode] = useState<"top5" | "browse">("top5");
  const [searchQuery, setSearchQuery] = useState("");
  const [browsePage, setBrowsePage] = useState(0);

  const geoIndex = useMemo(
    () => (loadedBasemap ? buildGeographicIndex(bundle.events, loadedBasemap.countries) : null),
    [bundle.events, loadedBasemap],
  );

  // Primero filtros numéricos/temporales; luego partición geográfica exacta.
  const dateMagDepthFiltered = useMemo(
    () => filterEvents(bundle.events, filters),
    [bundle.events, filters],
  );

  const geoSummary = useMemo(
    () => summarizeGeoCounts(dateMagDepthFiltered, geoIndex),
    [dateMagDepthFiltered, geoIndex],
  );

  const filteredEvents = useMemo(
    () => filterEventsByGeography(dateMagDepthFiltered, geoSelection, geoIndex),
    [dateMagDepthFiltered, geoSelection, geoIndex],
  );

  const summary = useMemo(
    () => buildObservatorySummary(filteredEvents),
    [filteredEvents],
  );

  const selectedEvent: SeismicEvent | null = useMemo(() => {
    if (!selectedEventId) return null;
    return filteredEvents.find((e) => e.id === selectedEventId) ?? null;
  }, [filteredEvents, selectedEventId]);

  const selectedEventGeo = useMemo(() => {
    if (!selectedEvent || !geoIndex) return null;
    return geoIndex.classifications.get(selectedEvent.id) ?? null;
  }, [selectedEvent, geoIndex]);

  const activeCountryAdm0 = geoSelection.scope === "country" ? geoSelection.adm0 : null;
  const activeCountryStats = activeCountryAdm0 ? geoSummary.byCountry.get(activeCountryAdm0) ?? null : null;
  const activeCountryName =
    activeCountryStats?.nameEs ??
    (activeCountryAdm0 ? geoIndex?.countriesByCode.get(activeCountryAdm0)?.nameEs ?? activeCountryAdm0 : null);

  // Cerrar el inspector si se presiona Escape.
  useEffect(() => {
    if (!inspectorOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setInspectorOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inspectorOpen]);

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

  const isFullSnapshot =
    filteredEvents.length === bundle.events.length && geoSelection.scope === "all";

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.preset !== "all") count += 1;
    if (filters.minMag > DEFAULT_FILTERS.minMag || filters.maxMag < DEFAULT_FILTERS.maxMag) count += 1;
    if (!filters.depths.shallow || !filters.depths.intermediate || !filters.depths.deep) count += 1;
    if (geoSelection.scope !== "all") count += 1;
    return count;
  }, [filters, geoSelection]);

  const handleOpenEvent = useCallback((eventId: string) => {
    setSelectedEventId(eventId);
    setInspectorOpen(true);
  }, []);

  const handleSelectCountryFromMap = useCallback(
    (adm0: string | null) => {
      if (!adm0) {
        onChangeGeoSelection({ scope: "all" });
        return;
      }
      onChangeGeoSelection({
        scope: "country",
        adm0,
        includeCoastal200km,
      });
    },
    [includeCoastal200km, onChangeGeoSelection],
  );

  const handleCountrySelectChange = (value: string) => {
    if (value === "all") {
      onChangeGeoSelection({ scope: "all" });
    } else if (value === "outside_200km") {
      onChangeGeoSelection({ scope: "outside_200km" });
    } else {
      onChangeGeoSelection({
        scope: "country",
        adm0: value,
        includeCoastal200km,
      });
    }
  };

  const handleToggleCoastalInclusion = (nextInclude: boolean) => {
    setIncludeCoastal200km(nextInclude);
    if (geoSelection.scope === "country") {
      onChangeGeoSelection({
        scope: "country",
        adm0: geoSelection.adm0,
        includeCoastal200km: nextInclude,
      });
    }
  };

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

  const handleResetAllFilters = () => {
    onChangeFilters(DEFAULT_FILTERS);
    onChangeGeoSelection({ scope: "all" });
    setIncludeCoastal200km(true);
    setSelectedEventId(null);
    setInspectorOpen(false);
  };

  const handleBridgeToLab = () => {
    if (filteredEvents.length === 0) return;
    const baseDesc = describeFilterSelection(filters, filteredEvents.length, bundle.events.length);
    const geoLabel =
      geoSelection.scope === "country"
        ? ` · ${activeCountryName ?? geoSelection.adm0} (${
            geoSelection.includeCoastal200km ? "territorio + ≤200 km" : "solo territorio terrestre"
          })`
        : geoSelection.scope === "outside_200km"
          ? " · Océano / exterior > 200 km"
          : "";

    const label = isFullSnapshot
      ? "Catálogo completo auditado (2025–2026)"
      : filters.preset === "2025" &&
          geoSelection.scope === "all" &&
          filters.minMag === 4.5 &&
          filters.maxMag >= 8.0 &&
          filters.depths.shallow &&
          filters.depths.intermediate &&
          filters.depths.deep
        ? "Corte histórico oficial 2025 (UTC)"
        : `Selección filtrada (${filteredEvents.length} eventos)${geoLabel}`;

    onSendToLab({
      label,
      isFullSnapshot,
      events: filteredEvents,
      filterSummary: `${baseDesc}${geoLabel}`,
    });
  };

  const countrySelectValue =
    geoSelection.scope === "all"
      ? "all"
      : geoSelection.scope === "outside_200km"
        ? "outside_200km"
        : geoSelection.adm0;

  return (
    <div className="observatory-layout is-map-first">
      {/* Barra compacta Map-First: conteo vivo, período, selector geográfico y accesos progresivos */}
      <section className="obs-control-bar" aria-label="Controles rápidos del observatorio">
        <div className="obs-control-summary">
          <strong className="obs-live-count mono" data-testid="obs-live-count">
            {filteredEvents.length.toLocaleString("es-ES")} sismos
          </strong>
          <span className="obs-period-badge mono">{periodBadgeText(filters)}</span>
          {geoSelection.scope === "country" && activeCountryName && (
            <span className="obs-geo-chip">
              {activeCountryName} ·{" "}
              {geoSelection.includeCoastal200km
                ? "territorio y proximidad costera (≤ 200 km)"
                : "solo territorio terrestre"}
              <button
                type="button"
                className="obs-geo-clear"
                onClick={() => onChangeGeoSelection({ scope: "all" })}
                aria-label={`Quitar filtro de ${activeCountryName}`}
              >
                ✕
              </button>
            </span>
          )}
          {geoSelection.scope === "outside_200km" && (
            <span className="obs-geo-chip">
              Fuera de franja costera (&gt; 200 km)
              <button
                type="button"
                className="obs-geo-clear"
                onClick={() => onChangeGeoSelection({ scope: "all" })}
                aria-label="Quitar filtro oceánico"
              >
                ✕
              </button>
            </span>
          )}
        </div>

        <div className="obs-control-actions">
          <label className="obs-country-select-wrap">
            <span className="sr-only">Filtrar por país</span>
            <select
              id="country-filter-select"
              aria-label="Filtrar por país o ámbito geográfico"
              className="obs-country-select"
              value={countrySelectValue}
              onChange={(e) => handleCountrySelectChange(e.target.value)}
            >
              <option value="all">
                Toda la región ({dateMagDepthFiltered.length.toLocaleString("es-ES")})
              </option>
              {geoSummary.sortedCountries.map((country) => {
                const count = includeCoastal200km ? country.totalWithCoastal : country.inland;
                return (
                  <option key={country.adm0} value={country.adm0}>
                    {country.nameEs} ({count.toLocaleString("es-ES")})
                  </option>
                );
              })}
              {geoIndex && (
                <option value="outside_200km">
                  Océano / fuera &gt; 200 km ({geoSummary.outside200km.toLocaleString("es-ES")})
                </option>
              )}
            </select>
          </label>

          <button
            type="button"
            className={`chip-btn ${filtersOpen ? "active" : ""}`}
            aria-expanded={filtersOpen}
            aria-controls="obs-filters-drawer"
            onClick={() => setFiltersOpen((prev) => !prev)}
          >
            Filtros{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          </button>

          <button
            type="button"
            className={`chip-btn ${explorerOpen ? "active" : ""}`}
            aria-expanded={explorerOpen}
            aria-controls="obs-explorer-drawer"
            onClick={() => setExplorerOpen((prev) => !prev)}
          >
            Explorar ({filteredEvents.length.toLocaleString("es-ES")})
          </button>

          {summary.topEvents[0] && !inspectorOpen && (
            <button
              type="button"
              className="chip-btn"
              onClick={() => handleOpenEvent(summary.topEvents[0].id)}
            >
              Mayor sismo (M {summary.topEvents[0].mag.toFixed(1)})
            </button>
          )}

          <button
            type="button"
            className="btn btn-primary obs-verify-btn"
            onClick={handleBridgeToLab}
            disabled={filteredEvents.length === 0}
          >
            Verificar ({filteredEvents.length.toLocaleString("es-ES")}) →
          </button>
        </div>
      </section>

      {/* Cajón colapsable de filtros científicos y geográficos */}
      {filtersOpen && (
        <section
          id="obs-filters-drawer"
          className="panel filter-panel"
          aria-label="Filtros científicos y geográficos"
        >
          <div className="filter-presets">
            <span className="toolbar-label">Período del catálogo:</span>
            <button
              type="button"
              className={`chip-btn ${filters.preset === "all" ? "active" : ""}`}
              onClick={() => handlePreset("all")}
            >
              Catálogo completo 2025–2026 ({bundle.events.length.toLocaleString("es-ES")})
            </button>
            <button
              type="button"
              className={`chip-btn ${filters.preset === "2025" ? "active" : ""}`}
              onClick={() => handlePreset("2025")}
            >
              Año oficial 2025 (899)
            </button>
            <button
              type="button"
              className={`chip-btn ${filters.preset === "2026" ? "active" : ""}`}
              onClick={() => handlePreset("2026")}
            >
              Año 2026 (1,002 · hasta 2026-11-26)
            </button>
            <button
              type="button"
              className="btn filter-reset-btn"
              onClick={handleResetAllFilters}
            >
              Restablecer todo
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

          <div className="geo-criteria-row">
            <span className="toolbar-label">Criterio espacial por país (Natural Earth 50m):</span>
            <div className="geo-toggle-group" role="group" aria-label="Criterio de cercanía por país">
              <button
                type="button"
                className={`chip-btn ${includeCoastal200km ? "active" : ""}`}
                aria-pressed={includeCoastal200km}
                onClick={() => handleToggleCoastalInclusion(true)}
              >
                Territorio y proximidad costera (≤ 200 km)
              </button>
              <button
                type="button"
                className={`chip-btn ${!includeCoastal200km ? "active" : ""}`}
                aria-pressed={!includeCoastal200km}
                onClick={() => handleToggleCoastalInclusion(false)}
              >
                Solo territorio terrestre
              </button>
            </div>
            {geoSelection.scope === "country" && activeCountryStats && (
              <span className="geo-stats-inline mono">
                {activeCountryStats.nameEs}: {activeCountryStats.inland} terrestre +{" "}
                {activeCountryStats.coastal200km} costeros (≤ 200 km) = {activeCountryStats.totalWithCoastal} total
              </span>
            )}
            <span className="geo-stats-inline">
              Criterio espacial puro frente al límite del polígono nacional más cercano (Natural Earth 50m); no define
              jurisdicción marítima, peligro sísmico ni zona tectónica.
            </span>
          </div>
        </section>
      )}

      {filteredEvents.length === 0 && (
        <section className="panel empty-state-banner" role="status">
          <div>
            <h3>Sin eventos sísmicos con los filtros actuales</h3>
            <p>
              Las bandas o rangos activos dejan <span className="mono">0</span> registros de los{" "}
              {bundle.events.length.toLocaleString("es-ES")} disponibles. Restablece para volver a la vista completa.
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={handleResetAllFilters}>
            Restablecer filtros
          </button>
        </section>
      )}

      {/* Workspace principal Map-First: Mapa protagonista + Inspector contextual cerrado por defecto */}
      <section className={`map-workspace ${inspectorOpen ? "with-inspector" : "map-only"}`}>
        <div className="map-primary-col">
          <Suspense fallback={<div className="panel">Cargando cartografía sísmica…</div>}>
            <SeismicMap
              events={filteredEvents}
              manifest={bundle.manifest}
              selectedEventId={selectedEvent?.id ?? null}
              onSelectEvent={(ev) => handleOpenEvent(ev.id)}
              selectedCountryAdm0={activeCountryAdm0}
              onSelectCountry={handleSelectCountryFromMap}
              onBasemapLoaded={setLoadedBasemap}
              tectonicsFocusRequest={tectonicsFocusRequest}
              onConsumeTectonicsFocus={onConsumeTectonicsFocus}
            />
          </Suspense>
        </div>

        {inspectorOpen && (
          <aside
            className="panel inspector-panel inspector-drawer"
            aria-label="Inspector del evento seleccionado"
          >
            <div className="panel-header inspector-drawer-head">
              <div>
                <h3 className="panel-title">Ficha del sismo</h3>
                <p className="panel-subtitle">Sobre este sismo</p>
              </div>
              <button
                type="button"
                className="chip-btn"
                onClick={() => setInspectorOpen(false)}
                aria-label="Cerrar inspector de sismo"
              >
                Cerrar ✕
              </button>
            </div>

            {!selectedEvent ? (
              <div className="inspector-empty" role="status">
                <p>
                  El evento seleccionado ya no coincide con los filtros actuales (
                  <span className="mono">{filteredEvents.length}</span> visibles).
                </p>
                <button type="button" className="btn btn-primary" onClick={handleResetAllFilters}>
                  Restablecer filtros
                </button>
              </div>
            ) : (
              <div className="inspector-body">
                {/* Nivel 1: lectura comprensible */}
                <div className="inspector-mag-row">
                  <span className="mag-pill mono">
                    M {selectedEvent.mag.toFixed(1)} · {selectedEvent.magType}
                  </span>
                  <span className={`depth-tag depth-${classifyDepth(selectedEvent.depthKm)}`}>
                    {DEPTH_BADGE_TEXT[classifyDepth(selectedEvent.depthKm)]}
                  </span>
                </div>

                <h4 className="inspector-place">{formatPlace(selectedEvent.place)}</h4>

                <p className="inspector-human-date">{formatHumanUtcDate(selectedEvent.timeUtc)}</p>

                {selectedEventGeo && (
                  <p className="inspector-geo-origin mono">
                    {selectedEventGeo.band === "inland"
                      ? `Territorio terrestre: ${selectedEventGeo.countryNameEs}`
                      : selectedEventGeo.band === "coastal_200km"
                        ? `Proximidad costera: ${selectedEventGeo.countryNameEs} (${selectedEventGeo.distanceKm?.toFixed(0)} km del borde)`
                        : "Océano / exterior (> 200 km de bordes continentales)"}
                  </p>
                )}

                {/* Barra SVG de profundidad */}
                <div className="depth-bar-card" aria-label={`Profundidad ${selectedEvent.depthKm.toFixed(1)} kilómetros`}>
                  <div className="depth-bar-labels">
                    <span>Superficie (0 km)</span>
                    <strong className="mono">{selectedEvent.depthKm.toFixed(1)} km</strong>
                    <span>700 km</span>
                  </div>
                  <svg viewBox="0 0 300 28" className="depth-bar-svg" role="img" aria-hidden="true">
                    <rect x="0" y="9" width="30" height="10" rx="2" fill="#d95f02" opacity="0.88" />
                    <rect x="30" y="9" width="99" height="10" fill="#2563eb" opacity="0.78" />
                    <rect x="129" y="9" width="171" height="10" rx="2" fill="#6d28d9" opacity="0.72" />
                    <circle
                      cx={Math.max(5, Math.min(295, (selectedEvent.depthKm / 700) * 300))}
                      cy="14"
                      r="6"
                      fill="#101b2d"
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                  </svg>
                </div>

                <p className="inspector-explanation">
                  {DEPTH_EXPLANATION[classifyDepth(selectedEvent.depthKm)]}{" "}
                  <span className="inspector-caveat">
                    Nota: la magnitud y la profundidad no bastan por sí solas para determinar el daño o la intensidad
                    percibida en superficie.
                  </span>
                </p>

                <div className="inspector-actions">
                  {onCompareInUnderstand && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => onCompareInUnderstand(selectedEvent.id)}
                    >
                      Comparar energía →
                    </button>
                  )}
                  <a
                    className="btn usgs-link"
                    href={`https://earthquake.usgs.gov/earthquakes/eventpage/${encodeURIComponent(selectedEvent.id)}`}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Abrir registro oficial en USGS ↗
                  </a>
                </div>

                {/* Nivel 2: detalles técnicos colapsables */}
                <details className="inspector-tech-details">
                  <summary>Detalles técnicos (USGS)</summary>
                  <dl className="inspector-dl">
                    <div>
                      <dt>Ubicación original USGS</dt>
                      <dd>{selectedEvent.place ?? "Sin descripción"}</dd>
                    </div>
                    <div>
                      <dt>Timestamp exacto (UTC)</dt>
                      <dd className="mono">{selectedEvent.timeUtc}</dd>
                    </div>
                    <div>
                      <dt>Coordenadas</dt>
                      <dd className="mono">
                        {selectedEvent.lat.toFixed(4)}°, {selectedEvent.lon.toFixed(4)}°
                      </dd>
                    </div>
                    <div>
                      <dt>Identificador USGS</dt>
                      <dd className="mono">{selectedEvent.id}</dd>
                    </div>
                    <div>
                      <dt>Tipo de magnitud / evento</dt>
                      <dd className="mono">
                        {selectedEvent.magType} · {selectedEvent.type}
                      </dd>
                    </div>
                  </dl>
                </details>
              </div>
            )}
          </aside>
        )}
      </section>

      {/* Cajón colapsable explorador de registros */}
      {explorerOpen && (
        <section id="obs-explorer-drawer" className="panel explorer-drawer" aria-label="Explorador de eventos">
          <div className="explorer-header">
            <div>
              <h3 className="panel-title">Explorador de eventos ({filteredEvents.length.toLocaleString("es-ES")})</h3>
              <p className="panel-subtitle">Haz clic en cualquier evento para centrarlo e inspeccionarlo en el mapa</p>
            </div>
            <div className="explorer-tabs" role="group" aria-label="Modo de listado">
              <button
                type="button"
                className={`chip-btn explorer-tab-btn ${listMode === "top5" ? "active" : ""}`}
                onClick={() => setListMode("top5")}
              >
                Mayores (Top 5)
              </button>
              <button
                type="button"
                className={`chip-btn explorer-tab-btn ${listMode === "browse" ? "active" : ""}`}
                onClick={() => {
                  setListMode("browse");
                  setBrowsePage(0);
                }}
              >
                Todos ({filteredEvents.length.toLocaleString("es-ES")})
              </button>
            </div>
          </div>

          {listMode === "browse" && (
            <input
              type="search"
              className="explorer-search"
              aria-label="Buscar por lugar o ID USGS"
              placeholder="Buscar por lugar (ej. Perú, México, Chile) o ID…"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setBrowsePage(0);
              }}
            />
          )}

          <div className={listMode === "browse" ? "explorer-scroll" : ""}>
            <ul className="top-events-list">
              {(listMode === "top5" ? summary.topEvents : visibleBrowseEvents).map((ev) => (
                <li key={ev.id}>
                  <button
                    type="button"
                    className={`top-event-btn ${selectedEvent?.id === ev.id ? "active" : ""}`}
                    aria-pressed={selectedEvent?.id === ev.id}
                    onClick={() => handleOpenEvent(ev.id)}
                  >
                    <span className="top-event-mag mono">M {ev.mag.toFixed(1)}</span>
                    <span className="top-event-info">
                      <span className="top-event-place">{formatPlace(ev.place ?? ev.id)}</span>
                      <span className="top-event-meta mono">
                        {ev.timeUtc.slice(0, 10)} · {ev.depthKm.toFixed(0)} km
                      </span>
                    </span>
                  </button>
                </li>
              ))}
              {listMode === "browse" && visibleBrowseEvents.length === 0 && (
                <li className="top-event-meta">Sin coincidencias para «{searchQuery}».</li>
              )}
            </ul>
          </div>

          {listMode === "browse" && browsePageCount > 1 && (
            <div className="explorer-pager">
              <button
                type="button"
                className="chip-btn explorer-tab-btn"
                disabled={safeBrowsePage === 0}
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
        </section>
      )}

      {/* Resumen analítico y gráficos debajo del pliegue para preservar la prioridad visual del mapa */}
      {summary.count > 0 && (
        <>
          <section className="kpi-grid obs-kpis" aria-label="Indicadores de la selección actual">
            <div className="kpi-card">
              <div className="kpi-label">Eventos visibles</div>
              <div className="kpi-value mono">{summary.count.toLocaleString("es-ES")}</div>
              <div className="kpi-sub">de {bundle.events.length.toLocaleString("es-ES")} en catálogo</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Magnitud máxima</div>
              <div className="kpi-value mono">
                {summary.stats ? `M ${summary.stats.maxMagnitude.toFixed(1)}` : "—"}
              </div>
              <div className="kpi-sub">
                {summary.topEvents[0]?.place ?? "Sin eventos en el rango"}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Profundidad media</div>
              <div className="kpi-value mono">
                {summary.stats ? `${summary.stats.meanDepthKm.toFixed(1)} km` : "—"}
              </div>
              <div className="kpi-sub">Rango observado: 0 – 700 km</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Sismos fuertes (M ≥ 6.0)</div>
              <div className="kpi-value mono">
                {filteredEvents.filter((ev) => ev.mag >= 6.0).length.toLocaleString("es-ES")}
              </div>
              <div className="kpi-sub">Umbral histórico destacado</div>
            </div>
          </section>

          <section className="panel narrative-panel" aria-label="Hallazgos calculados sobre la selección">
            <div className="panel-header">
              <div>
                <h3 className="panel-title">Lectura periodística de la selección actual</h3>
                <p className="panel-subtitle">
                  Hallazgos calculados a partir de {summary.count.toLocaleString("es-ES")} sismos registrados
                </p>
              </div>
              <span className="method-badge">Sismos registrados durante el periodo seleccionado</span>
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
                      onClick={() => handleOpenEvent(finding.linkedEventId!)}
                    >
                      Ubicar en el mapa
                    </button>
                  )}
                </article>
              ))}
            </div>

            <p className="narrative-footnote">
              <strong>Nota metodológica:</strong> la consulta delimita una ventana geográfica rectangular y usa
              geometrías de Natural Earth 50m para filtrar países y proximidad costera (≤ 200 km); no representa límites
              marítimos jurisdiccionales ni constituye predicción sísmica.
            </p>
          </section>

          <Suspense fallback={<div className="panel">Cargando gráficos estadísticos…</div>}>
            <ObservatoryCharts aggregates={summary.aggregates} />
          </Suspense>
        </>
      )}
    </div>
  );
}
