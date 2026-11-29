import type { LoadedCatalogBundle } from "../types/app";
import EnergyComparator from "../components/education/EnergyComparator";
import DepthExplorer from "../components/education/DepthExplorer";
import TectonicDiscovery from "../components/education/TectonicDiscovery";
import CatalogCuriositiesVisual from "../components/education/CatalogCuriositiesVisual";
import PiscoEconomicStory from "../components/education/PiscoEconomicStory";
import PreparednessGuide from "../components/preparedness/PreparednessGuide";
import EmergencyKitChecklist from "../components/preparedness/EmergencyKitChecklist";
import "../styles/understand.css";

interface UnderstandViewProps {
  readonly bundle: LoadedCatalogBundle;
  readonly focusEventId?: string | null;
  readonly sectionMode?: "all" | "curiosos" | "preparate";
  readonly onExploreTectonicsOnMap?: () => void;
  readonly onGoToLab: () => void;
}

export default function UnderstandView({
  bundle,
  focusEventId = null,
  sectionMode = "all",
  onExploreTectonicsOnMap,
  onGoToLab,
}: UnderstandViewProps) {
  const showCuriosos = sectionMode === "all" || sectionMode === "curiosos";
  const showPreparate = sectionMode === "all" || sectionMode === "preparate";

  const scrollToAnchor = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  };

  return (
    <div className="understand-layout">
      {showCuriosos && (
        <>
          <section className="panel edu-hero-banner" aria-label="Introducción a Datos curiosos">
            <div className="edu-hero-copy">
              <span className="eyebrow">02 · DATOS CURIOSOS DE LA TIERRA</span>
              <h2 className="obs-title">Descubre cómo funciona la energía, la profundidad y el pulso sísmico</h2>
              <p className="panel-subtitle">
                Cinco experiencias interactivas conectadas a los {bundle.events.length.toLocaleString("es-ES")}{" "}
                registros reales del catálogo USGS ComCat y la historia económica de Pisco 2007.
              </p>
            </div>
            <nav className="edu-anchor-bar" aria-label="Navegar entre descubrimientos">
              <button type="button" className="chip-btn" onClick={() => scrollToAnchor("exp-comparador")}>
                1 · Energía y espaguetis
              </button>
              <button type="button" className="chip-btn" onClick={() => scrollToAnchor("exp-profundidad")}>
                2 · Profundidad vs. Everest
              </button>
              <button type="button" className="chip-btn" onClick={() => scrollToAnchor("exp-tectonica")}>
                3 · Placas del Pacífico
              </button>
              <button type="button" className="chip-btn" onClick={() => scrollToAnchor("exp-catalogo")}>
                4 · Ritmo mensual
              </button>
              <button type="button" className="chip-btn" onClick={() => scrollToAnchor("exp-pisco")}>
                5 · Pisco 2007
              </button>
            </nav>
          </section>

          <EnergyComparator events={bundle.events} focusEventId={focusEventId} />
          <DepthExplorer events={bundle.events} />
          <TectonicDiscovery onExploreTectonicsOnMap={onExploreTectonicsOnMap} />
          <CatalogCuriositiesVisual events={bundle.events} />
          <PiscoEconomicStory />
        </>
      )}

      {showPreparate && (
        <>
          <section className="panel edu-hero-banner" aria-label="Introducción a Prepárate">
            <div className="edu-hero-copy">
              <span className="eyebrow">03 · PREPÁRATE ANTE UN SISMO</span>
              <h2 className="obs-title">Qué hacer antes, durante y después — y qué poner en tu mochila</h2>
              <p className="panel-subtitle">
                Guía práctica de prevención ciudadana basada en fuentes oficiales de INDECI y contexto del IGP (Perú).
              </p>
            </div>
            <nav className="edu-anchor-bar" aria-label="Atajos de preparación">
              <button type="button" className="chip-btn" onClick={() => scrollToAnchor("prep-guia")}>
                Antes · Durante · Después
              </button>
              <button type="button" className="chip-btn" onClick={() => scrollToAnchor("prep-mochila")}>
                Mochila interactiva (8 ítems)
              </button>
            </nav>
          </section>

          <PreparednessGuide />
          <EmergencyKitChecklist />

          <section className="panel resilience-bridge" aria-labelledby="resilience-edu-heading">
            <div className="panel-header">
              <div>
                <h3 id="resilience-edu-heading" className="panel-title">
                  ¿Cómo verificamos los datos del catálogo sin perder cálculos?
                </h3>
                <p className="panel-subtitle">
                  Pasa a Ciencia verificable para probar en vivo la tolerancia a fallos sobre Web Workers reales.
                </p>
              </div>
              <button type="button" className="btn btn-primary" onClick={onGoToLab}>
                Ir a Ciencia verificable →
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
