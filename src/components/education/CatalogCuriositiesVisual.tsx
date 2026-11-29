import { useId, useMemo, useState } from "react";
import type { SeismicEvent } from "../../types/app";
import {
  computeMonthlyHistogram,
  findCatalogExtremes,
  type MonthlyHistogramBucket,
} from "../../domain/education";

interface CatalogCuriositiesVisualProps {
  readonly events: readonly SeismicEvent[];
}

type CatalogScope = "all" | "2025" | "2026";

export default function CatalogCuriositiesVisual({ events }: CatalogCuriositiesVisualProps) {
  const headingId = useId();
  const [scope, setScope] = useState<CatalogScope>("all");

  const scopedEvents = useMemo(() => {
    if (scope === "2025") return events.filter((e) => e.timeUtc.startsWith("2025-"));
    if (scope === "2026") return events.filter((e) => e.timeUtc.startsWith("2026-"));
    return events;
  }, [events, scope]);

  const histogram = useMemo(() => computeMonthlyHistogram(scopedEvents), [scopedEvents]);
  const extremes = useMemo(() => findCatalogExtremes(scopedEvents), [scopedEvents]);

  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);

  const activeBucket: MonthlyHistogramBucket | null = useMemo(() => {
    if (histogram.length === 0) return null;
    if (selectedMonth) {
      const matched = histogram.find((b) => b.yearMonth === selectedMonth);
      if (matched) return matched;
    }
    return [...histogram].sort((a, b) => b.count - a.count)[0];
  }, [histogram, selectedMonth]);

  const maxCount = useMemo(
    () => Math.max(1, ...histogram.map((b) => b.count)),
    [histogram],
  );

  const periodDescription =
    scope === "all"
      ? "Catálogo completo 2025–2026 (2025-01-01 a 2026-11-26 UTC)"
      : scope === "2025"
        ? "Año oficial completo 2025 (2025-01-01 a 2025-12-31 UTC)"
        : "Año 2026 parcial (2026-01-01 hasta 2026-11-26 UTC)";

  return (
    <section id="exp-catalogo" className="panel edu-story-card" aria-labelledby={headingId}>
      <div className="edu-card-header">
        <div>
          <span className="edu-question-tag">Descubrimiento 4 · Ritmo del catálogo real</span>
          <h3 id={headingId} className="edu-card-title">
            ¿La Tierra tiembla al mismo ritmo todos los meses?
          </h3>
          <p className="edu-card-lead">
            Explora la distribución mensual observada en el catálogo USGS ComCat (M ≥ 4.5). Noviembre de 2026 es un mes incompleto. Haz clic en cualquier mes
            para ver su conteo exacto y el evento máximo de ese período.
          </p>
        </div>

        <div className="edu-preset-strip" role="group" aria-label="Filtrar período de curiosidades del catálogo">
          <button
            type="button"
            className={`chip-btn ${scope === "all" ? "active" : ""}`}
            aria-pressed={scope === "all"}
            onClick={() => setScope("all")}
          >
            2025–2026 ({events.length.toLocaleString("es-ES")})
          </button>
          <button
            type="button"
            className={`chip-btn ${scope === "2025" ? "active" : ""}`}
            aria-pressed={scope === "2025"}
            onClick={() => setScope("2025")}
          >
            Año 2025 ({events.filter((e) => e.timeUtc.startsWith("2025-")).length.toLocaleString("es-ES")})
          </button>
          <button
            type="button"
            className={`chip-btn ${scope === "2026" ? "active" : ""}`}
            aria-pressed={scope === "2026"}
            onClick={() => setScope("2026")}
          >
            2026 parcial ({events.filter((e) => e.timeUtc.startsWith("2026-")).length.toLocaleString("es-ES")})
          </button>
        </div>
      </div>

      {/* Tarjetas de pulso derivadas en tiempo real */}
      {extremes && (
        <div className="catalog-pulse-kpis">
          <div className="pulse-kpi-box">
            <span className="kpi-label">Ritmo promedio observado</span>
            <strong className="mono pulse-kpi-val">{extremes.eventsPerWeek.toFixed(1)} sismos / semana</strong>
            <span className="pulse-kpi-sub">{scopedEvents.length.toLocaleString("es-ES")} eventos M ≥ 4.5</span>
          </div>
          <div className="pulse-kpi-box">
            <span className="kpi-label">Mayor magnitud registrada</span>
            <strong className="mono pulse-kpi-val">M {extremes.strongest.mag.toFixed(1)}</strong>
            <span className="pulse-kpi-sub">{extremes.strongest.place ?? extremes.strongest.id}</span>
          </div>
          <div className="pulse-kpi-box">
            <span className="kpi-label">Mayor profundidad registrada</span>
            <strong className="mono pulse-kpi-val">{extremes.deepest.depthKm.toFixed(1)} km</strong>
            <span className="pulse-kpi-sub">{extremes.deepest.place ?? extremes.deepest.id}</span>
          </div>
        </div>
      )}

      {/* Histograma mensual interactivo */}
      <div className="monthly-hist-wrap">
        <div className="monthly-hist-bars" role="list" aria-label="Sismos por mes en USGS ComCat">
          {histogram.map((bucket) => {
            const pct = Math.max(8, Math.round((bucket.count / maxCount) * 100));
            const isSelected = activeBucket?.yearMonth === bucket.yearMonth;
            return (
              <div key={bucket.yearMonth} className="monthly-bar-col" role="listitem">
                <button
                  type="button"
                  className={`monthly-bar-btn ${isSelected ? "is-selected" : ""}`}
                  aria-pressed={isSelected}
                  aria-label={`${bucket.labelShort}: ${bucket.count} sismos, máximo M ${bucket.maxMag.toFixed(1)}`}
                  onClick={() => setSelectedMonth(bucket.yearMonth)}
                >
                  <span className="monthly-bar-count mono">{bucket.count}</span>
                  <span className="monthly-bar-fill" style={{ height: `${pct}%` }} />
                </button>
                <span className="monthly-bar-label mono">{bucket.labelShort}</span>
              </div>
            );
          })}
        </div>

        {activeBucket && (
          <div className="monthly-detail-strip" role="status" data-testid="monthly-detail-strip">
            <div>
              <strong className="mono">{activeBucket.yearMonth}</strong> ·{" "}
              <span className="mono">{activeBucket.count.toLocaleString("es-ES")} sismos M ≥ 4.5</span>
            </div>
            <div>
              Evento mayor del mes:{" "}
              <strong>
                M {activeBucket.maxMag.toFixed(1)} ·{" "}
                {activeBucket.strongestEvent.place ?? activeBucket.strongestEvent.id}
              </strong>{" "}
              <span className="mono">({activeBucket.strongestEvent.timeUtc.slice(0, 10)})</span>
            </div>
          </div>
        )}
      </div>

      <p className="edu-caveat-inline">
        <strong>Alcance:</strong> {periodDescription} · Ventana geográfica regional USGS (M ≥ 4.5). Los conteos
        mensuales describen exclusivamente actividad histórica observada y no constituyen predicción ni pronóstico de
        futuros terremotos.
      </p>
    </section>
  );
}
