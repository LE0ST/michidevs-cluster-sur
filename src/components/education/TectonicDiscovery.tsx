import { useId, useState } from "react";

interface TectonicDiscoveryProps {
  readonly onExploreTectonicsOnMap?: () => void;
}

type FocusZone = "trench" | "slab";

export default function TectonicDiscovery({ onExploreTectonicsOnMap }: TectonicDiscoveryProps) {
  const headingId = useId();
  const [focusZone, setFocusZone] = useState<FocusZone>("trench");

  return (
    <section id="exp-tectonica" className="panel edu-story-card" aria-labelledby={headingId}>
      <div className="edu-card-header">
        <div>
          <span className="edu-question-tag">Descubrimiento 3 · Dinámica regional</span>
          <h3 id={headingId} className="edu-card-title">
            ¿Por qué tiembla tanto el Pacífico?
          </h3>
          <p className="edu-card-lead">
            En la costa occidental de Sudamérica convergen la placa oceánica de Nazca y la placa continental
            Sudamericana, liberando tensión acumulada en distintas profundidades.
          </p>
        </div>

        {onExploreTectonicsOnMap && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={onExploreTectonicsOnMap}
          >
            Ver placas tectónicas en el mapa →
          </button>
        )}
      </div>

      <div className="edu-preset-strip" role="group" aria-label="Explorar zona del perfil de subducción">
        <button
          type="button"
          className={`chip-btn ${focusZone === "trench" ? "active" : ""}`}
          aria-pressed={focusZone === "trench"}
          onClick={() => setFocusZone("trench")}
        >
          1 · Contacto costero y fosa oceánica
        </button>
        <button
          type="button"
          className={`chip-btn ${focusZone === "slab" ? "active" : ""}`}
          aria-pressed={focusZone === "slab"}
          onClick={() => setFocusZone("slab")}
        >
          2 · Descenso de la placa bajo los Andes
        </button>
      </div>

      <figure className="editorial-photo tectonic-reference">
        <img src={`${import.meta.env.BASE_URL}editorial/subduccion.webp`} loading="lazy" alt="Corte científico de una zona de subducción, con una placa que desciende bajo otra" />
        <figcaption>Perfil esquemático de subducción · <a href="https://www.usgs.gov/media/images/subduction-zone-graphic">USGS, dominio público</a></figcaption>
      </figure>

      <div className="tectonic-stage-grid">
        <div className="tectonic-svg-wrap">
          <svg
            viewBox="0 0 540 270"
            className="tectonic-svg"
            role="img"
            aria-label="Ilustración científica esquemática de subducción entre la placa oceánica de Nazca moviéndose hacia la derecha bajo la placa continental Sudamericana y la cordillera de los Andes"
          >
            <defs>
              <linearGradient id="skyWarm" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fff8f5" />
                <stop offset="100%" stopColor="#ffe8de" />
              </linearGradient>
              <linearGradient id="oceanGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#7dd3fc" />
                <stop offset="100%" stopColor="#0284c7" />
              </linearGradient>
              <linearGradient id="nazcaGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#334155" />
                <stop offset="100%" stopColor="#101b2d" />
              </linearGradient>
            </defs>

            {/* Fondo cálido + manto inferior */}
            <rect x="0" y="0" width="540" height="270" fill="url(#skyWarm)" />
            <path d="M0 150 L540 150 L540 270 L0 270 Z" fill="#f7dfd4" />

            {/* Océano Pacífico + Fosa oceánica */}
            <path d="M0 95 L208 95 L186 122 L0 116 Z" fill="url(#oceanGrad)" opacity="0.86" />
            <text x="72" y="87" textAnchor="middle" fill="#0c4a6e" fontSize="11" fontWeight="700">
              OCÉANO PACÍFICO
            </text>
            <text x="188" y="87" textAnchor="middle" fill="#0c4a6e" fontSize="10" fontWeight="700">
              Fosa oceánica
            </text>

            {/* Placa Sudamericana + Cordillera de los Andes */}
            <path
              d="M190 105 L245 96 L282 78 L314 58 L342 82 L374 66 L410 92 L540 94 L540 152 L255 152 Z"
              fill="#e7c6b6"
              stroke="#9b6b58"
              strokeWidth="1.6"
            />
            <polygon points="304,68 314,58 323,68" fill="#ffffff" />
            <polygon points="365,75 374,66 382,75" fill="#ffffff" />
            <text x="418" y="84" textAnchor="middle" fill="#101b2d" fontSize="11" fontWeight="700">
              CONTINENTE (ANDES)
            </text>
            <text x="395" y="128" textAnchor="middle" fill="#475569" fontSize="11" fontWeight="700">
              Placa Sudamericana
            </text>

            {/* Flecha movimiento Sudamericana hacia el oeste */}
            <path d="M474 114 L424 114" stroke="#b9114a" strokeWidth="2.8" strokeLinecap="round" />
            <polygon points="424,114 433,109 433,119" fill="#b9114a" />

            {/* Placa de Nazca en subducción */}
            <path
              d="M0 116 L186 122 Q245 142 325 202 L428 258 L392 268 L288 214 Q218 164 166 154 L0 150 Z"
              fill="url(#nazcaGrad)"
            />
            <text x="92" y="139" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="700">
              Placa de Nazca
            </text>

            {/* Flechas movimiento Nazca */}
            <path d="M24 166 L82 166" stroke="#ffc4a3" strokeWidth="2.8" strokeLinecap="round" />
            <polygon points="82,166 72,161 72,171" fill="#ffc4a3" />
            <path d="M245 178 L286 204" stroke="#ffc4a3" strokeWidth="2.4" strokeLinecap="round" />
            <polygon points="286,204 276,202 281,194" fill="#ffc4a3" />

            {/* Hipocentros esquemáticos a lo largo del plano */}
            <g opacity={focusZone === "trench" ? 1 : 0.35}>
              <circle cx="195" cy="131" r="12" fill="#d95f02" opacity="0.24" />
              <circle cx="195" cy="131" r="5.5" fill="#d95f02" stroke="#ffffff" strokeWidth="1.6" />
              <circle cx="226" cy="149" r="5" fill="#d95f02" stroke="#ffffff" strokeWidth="1.4" />
            </g>

            <g opacity={focusZone === "slab" ? 1 : 0.35}>
              <circle cx="288" cy="186" r="11" fill="#2563eb" opacity="0.24" />
              <circle cx="288" cy="186" r="5.5" fill="#2563eb" stroke="#ffffff" strokeWidth="1.6" />
              <circle cx="352" cy="224" r="11" fill="#6d28d9" opacity="0.24" />
              <circle cx="352" cy="224" r="5.5" fill="#6d28d9" stroke="#ffffff" strokeWidth="1.6" />
            </g>

            <text x="12" y="256" fill="#475569" fontSize="10">
              Esquema conceptual no a escala real · Hasterok et al. (2022) en vista de mapa
            </text>
          </svg>
        </div>

        <div className="tectonic-explanation-box">
          {focusZone === "trench" ? (
            <>
              <span className="depth-pill-inline" style={{ color: "#d95f02" }}>
                Contacto superficial e interfaz costera
              </span>
              <h4>Acumulación y liberación de fricción cerca de la costa</h4>
              <p>
                Cuando la placa de Nazca empuja y se hunde bajo la placa Sudamericana, parte de la energía se acumula por
                fricción en los primeros kilómetros cerca de la fosa marina, originando muchos sismos superficiales
                frente al litoral.
              </p>
            </>
          ) : (
            <>
              <span className="depth-pill-inline" style={{ color: "#6d28d9" }}>
                Sismos intermedios y profundos tierra adentro
              </span>
              <h4>¿Por qué también tiembla lejos de la playa?</h4>
              <p>
                A medida que la litósfera oceánica desciende cientos de kilómetros hacia el manto (zona de
                Wadati–Benioff), las presiones y tensiones internas generan sismos intermedios y profundos bajo los Andes
                y la Amazonía occidental.
              </p>
            </>
          )}

          <p className="edu-caveat-inline">
            <strong>Precisión científica:</strong> la zona de subducción explica el patrón regional principal, pero no
            todos los sismos costeros pertenecen necesariamente a la interfaz entre placas (existen también fallas
            corticales locales).
          </p>
        </div>
      </div>
    </section>
  );
}
