import { useId, useState } from "react";

type ViewMode = "sector" | "nature";

interface SectorEntry {
  readonly id: string;
  readonly name: string;
  readonly pctLabel: string;
  readonly pctWidth: number;
  readonly totalSoles: string;
  readonly totalMillions: string;
  readonly directSoles: string;
  readonly indirectSoles: string;
  readonly color: string;
  readonly detail: string;
}

// Cuadro 1 oficial del documento Banco Mundial / MEF (p. 12), montos en nuevos soles a diciembre de 2008.
const SECTOR_DATA: readonly SectorEntry[] = [
  {
    id: "social",
    name: "Sector Social (vivienda, educación, salud)",
    pctLabel: "77.06%",
    pctWidth: 77.06,
    totalSoles: "S/. 3,065,308,858",
    totalMillions: "S/. 3,065.3 M",
    directSoles: "S/. 2,813,762,799",
    indirectSoles: "S/. 251,546,059",
    color: "#b9114a",
    detail: "Concentró más de tres cuartas partes de las pérdidas totales por daños en viviendas, aulas y centros de salud.",
  },
  {
    id: "infra",
    name: "Infraestructura (agua, saneamiento, transporte)",
    pctLabel: "9.08%",
    pctWidth: 9.08,
    totalSoles: "S/. 360,996,474",
    totalMillions: "S/. 361.0 M",
    directSoles: "S/. 333,742,265",
    indirectSoles: "S/. 27,254,209",
    color: "#2563eb",
    detail: "Afectaciones en redes de agua potable, alcantarillado, energía y vías de comunicación.",
  },
  {
    id: "emerg",
    name: "Gastos de emergencia",
    pctLabel: "8.42%",
    pctWidth: 8.42,
    totalSoles: "S/. 335,094,042",
    totalMillions: "S/. 335.1 M",
    directSoles: "— (clasificados dentro del total de pérdidas indirectas en Cuadro 1)",
    indirectSoles: "S/. 335,094,042",
    color: "#d95f02",
    detail: "Despliegue inmediato de atención humanitaria, albergues y primera respuesta tras el sismo.",
  },
  {
    id: "interv",
    name: "Gastos de intervención",
    pctLabel: "3.96%",
    pctWidth: 3.96,
    totalSoles: "S/. 157,609,586",
    totalMillions: "S/. 157.6 M",
    directSoles: "— (clasificados dentro del total de pérdidas indirectas en Cuadro 1)",
    indirectSoles: "S/. 157,609,586",
    color: "#6d28d9",
    detail: "Costos operativos e institucionales posteriores para estabilización y rehabilitación temprana.",
  },
  {
    id: "prod",
    name: "Sector Productivo y Medio Ambiente",
    pctLabel: "1.47% + 0.00%",
    pctWidth: 1.48,
    totalSoles: "S/. 58,803,626 (Productivo 58,668,370 + Med. Amb. 135,256)",
    totalMillions: "S/. 58.8 M",
    directSoles: "S/. 39,150,459",
    indirectSoles: "S/. 19,653,167",
    color: "#0f766e",
    detail: "Impacto combinado en agricultura, pesca, comercio/turismo (1.47%) y medio ambiente (S/. 135,256 · 0.00%).",
  },
];

function SectorIcon({ sectorId, color }: { readonly sectorId: string; readonly color: string }) {
  return (
    <svg viewBox="0 0 36 36" width="32" height="32" aria-hidden="true">
      <rect x="2" y="2" width="32" height="32" rx="9" fill="#fff8f5" stroke={color} strokeWidth="1.6" />
      {sectorId === "social" && (
        <path d="M9 18 L18 10 L27 18 V27 H21 V21 H15 V27 H9 Z" fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
      )}
      {sectorId === "infra" && (
        <path d="M8 24 H28 M11 24 V16 M25 24 V16 M9 16 C13 11 23 11 27 16" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
      )}
      {sectorId === "emerg" && (
        <path d="M18 10 V26 M10 18 H26" stroke={color} strokeWidth="2.8" strokeLinecap="round" />
      )}
      {sectorId === "interv" && (
        <path d="M12 24 L24 12 M13 13 H17 V17 M19 23 H23 V19" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {sectorId === "prod" && (
        <path d="M10 24 C10 16 18 11 26 11 C26 19 21 25 13 25 Z" fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
      )}
    </svg>
  );
}

export default function PiscoEconomicStory() {
  const headingId = useId();
  const [viewMode, setViewMode] = useState<ViewMode>("sector");
  const [selectedSectorId, setSelectedSectorId] = useState<string>("social");

  const activeSector = SECTOR_DATA.find((s) => s.id === selectedSectorId) ?? SECTOR_DATA[0];

  return (
    <section id="exp-pisco" className="panel edu-story-card" aria-labelledby={headingId}>
      <div className="edu-card-header">
        <div>
          <span className="edu-question-tag">Descubrimiento 5 · Contexto histórico (Perú)</span>
          <h3 id={headingId} className="edu-card-title">
            Cuando la Tierra transforma una ciudad
          </h3>
          <p className="edu-card-lead">
            Evaluación ex-post documentada por el Banco Mundial y el MEF (Cuadro 1). Un sismo destructivo golpea con
            fuerza hogares, escuelas y hospitales antes que activos meramente industriales.
          </p>
        </div>

        <div className="pisco-hero-total">
          <span className="kpi-label">Pérdida total publicada (Cuadro 1)</span>
          <strong className="mono pisco-total-num" data-testid="pisco-total-estimate">
            ≈ US$ 1.277 millones
          </strong>
          <span>Valor original: S/ 3.978 millones</span>
          <span>Conversión aproximada, nominal y sin ajuste por inflación.</span>
          <span className="mono pisco-total-sub">
            1.24% del PBI (2007) · Directos S/. 3,186.7 M · Indirectos S/. 791.2 M
          </span>
        </div>
      </div>

      <figure className="editorial-photo pisco-photo">
        <img src={`${import.meta.env.BASE_URL}editorial/pisco.webp`} loading="lazy" alt="Una calle de Pisco con edificios derrumbados después del terremoto de 2007" />
        <figcaption>Pisco, Perú · 2007. Foto: Shaun Emery / U.S. Air Force · <a href="https://commons.wikimedia.org/wiki/File:Pisco_after_the_2007_quake.jpg">Fuente</a></figcaption>
      </figure>

      <div className="edu-preset-strip" role="group" aria-label="Cambiar enfoque de clasificación de pérdidas">
        <button
          type="button"
          className={`chip-btn ${viewMode === "sector" ? "active" : ""}`}
          aria-pressed={viewMode === "sector"}
          onClick={() => setViewMode("sector")}
        >
          Por sector (Social vs. Infraestructura)
        </button>
        <button
          type="button"
          className={`chip-btn ${viewMode === "nature" ? "active" : ""}`}
          aria-pressed={viewMode === "nature"}
          onClick={() => setViewMode("nature")}
        >
          Directos (80.1%) vs. Indirectos (19.9%)
        </button>
      </div>

      {viewMode === "sector" ? (
        <div className="pisco-sector-view">
          {/* Barra apilada interactiva */}
          <div className="pisco-stacked-bar" role="group" aria-label="Distribución porcentual por sector">
            {SECTOR_DATA.map((sec) => {
              const isSelected = sec.id === activeSector.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  className={`pisco-bar-seg ${isSelected ? "is-selected" : ""}`}
                  style={{ width: `${Math.max(sec.pctWidth, 4)}%`, backgroundColor: sec.color }}
                  aria-pressed={isSelected}
                  aria-label={`${sec.name}: ${sec.pctLabel}`}
                  onClick={() => setSelectedSectorId(sec.id)}
                >
                  {sec.pctWidth >= 8 ? sec.pctLabel : ""}
                </button>
              );
            })}
          </div>

          <div className="pisco-sector-cards">
            {SECTOR_DATA.map((sec) => {
              const isSelected = sec.id === activeSector.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  className={`pisco-sector-btn ${isSelected ? "is-selected" : ""}`}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedSectorId(sec.id)}
                >
                  <SectorIcon sectorId={sec.id} color={sec.color} />
                  <div className="pisco-sector-btn-body">
                    <div className="pisco-sector-pct mono" style={{ color: sec.color }}>
                      {sec.pctLabel}
                    </div>
                    <div className="pisco-sector-name">{sec.name}</div>
                    <div className="mono pisco-sector-amount">{sec.totalMillions}</div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="pisco-selected-detail" role="status">
            <strong>{activeSector.name}</strong> · <span className="mono">{activeSector.totalSoles}</span>
            <p>{activeSector.detail}</p>
            <div className="pisco-split-line mono">
              <span>Directos: {activeSector.directSoles}</span>
              <span>Indirectos: {activeSector.indirectSoles}</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="pisco-nature-grid">
          <article className="econ-kpi-card">
            <span className="kpi-label">Daños directos totales (activos físicos)</span>
            <strong className="econ-value mono">S/. 3,186.7 M</strong>
            <span className="econ-sub mono">S/. 3,186,655,523 · ~80.11% del total · ~1.00% del PBI</span>
            <p className="econ-detail">
              Destrucción o avería material en viviendas, escuelas, hospitales, redes de agua y activos productivos.
            </p>
          </article>

          <article className="econ-kpi-card">
            <span className="kpi-label">Daños indirectos totales y respuesta</span>
            <strong className="econ-value mono">S/. 791.2 M</strong>
            <span className="econ-sub mono">S/. 791,157,063 · ~19.89% del total · 0.24% del PBI</span>
            <p className="econ-detail">
              Interrupción de flujos productivos/sociales más gastos de emergencia (S/. 335.1 M) e intervención (S/. 157.6 M).
            </p>
          </article>
        </div>
      )}

      <details className="edu-methodology-details">
        <summary>Metodología, moneda nominal y fuente oficial del Banco Mundial</summary>
        <div className="edu-methodology-body">
          <p>
            <strong>Conversión:</strong> S/ 3,977,812,588 ÷ 3.114 = aproximadamente US$ 1.277 millones. Tipo de cambio promedio de diciembre de 2008, 1 USD = 3.114 PEN, <a href="https://estadisticas.bcrp.gob.pe/estadisticas/series/mensuales/resultados/PN01234PM/html/2008-1/2013-12/" target="_blank" rel="noreferrer noopener">BCRP, serie PN01234PM</a>. La conversión es nominal, aproximada y no ajustada por inflación.
          </p>
          <p>
            <strong>Moneda y fecha:</strong> montos nominales en nuevos soles (<span className="mono">S/.</span>)
            calculados a diciembre de 2008 respecto al PBI peruano estimado de <strong>2007</strong> (Banco Mundial &amp;
            MEF Perú, Cuadro 1, p. 12), sin ajuste posterior por inflación.
          </p>
          <p>
            <strong>Discrepancias preservadas de la fuente original:</strong> el total en millones redondeados (
            <span className="mono">3,186.7 + 791.2 = 3,977.9 M</span>) difiere en <span className="mono">S/. 0.1 M</span>{" "}
            por redondeo respecto a <span className="mono">S/. 3,977.8 M</span>. Asimismo, la suma literal en soles
            nominales exactos (<span className="mono">3,186,655,523 + 791,157,063 = 3,977,812,586</span>) difiere en{" "}
            <span className="mono">S/. 2</span> del total publicado (<span className="mono">S/. 3,977,812,588</span>),
            discrepancia propia de la tabla original del Banco Mundial que preservamos sin alterar.
          </p>
          <p>
            <strong>No extrapolación:</strong> esta historia histórica es contextual y no estima ni extrapola pérdidas
            para los eventos del catálogo 2025–2026.{" "}
            <a
              href="https://documents.worldbank.org/curated/en/770641470123157437/pdf/107353-WP-PUBLIC-SPANISH.pdf"
              target="_blank"
              rel="noreferrer noopener"
            >
              Documento oficial del Banco Mundial (PDF) ↗
            </a>
          </p>
        </div>
      </details>
    </section>
  );
}
