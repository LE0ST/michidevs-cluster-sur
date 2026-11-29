import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { AppView, FilterState, LabDatasetSelection, LoadedCatalogBundle } from "./types/app";
import { loadVerifiedCatalog } from "./data/catalogLoader";
import { createCoordinatorAdapter } from "./coordinator/runtime";
import { DEFAULT_FILTERS } from "./domain/analytics";

const ObservatoryView = lazy(() => import("./views/ObservatoryView"));
const UnderstandView = lazy(() => import("./views/UnderstandView"));
const ResilienceLabView = lazy(() => import("./views/ResilienceLabView"));

export default function App() {
  const [activeView, setActiveView] = useState<AppView>("observatorio");
  const [bundle, setBundle] = useState<LoadedCatalogBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [labSelection, setLabSelection] = useState<LabDatasetSelection | null>(null);
  const [understandFocusEventId, setUnderstandFocusEventId] = useState<string | null>(null);

  const coordinatorRef = useRef<ReturnType<typeof createCoordinatorAdapter> | null>(null);
  if (!coordinatorRef.current) {
    coordinatorRef.current = createCoordinatorAdapter();
  }

  useEffect(() => {
    let cancelled = false;
    loadVerifiedCatalog()
      .then((loaded) => {
        if (cancelled) return;
        setBundle(loaded);
        setLabSelection({
          label: "Catálogo completo auditado (2025–2026)",
          isFullSnapshot: true,
          events: loaded.events,
          filterSummary: "Catálogo completo sin filtros · contraste directo contra reference.json (Python)",
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const coordinator = coordinatorRef.current;
    return () => {
      coordinator?.dispose();
    };
  }, []);

  const handleSendToLab = (selection: LabDatasetSelection) => {
    setLabSelection(selection);
    setActiveView("laboratorio");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleResetLabToFull = () => {
    if (!bundle) return;
    setLabSelection({
      label: "Catálogo completo auditado (2025–2026)",
      isFullSnapshot: true,
      events: bundle.events,
      filterSummary: "Catálogo completo sin filtros · contraste directo contra reference.json (Python)",
    });
  };

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Saltar al contenido principal
      </a>

      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand-group">
            <div className="brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <polyline points="2 12 6 12 9 4 13 20 16 12 22 12" />
              </svg>
            </div>
            <div>
              <h1 className="brand-title">Clúster Sur</h1>
              <p className="brand-subtitle">Observatorio Sísmico Verificable · MichiDevs</p>
            </div>
          </div>

          <nav className="nav-tabs" aria-label="Vistas del observatorio">
            <button
              type="button"
              className="nav-tab"
              aria-current={activeView === "observatorio" ? "page" : undefined}
              onClick={() => setActiveView("observatorio")}
            >
              <span className="nav-step">01</span>
              Observar
            </button>
            <button
              type="button"
              className="nav-tab"
              aria-current={activeView === "comprender" ? "page" : undefined}
              onClick={() => setActiveView("comprender")}
            >
              <span className="nav-step">02</span>
              Comprender
            </button>
            <button
              type="button"
              className="nav-tab"
              aria-current={activeView === "laboratorio" ? "page" : undefined}
              onClick={() => setActiveView("laboratorio")}
            >
              <span className="nav-step">03</span>
              Verificar
            </button>
          </nav>

          <div
            className={`integrity-pill ${loadError ? "error" : ""}`}
            role="status"
            aria-live="polite"
          >
            <span className="integrity-dot" aria-hidden="true" />
            {loadError ? (
              <span>Error de integridad</span>
            ) : bundle ? (
              <span className="mono">SHA-256 OK · {bundle.events.length} eventos</span>
            ) : (
              <span>Verificando snapshot…</span>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" className="app-main" tabIndex={-1}>
        {loadError && (
          <section className="status-banner error" role="alert">
            <h2>No se pudo verificar el catálogo sísmico</h2>
            <p>{loadError}</p>
          </section>
        )}

        {!loadError && !bundle && (
          <section className="status-banner" role="status">
            <p>Cargando y verificando bytes SHA-256 de events.json y reference.json…</p>
          </section>
        )}

        {bundle && (
          <Suspense fallback={<section className="status-banner">Cargando módulo…</section>}>
            {activeView === "observatorio" && (
              <ObservatoryView
                bundle={bundle}
                filters={filters}
                onChangeFilters={setFilters}
                onSendToLab={handleSendToLab}
                onCompareInUnderstand={(eventId) => {
                  setUnderstandFocusEventId(eventId);
                  setActiveView("comprender");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              />
            )}

            {activeView === "comprender" && (
              <UnderstandView
                bundle={bundle}
                focusEventId={understandFocusEventId}
                onGoToLab={() => {
                  setActiveView("laboratorio");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              />
            )}

            {activeView === "laboratorio" && labSelection && (
              <ResilienceLabView
                bundle={bundle}
                selection={labSelection}
                coordinator={coordinatorRef.current}
                onResetToFullCatalog={handleResetLabToFull}
              />
            )}
          </Suspense>
        )}
      </main>

      <footer className="app-footer">
        <div className="app-footer-inner">
          <div>
            <span className="disclaimer-tag">Datos históricos USGS ComCat (dominio público EE. UU.).</span>{" "}
            Este observatorio es exclusivamente histórico: no predice terremotos ni emite alertas en tiempo real.
          </div>
          <span className="mono">CoAfina 2026 · Reto 01 Clúster Sur · Licencia MIT</span>
        </div>

        {bundle && (
          <div className="app-footer-credits">
            <details className="credits-details">
              <summary>Fuentes, créditos científicos y trazabilidad del snapshot</summary>
              <div className="credits-body">
                <p>
                  <strong>Catálogo sísmico:</strong> {bundle.manifest.source.attribution} ({bundle.manifest.source.catalog}) con
                  crédito a las redes sísmicas contribuyentes. Consulta exacta:{" "}
                  <a href={bundle.manifest.source.queryUrl} target="_blank" rel="noreferrer noopener" className="mono">
                    USGS FDSN Event Web Service ↗
                  </a>
                </p>
                <p>
                  <strong>Cartografía base local:</strong>{" "}
                  <a
                    href="https://www.naturalearthdata.com/about/terms-of-use/"
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Natural Earth 50m ↗
                  </a>{" "}
                  (Dominio Público, verificada localmente por SHA-256).{" "}
                  <strong>Capas tectónicas (opcionales):</strong>{" "}
                  {bundle.manifest.tectonicSource ? (
                    <>
                      {bundle.manifest.tectonicSource.authors},{" "}
                      <a href="https://doi.org/10.5281/zenodo.6586972" target="_blank" rel="noreferrer noopener">
                        Zenodo 10.5281/zenodo.6586972 ↗
                      </a>{" "}
                      (CC BY 4.0 · recorte regional respecto a{" "}
                      <a
                        href={bundle.manifest.tectonicSource.repository}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        global_tectonics ↗
                      </a>
                      ).
                    </>
                  ) : (
                    "Hasterok et al. (2022), CC BY 4.0 (Zenodo 10.5281/zenodo.6586972)."
                  )}{" "}
                  Detalle online opcional únicamente si existe proveedor configurado por entorno.{" "}
                  <a
                    href={`${import.meta.env.BASE_URL}THIRD_PARTY_NOTICES.md`}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Avisos completos de terceros ↗
                  </a>
                </p>
                <p className="mono">
                  Snapshot generado: {bundle.manifest.generatedAtUtc} · events.json SHA-256:{" "}
                  {bundle.manifest.files["events.json"]?.sha256}
                </p>
              </div>
            </details>
          </div>
        )}
      </footer>
    </div>
  );
}