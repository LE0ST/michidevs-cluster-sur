import { useId, useMemo, useState } from "react";
import type { SeismicEvent } from "../../types/app";
import { classifyDepth } from "../../domain/canonical";
import { computeDepthBandBreakdown, findCatalogExtremes } from "../../domain/education";

interface DepthExplorerProps {
  readonly events: readonly SeismicEvent[];
}

function depthToSvgY(depthKm: number): number {
  // Escala vertical por tramos no lineal para mantener legibles Everest (8.85 km), Marianas (10.98 km) y 0–700 km.
  const d = Math.max(0, Math.min(700, depthKm));
  if (d <= 70) {
    return 94 + (d / 70) * 68; // 94..162
  }
  if (d <= 300) {
    return 162 + ((d - 70) / 230) * 76; // 162..238
  }
  return 238 + ((d - 300) / 400) * 86; // 238..324
}

const BAND_UI = {
  shallow: {
    label: "Superficial (< 70 km)",
    color: "#d95f02",
    softBg: "#fff2e8",
    note: "Ocurre en la parte superior de la corteza; la energía recorre menos distancia hasta la superficie.",
  },
  intermediate: {
    label: "Intermedia (70–300 km)",
    color: "#2563eb",
    softBg: "#eff6ff",
    note: "Típica de la litósfera oceánica que desciende bajo el continente en zonas de subducción.",
  },
  deep: {
    label: "Profunda (≥ 300 km)",
    color: "#6d28d9",
    softBg: "#f3e8ff",
    note: "Sucede en lo hondo del manto; suele atenuarse más antes de alcanzar la superficie aunque se sienta lejos.",
  },
} as const;

export default function DepthExplorer({ events }: DepthExplorerProps) {
  const headingId = useId();
  const extremes = useMemo(() => findCatalogExtremes(events), [events]);
  const bands = useMemo(() => computeDepthBandBreakdown(events), [events]);

  const sampleEvents = useMemo(() => {
    const shallow = bands.find((b) => b.bin === "shallow")?.strongestEvent ?? null;
    const intermediate = bands.find((b) => b.bin === "intermediate")?.strongestEvent ?? null;
    const deepest = extremes?.deepest ?? null;
    return [
      shallow ? { key: "shallow", label: `Superficial fuerte (${shallow.depthKm.toFixed(1)} km)`, ev: shallow } : null,
      intermediate
        ? { key: "intermediate", label: `Intermedio fuerte (${intermediate.depthKm.toFixed(1)} km)`, ev: intermediate }
        : null,
      deepest ? { key: "deepest", label: `Más profundo (${deepest.depthKm.toFixed(1)} km)`, ev: deepest } : null,
    ].filter((item): item is NonNullable<typeof item> => item !== null);
  }, [bands, extremes]);

  const [depthKm, setDepthKm] = useState<number>(35);
  const [activeEventLabel, setActiveEventLabel] = useState<string | null>(null);

  const activeBin = classifyDepth(depthKm);
  const ui = BAND_UI[activeBin];
  const hypocenterY = depthToSvgY(depthKm);
  const everestRatio = depthKm / 8.849;
  const marianaRatio = depthKm / 10.984;

  const handleSelectDepthEvent = (ev: SeismicEvent) => {
    setDepthKm(Number(ev.depthKm.toFixed(1)));
    setActiveEventLabel(`M ${ev.mag.toFixed(1)} · ${ev.place ?? ev.id} (${ev.timeUtc.slice(0, 10)})`);
  };

  return (
    <section id="exp-profundidad" className="panel edu-story-card" aria-labelledby={headingId}>
      <div className="edu-card-header">
        <div>
          <span className="edu-question-tag">Descubrimiento 2 · Escala vertical</span>
          <h3 id={headingId} className="edu-card-title">
            ¿Qué tan hondo ocurre un sismo comparado con el Everest o el océano?
          </h3>
          <p className="edu-card-lead">
            Desliza la profundidad del hipocentro entre la superficie y los 700 km o explora el récord real del catálogo.
          </p>
        </div>

        {extremes && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => handleSelectDepthEvent(extremes.deepest)}
          >
            Descubre el terremoto más profundo ({extremes.deepest.depthKm.toFixed(1)} km)
          </button>
        )}
      </div>

      <div className="depth-explorer-grid">
        {/* SVG corte vertical esquemático */}
        <div className="depth-crosssection-wrap">
          <svg
            viewBox="0 0 460 356"
            className="depth-crosssection-svg"
            role="img"
            aria-label={`Corte vertical esquemático: hipocentro a ${depthKm.toFixed(1)} km, banda ${ui.label}, con Monte Everest (8.85 km) y Fosa de las Marianas (10.98 km) como referencias`}
          >
            {/* Cielo cálido y silueta Everest */}
            <rect x="0" y="0" width="460" height="94" fill="#fff8f5" />
            <polygon points="48,94 96,42 144,94" fill="#e2d4cc" stroke="#947e73" strokeWidth="1.5" />
            <polygon points="82,58 96,42 110,58 102,55 96,60 90,55" fill="#ffffff" />
            <text x="96" y="34" textAnchor="middle" fill="#101b2d" fontSize="10.5" fontWeight="700">
              Everest (+8.85 km)
            </text>

            {/* Océano y Fosa de las Marianas (esquemática) */}
            <path d="M235 94 L460 94 L460 118 L340 118 L314 146 L288 118 L235 118 Z" fill="#bae6fd" opacity="0.85" />
            <line x1="235" y1="94" x2="460" y2="94" stroke="#0284c7" strokeWidth="1.5" />
            <text x="316" y="138" textAnchor="middle" fill="#0c4a6e" fontSize="10" fontWeight="700">
              Fosa Marianas (~11 km)
            </text>

            {/* Superficie 0 km */}
            <line x1="0" y1="94" x2="460" y2="94" stroke="#101b2d" strokeWidth="2" />
            <text x="12" y="88" fill="#101b2d" fontSize="10.5" fontWeight="700">
              Superficie terrestre (0 km)
            </text>

            {/* Bandas geológicas de profundidad */}
            <rect x="0" y="94" width="460" height="68" fill="#ffedd5" opacity="0.58" />
            <rect x="0" y="162" width="460" height="76" fill="#dbeafe" opacity="0.55" />
            <rect x="0" y="238" width="460" height="86" fill="#ede9fe" opacity="0.58" />
            <rect x="0" y="324" width="460" height="32" fill="#f8fafc" />

            {/* Límites de clasificación oficiales */}
            <line x1="0" y1="162" x2="460" y2="162" stroke="#d95f02" strokeDasharray="5 4" strokeWidth="1.3" />
            <text x="448" y="156" textAnchor="end" fill="#9a3b00" fontSize="10.5" fontWeight="700">
              70 km · Límite superficial / intermedio
            </text>

            <line x1="0" y1="238" x2="460" y2="238" stroke="#2563eb" strokeDasharray="5 4" strokeWidth="1.3" />
            <text x="448" y="232" textAnchor="end" fill="#1d4ed8" fontSize="10.5" fontWeight="700">
              300 km · Límite intermedio / profundo
            </text>

            <line x1="0" y1="324" x2="460" y2="324" stroke="#6d28d9" strokeDasharray="3 3" strokeWidth="1" />
            <text x="448" y="343" textAnchor="end" fill="#5b21b6" fontSize="10.5" fontWeight="700">
              700 km · Base de referencia
            </text>

            {/* Hipocentro reactivo con ondas */}
            <line x1="176" y1="94" x2="176" y2={hypocenterY} stroke="#101b2d" strokeDasharray="3 3" strokeWidth="1.2" />
            <circle cx="176" cy={hypocenterY} r="20" fill={ui.color} opacity="0.16" />
            <circle cx="176" cy={hypocenterY} r="12" fill={ui.color} opacity="0.28" />
            <circle cx="176" cy={hypocenterY} r="6.5" fill={ui.color} stroke="#ffffff" strokeWidth="2.2" />

            <rect
              x="194"
              y={Math.min(314, Math.max(100, hypocenterY - 12))}
              width="138"
              height="24"
              rx="6"
              fill="#101b2d"
            />
            <text
              x="263"
              y={Math.min(314, Math.max(100, hypocenterY - 12)) + 16}
              textAnchor="middle"
              fill="#ffffff"
              fontSize="11.5"
              fontWeight="700"
            >
              Hipocentro: {depthKm.toFixed(1)} km
            </text>
          </svg>
          <p className="edu-visual-note">
            <strong>Escala vertical no lineal (ilustración esquemática):</strong> amplía los primeros 70 km para visualizar
            al Monte Everest (8.85 km) y la Fosa de las Marianas (~11 km) junto a sismos de hasta 700 km.
          </p>
        </div>

        {/* Controles y lectura en vivo */}
        <div className="depth-controls-panel">
          <div className="edu-control-box">
            <div className="edu-control-top">
              <label htmlFor="depth-explorer-slider" className="edu-slider-label">
                Profundidad simulada
              </label>
              <strong className="mono edu-mag-readout" style={{ color: ui.color }}>
                {depthKm.toFixed(1)} km
              </strong>
            </div>
            <input
              id="depth-explorer-slider"
              type="range"
              min={0}
              max={700}
              step={1}
              value={depthKm}
              aria-label="Profundidad focal en kilómetros"
              onChange={(e) => {
                setDepthKm(Number(e.target.value));
                setActiveEventLabel(null);
              }}
            />
            <div className="edu-preset-strip">
              {sampleEvents.map((sample) => (
                <button
                  key={sample.key}
                  type="button"
                  className="chip-btn"
                  onClick={() => handleSelectDepthEvent(sample.ev)}
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>

          <div className="depth-live-readout" style={{ borderLeftColor: ui.color, background: ui.softBg }}>
            <span className="depth-pill-inline" style={{ color: ui.color }}>
              {ui.label}
            </span>
            {activeEventLabel && <p className="mono depth-selected-event">{activeEventLabel}</p>}
            <p className="depth-live-note">{ui.note}</p>
            <div className="depth-ratios-row mono">
              <span>≈ {everestRatio.toFixed(1)}× altura Everest</span>
              <span>≈ {marianaRatio.toFixed(1)}× Fosa Marianas</span>
            </div>
            <p className="edu-caveat-inline">
              La profundidad por sí sola no determina peligro ni daño en superficie: influyen también la magnitud, la
              distancia y el tipo de suelo.
            </p>
          </div>
        </div>
      </div>

      <details className="edu-methodology-details">
        <summary>Desglose real por bandas de profundidad en el catálogo ({events.length.toLocaleString("es-ES")} eventos)</summary>
        <div className="edu-methodology-body">
          <div className="depth-bands-mini-grid">
            {bands.map((b) => (
              <div key={b.bin} className="depth-band-stat-box">
                <strong style={{ color: BAND_UI[b.bin].color }}>
                  {b.label} ({b.rangeLabel})
                </strong>
                <div className="mono">
                  {b.count.toLocaleString("es-ES")} eventos ({b.percentage.toFixed(1)}%)
                </div>
                <div className="edu-sources-line mono">
                  Rango observado:{" "}
                  {b.minDepthKm !== null && b.maxDepthKm !== null
                    ? `${b.minDepthKm.toFixed(1)} – ${b.maxDepthKm.toFixed(1)} km`
                    : "—"}
                </div>
              </div>
            ))}
          </div>
          <p className="edu-sources-line">
            Límites de profundidad estándar aplicados consistentemente con{" "}
            <span className="mono">classifyDepth()</span> sobre el catálogo{" "}
            <span className="mono">USGS ComCat 2025–2026</span>.
          </p>
        </div>
      </details>
    </section>
  );
}
