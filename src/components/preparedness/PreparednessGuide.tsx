import { useId, useState } from "react";

type ContextFilter = "all" | "interiors" | "exteriors" | "coast";

function PhaseIllustration({ phase }: { readonly phase: "before" | "during" | "after" }) {
  return (
    <svg viewBox="0 0 260 112" className="prep-scene-svg" aria-hidden="true">
      <rect x="0" y="0" width="260" height="112" rx="12" fill="#fff8f5" />
      {phase === "before" && (
        <g>
          {/* Casa con columna segura y mochila lista */}
          <path d="M26 52 L80 20 L134 52 V96 H26 Z" fill="#ffe8de" stroke="#101b2d" strokeWidth="2" strokeLinejoin="round" />
          <rect x="44" y="54" width="14" height="42" rx="2" fill="#101b2d" />
          <circle cx="51" cy="65" r="5.5" fill="#0f766e" />
          <text x="51" y="68.5" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="800">
            S
          </text>
          <rect x="74" y="56" width="24" height="22" rx="3" fill="#ffffff" stroke="#ff706f" strokeWidth="1.6" />
          {/* Señal zona segura externa + mochila */}
          <circle cx="176" cy="50" r="22" fill="#e6f6f4" stroke="#0f766e" strokeWidth="2" />
          <text x="176" y="55" textAnchor="middle" fill="#0f766e" fontSize="18" fontWeight="800">
            S
          </text>
          <rect x="212" y="44" width="28" height="36" rx="7" fill="#b9114a" />
          <path d="M220 44 V38 H232 V44" fill="none" stroke="#101b2d" strokeWidth="2.2" />
          <rect x="217" y="56" width="18" height="8" rx="2" fill="#ffc4a3" />
        </g>
      )}

      {phase === "during" && (
        <g>
          {/* Persona protegida bajo una mesa firme */}
          <path d="M18 58 H94 M24 58 V94 M88 58 V94" fill="none" stroke="#101b2d" strokeWidth="4" />
          <circle cx="53" cy="72" r="7" fill="#ff706f" />
          <path d="M43 94 Q44 80 55 80 Q66 80 70 94" fill="#b9114a" stroke="#101b2d" strokeWidth="2" />
          <text x="56" y="29" textAnchor="middle" fill="#0f766e" fontSize="6" fontWeight="800">
            Agáchate, cúbrete y sujétate
          </text>
          <rect x="108" y="28" width="44" height="36" rx="4" fill="#dbeafe" stroke="#475569" strokeWidth="1.8" />
          <line x1="108" y1="28" x2="152" y2="64" stroke="#b91c1c" strokeWidth="2.4" />
          <line x1="152" y1="28" x2="108" y2="64" stroke="#b91c1c" strokeWidth="2.4" />
          <text x="130" y="78" textAnchor="middle" fill="#991b1b" fontSize="9.5" fontWeight="700">
            Lejos de vidrios
          </text>
          {/* Mensaje SMS / 119 recomendado */}
          <rect x="176" y="30" width="66" height="38" rx="9" fill="#101b2d" />
          <circle cx="195" cy="49" r="3" fill="#ffc4a3" />
          <circle cx="209" cy="49" r="3" fill="#ffc4a3" />
          <circle cx="223" cy="49" r="3" fill="#ffc4a3" />
          <text x="209" y="82" textAnchor="middle" fill="#101b2d" fontSize="9.5" fontWeight="700">
            Mensajes de texto
          </text>
        </g>
      )}

      {phase === "after" && (
        <g>
          {/* Ola costera y flecha hacia colina/altura + llave de gas + emergencia */}
          <path d="M16 86 Q36 66 56 82 T96 84" fill="none" stroke="#0284c7" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M110 92 L156 36 L204 92 Z" fill="#ffe8de" stroke="#0f766e" strokeWidth="2" />
          <path d="M98 62 L134 38" stroke="#0f766e" strokeWidth="2.6" strokeLinecap="round" />
          <polygon points="134,38 124,39 129,47" fill="#0f766e" />
          <text x="156" y="78" textAnchor="middle" fill="#0f766e" fontSize="9.5" fontWeight="800">
            Zona alta
          </text>
          {/* Botiquín y revisión de fugas */}
          <rect x="204" y="42" width="38" height="30" rx="6" fill="#ffffff" stroke="#b9114a" strokeWidth="2" />
          <path d="M223 49 V65 M215 57 H231" stroke="#b9114a" strokeWidth="2.8" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}

export default function PreparednessGuide() {
  const headingId = useId();
  const [contextFilter, setContextFilter] = useState<ContextFilter>("all");

  const showContext = (tag: Exclude<ContextFilter, "all">) =>
    contextFilter === "all" || contextFilter === tag;

  return (
    <section id="prep-guia" className="panel edu-story-card" aria-labelledby={headingId}>
      <div className="edu-card-header">
        <div>
          <span className="edu-question-tag">Guía ciudadana · Fuentes internacionales y locales</span>
          <h3 id={headingId} className="edu-card-title">
            Guía de preparación sísmica: Antes · Durante · Después
          </h3>
          <p className="edu-card-lead">
            Recomendaciones generales de IFRC y USGS y preparación comunitaria de UNESCO-IOC. Adapta tu plan a las indicaciones de las autoridades de tu país. INDECI, IGP y DHN son referencias específicas del Perú.
          </p>
        </div>

        <div className="edu-preset-strip" role="group" aria-label="Filtrar recomendaciones por entorno">
          <button
            type="button"
            className={`chip-btn ${contextFilter === "all" ? "active" : ""}`}
            aria-pressed={contextFilter === "all"}
            onClick={() => setContextFilter("all")}
          >
            Todos los entornos
          </button>
          <button
            type="button"
            className={`chip-btn ${contextFilter === "interiors" ? "active" : ""}`}
            aria-pressed={contextFilter === "interiors"}
            onClick={() => setContextFilter("interiors")}
          >
            Interiores
          </button>
          <button
            type="button"
            className={`chip-btn ${contextFilter === "exteriors" ? "active" : ""}`}
            aria-pressed={contextFilter === "exteriors"}
            onClick={() => setContextFilter("exteriors")}
          >
            Exteriores
          </button>
          <button
            type="button"
            className={`chip-btn ${contextFilter === "coast" ? "active" : ""}`}
            aria-pressed={contextFilter === "coast"}
            onClick={() => setContextFilter("coast")}
          >
            Zona costera
          </button>
        </div>
      </div>

      <div className="prep-three-grid">
        {/* 1. ANTES */}
        <article id="prep-antes" className="prep-phase-card phase-before" aria-labelledby="prep-before-h">
          <figure className="editorial-photo prep-photo"><img src={`${import.meta.env.BASE_URL}editorial/mochila.webp`} loading="lazy" alt="Mochila y suministros de emergencia, incluidos agua, radio y linterna" /><figcaption>Ejemplo de suministros · Cruz Roja / FEMA · <a href="https://commons.wikimedia.org/wiki/File:FEMA_-_37174_-_Emergency_Preparedness_%22ready_to_go%22_kit..jpg">Fuente</a></figcaption></figure>
          <div className="prep-phase-badge">1 · Antes del sismo</div>
          <h4 id="prep-before-h">Prepara tu espacio y tu plan</h4>
          <ul className="prep-action-list">
            {showContext("interiors") && (
              <li>
                <strong>Interiores:</strong> ubica lugares seguros lejos de ventanas y asegura los muebles altos.
              </li>
            )}
            {showContext("exteriors") && (
              <li>
                <strong>Exteriores:</strong> acuerda un punto de reunión despejado y practica el plan familiar.
              </li>
            )}
            {showContext("coast") && (
              <li>
                <strong>Zona costera:</strong> identifica las rutas señalizadas hacia zonas altas.
              </li>
            )}
            <li>
              <strong>Plan familiar:</strong> ten lista la mochila de emergencia en un punto visible, de acuerdo con las recomendaciones de tu localidad.
            </li>
          </ul>
          <details className="prep-extra-details">
            <summary>Detalles adicionales (Antes)</summary>
            <p>
              Revisa periódicamente la fecha de vencimiento de alimentos y medicamentos, y mantén copias de documentos y
              llaves duplicadas accesibles.
            </p>
          </details>
        </article>

        {/* 2. DURANTE */}
        <article id="prep-durante" className="prep-phase-card phase-during" aria-labelledby="prep-during-h">
          <figure className="editorial-photo prep-photo"><img src={`${import.meta.env.BASE_URL}editorial/simulacro.webp`} loading="lazy" alt="Participante de un simulacro sísmico protegida bajo un escritorio" /><figcaption>Simulacro Great ShakeOut, 2019 · Oregon DOT · <a href="https://commons.wikimedia.org/wiki/File:Drop_cover_and_hold_(48914621658).jpg">CC BY 2.0, recortada y optimizada</a></figcaption></figure>
          <div className="prep-phase-badge">2 · Durante el sismo</div>
          <h4 id="prep-during-h">Protégete con calma donde estés</h4>
          <ul className="prep-action-list">
            <li>
              <strong>Mantén la calma:</strong> mantén la calma y sigue tu plan.
            </li>
            {showContext("interiors") && (
              <li>
                <strong>Interiores:</strong> aléjate de ventanas, vidrios y objetos que puedan caer; agáchate, cúbrete bajo una mesa firme y sujétate hasta que termine la sacudida. Si no hay mesa, protege cabeza y cuello junto a una pared interior, lejos de ventanas. Sigue las instrucciones locales y <strong>no uses ascensores</strong>.
              </li>
            )}
            {showContext("exteriors") && (
              <li>
                <strong>Exteriores:</strong> ve a un espacio abierto, lejos de edificios, postes y cables.
              </li>
            )}
            <li>
              <strong>Comunicación:</strong> evita llamadas telefónicas para no saturar las redes; prioriza mensajes de
              texto (SMS).
            </li>
          </ul>
          <details className="prep-extra-details">
            <summary>Detalles adicionales (Durante)</summary>
            <p>
              Ayuda a niños, adultos mayores y personas con discapacidad a ubicarse en un espacio protegido sin bloquear
              pasadizos de evacuación.
            </p>
          </details>
        </article>

        {/* 3. DESPUÉS */}
        <article id="prep-despues" className="prep-phase-card phase-after" aria-labelledby="prep-after-h">
          <PhaseIllustration phase="after" />
          <div className="prep-phase-badge">3 · Después del sismo</div>
          <h4 id="prep-after-h">Evalúa daños, réplicas y costa</h4>
          <ul className="prep-action-list">
            {showContext("interiors") && (
              <li>
                <strong>Interiores:</strong> revisa posibles fugas de gas o chispas eléctricas antes de encender luces;
                evacúa por escaleras si la vivienda presenta daños estructurales.
              </li>
            )}
            {showContext("coast") && (
              <li>
                <strong>Zona costera:</strong> si estás cerca del mar y sentiste un sismo fuerte (que dificulte
                mantenerte en pie) o prolongado, <strong>aléjate hacia zonas altas</strong> (evacúa de inmediato o
                busca evacuación vertical si no es posible) sin esperar alerta oficial, y no regreses hasta que las
                autoridades competentes de tu país indiquen que es seguro. En Perú, consulta a la DHN e INDECI.
              </li>
            )}
            {showContext("exteriors") && (
              <li>
                <strong>Exteriores:</strong> permanece atento a posibles réplicas y mantente alejado de construcciones
                agrietadas o cables caídos.
              </li>
            )}
            <li>
              <strong>Emergencias y fuentes:</strong> auxilia a heridos y atiende únicamente información oficial.
            </li>
          </ul>
          <details className="prep-extra-details">
            <summary>Detalles adicionales (Después)</summary>
            <p>
              Solo llama a servicios de emergencia en situaciones reales para mantener libres las líneas de socorro y
              rescate.
            </p>
          </details>
        </article>
      </div>

      {/* Teléfonos oficiales claramente etiquetados por país + exención explícita */}
      <div className="prep-official-box">
        <details className="prep-phones-strip">
          <summary className="prep-country-tag">Recursos locales — Perú</summary>
          <p>Los números de emergencia y protocolos oficiales varían según el país.</p>
          <div className="mono"><strong>Bomberos 116</strong></div>
          <div className="mono"><strong>SAMU 106</strong></div>
          <div className="mono"><strong>Policía Nacional 105</strong></div>
          <div className="mono"><strong>Mensajería de voz 119</strong></div>
          <div className="mono"><strong>Cruz Roja (01) 2660481</strong></div>
        </details>

        <p>Referencias internacionales: <a href="https://www.ifrc.org/es/document/terremotos-mensajes-clave" target="_blank" rel="noreferrer noopener">IFRC · Terremotos</a> · <a href="https://tsunami.ioc.unesco.org/en/tsunami-ready" target="_blank" rel="noreferrer noopener">UNESCO-IOC · Tsunami Ready</a> · <a href="https://www.usgs.gov/faqs/what-should-i-do-during-earthquake" target="_blank" rel="noreferrer noopener">USGS · Durante un terremoto</a>. En Perú, consulta también a la <a href="https://www.dhn.mil.pe/" target="_blank" rel="noreferrer noopener">DHN</a>.</p>
        <p className="edu-caveat-inline">
          <strong>Aviso institucional importante:</strong> Clúster Sur es una plataforma educativa e informativa basada
          en datos históricos; <strong>no es una autoridad oficial de emergencias</strong>, no reemplaza a INDECI ni al
          IGP y <strong>no emite alertas tempranas ni predicciones sísmicas</strong>. Consulta siempre:{" "}
          <a
            href="https://www.gob.pe/1053-instituto-nacional-de-defensa-civil-que-hacer-en-caso-de-sismo"
            target="_blank"
            rel="noreferrer noopener"
          >
            INDECI (gob.pe/1053) ↗
          </a>{" "}
          e{" "}
          <a href="https://censis.igp.gob.pe/" target="_blank" rel="noreferrer noopener">
            IGP CENSIS ↗
          </a>
          .
        </p>
      </div>
    </section>
  );
}
