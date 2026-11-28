import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import type { FeatureCollection } from "geojson";
import type { CatalogManifest, SeismicEvent } from "../types/app";
import { classifyDepth } from "../domain/canonical";
import { loadVerifiedGeoJson } from "../data/catalogLoader";

type ColorMode = "depth" | "magnitude";

interface SeismicMapProps {
  readonly events: readonly SeismicEvent[];
  readonly manifest: CatalogManifest;
  readonly selectedEventId: string | null;
  readonly onSelectEvent: (event: SeismicEvent) => void;
}

function colorForDepth(depthKm: number): string {
  const bin = classifyDepth(depthKm);
  if (bin === "shallow") return "#c84b31";
  if (bin === "intermediate") return "#d48a1f";
  return "#1e6091";
}

function colorForMagnitude(mag: number): string {
  if (mag >= 7.0) return "#7f1d1d";
  if (mag >= 6.0) return "#c84b31";
  if (mag >= 5.0) return "#d48a1f";
  return "#0b6e79";
}

function radiusForMagnitude(mag: number): number {
  return Math.max(3.5, Math.min(18, 2.5 + (mag - 4.3) * 3.6));
}

export default function SeismicMap({
  events,
  manifest,
  selectedEventId,
  onSelectEvent,
}: SeismicMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const canvasRendererRef = useRef<L.Canvas | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const boundariesLayerRef = useRef<L.GeoJSON | null>(null);
  const platesLayerRef = useRef<L.GeoJSON | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const highlightLayerRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelectEvent);
  onSelectRef.current = onSelectEvent;

  const [colorMode, setColorMode] = useState<ColorMode>("depth");
  const [useOfflineBase, setUseOfflineBase] = useState(false);
  const [tileAutoFallback, setTileAutoFallback] = useState(false);
  const [showPlates, setShowPlates] = useState(false);
  const [platesLoading, setPlatesLoading] = useState(false);
  const [platesError, setPlatesError] = useState<string | null>(null);
  const [boundariesData, setBoundariesData] = useState<FeatureCollection | null>(null);
  const [platesData, setPlatesData] = useState<FeatureCollection | null>(null);

  // Precargar boundaries.geojson verificado por SHA-256 para garantizar fallback instantáneo.
  useEffect(() => {
    let cancelled = false;
    loadVerifiedGeoJson(manifest, "boundaries.geojson")
      .then((geo) => {
        if (!cancelled) setBoundariesData(geo);
      })
      .catch(() => {
        // Si falla la carga local se mantiene el mapa base estándar sin romper la vista.
      });
    return () => {
      cancelled = true;
    };
  }, [manifest]);

  // Carga bajo demanda de placas tectónicas (301 KB).
  useEffect(() => {
    if (!showPlates || platesData) return;
    let cancelled = false;
    setPlatesLoading(true);
    setPlatesError(null);
    loadVerifiedGeoJson(manifest, "plates.geojson")
      .then((geo) => {
        if (!cancelled) {
          setPlatesData(geo);
          setPlatesLoading(false);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setPlatesError(error instanceof Error ? error.message : "No se pudieron cargar las placas tectónicas");
          setPlatesLoading(false);
          setShowPlates(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [showPlates, platesData, manifest]);

  // Inicializar mapa Leaflet una sola vez.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const renderer = L.canvas({ padding: 0.5 });
    canvasRendererRef.current = renderer;

    const map = L.map(el, {
      center: [-12, -74],
      zoom: 3,
      minZoom: 2,
      maxZoom: 12,
      preferCanvas: true,
      worldCopyJump: true,
    });

    // Rectángulo oficial de consulta USGS.
    L.rectangle(
      [
        [manifest.coverage.minLatitude, manifest.coverage.minLongitude],
        [manifest.coverage.maxLatitude, manifest.coverage.maxLongitude],
      ],
      {
        color: "#0b6e79",
        weight: 1.2,
        dashArray: "6 5",
        fill: false,
        interactive: false,
        opacity: 0.65,
      },
    ).addTo(map);

    let tileErrors = 0;
    const tileLayer = L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; CARTO',
      subdomains: "abcd",
      maxZoom: 18,
    });

    tileLayer.on("tileerror", () => {
      tileErrors += 1;
      if (tileErrors >= 3) {
        setTileAutoFallback(true);
        setUseOfflineBase(true);
      }
    });

    tileLayer.addTo(map);
    tileLayerRef.current = tileLayer;

    markersLayerRef.current = L.layerGroup().addTo(map);
    highlightLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      canvasRendererRef.current = null;
      tileLayerRef.current = null;
      boundariesLayerRef.current = null;
      platesLayerRef.current = null;
      markersLayerRef.current = null;
      highlightLayerRef.current = null;
    };
  }, [manifest]);

  // Alternar entre tiles externos y capa vectorial local boundaries.geojson.
  useEffect(() => {
    const map = mapRef.current;
    const tileLayer = tileLayerRef.current;
    if (!map || !tileLayer) return;

    if (useOfflineBase) {
      if (map.hasLayer(tileLayer)) {
        map.removeLayer(tileLayer);
      }
      if (boundariesData && !boundariesLayerRef.current) {
        boundariesLayerRef.current = L.geoJSON(boundariesData, {
          interactive: false,
          style: {
            color: "#526b7d",
            weight: 1.1,
            fillColor: "#dce6ee",
            fillOpacity: 0.75,
          },
        }).addTo(map);
        boundariesLayerRef.current.bringToBack();
      }
    } else {
      if (!map.hasLayer(tileLayer)) {
        tileLayer.addTo(map);
      }
      if (boundariesLayerRef.current) {
        map.removeLayer(boundariesLayerRef.current);
        boundariesLayerRef.current = null;
      }
    }
  }, [useOfflineBase, boundariesData]);

  // Capa de placas tectónicas toggleable.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (showPlates && platesData) {
      if (!platesLayerRef.current) {
        platesLayerRef.current = L.geoJSON(platesData, {
          interactive: false,
          style: {
            color: "#7c2d12",
            weight: 1.7,
            dashArray: "5 4",
            fill: false,
            opacity: 0.8,
          },
        }).addTo(map);
      }
    } else if (platesLayerRef.current) {
      map.removeLayer(platesLayerRef.current);
      platesLayerRef.current = null;
    }
  }, [showPlates, platesData]);

  // Renderizado Canvas eficiente de todos los marcadores filtrados.
  useEffect(() => {
    const layerGroup = markersLayerRef.current;
    const renderer = canvasRendererRef.current;
    if (!layerGroup || !renderer) return;

    layerGroup.clearLayers();

    // Dibujar primero eventos menores para que los sismos de mayor magnitud queden arriba y seleccionables.
    const ordered = [...events].sort((a, b) => a.mag - b.mag);

    for (const ev of ordered) {
      const fill = colorMode === "depth" ? colorForDepth(ev.depthKm) : colorForMagnitude(ev.mag);
      const marker = L.circleMarker([ev.lat, ev.lon], {
        renderer,
        radius: radiusForMagnitude(ev.mag),
        color: "#0d1b26",
        weight: ev.mag >= 6.0 ? 1.2 : 0.6,
        fillColor: fill,
        fillOpacity: ev.mag >= 6.0 ? 0.88 : 0.68,
      });

      marker.bindTooltip(
        `<strong>M ${ev.mag.toFixed(1)}</strong> · ${ev.depthKm.toFixed(1)} km<br/>${ev.place ?? "Sin lugar"}<br/>${ev.timeUtc.slice(0, 10)} UTC`,
        { direction: "top", sticky: true },
      );

      marker.on("click", () => {
        onSelectRef.current(ev);
      });

      marker.addTo(layerGroup);
    }
  }, [events, colorMode]);

  // Resaltar y enfocar suavemente el sismo seleccionado.
  useEffect(() => {
    const highlightGroup = highlightLayerRef.current;
    const map = mapRef.current;
    if (!highlightGroup || !map) return;

    highlightGroup.clearLayers();
    if (!selectedEventId) return;

    const selected = events.find((e) => e.id === selectedEventId);
    if (!selected) return;

    L.circleMarker([selected.lat, selected.lon], {
      radius: radiusForMagnitude(selected.mag) + 5,
      color: "#0d1b26",
      weight: 2.4,
      fillColor: "#ffffff",
      fillOpacity: 0.25,
      interactive: false,
    }).addTo(highlightGroup);

    const bounds = map.getBounds();
    if (!bounds.contains([selected.lat, selected.lon])) {
      map.panTo([selected.lat, selected.lon], { animate: true });
    }
  }, [selectedEventId, events]);

  return (
    <div className="map-card">
      <div className="map-toolbar">
        <div className="map-toolbar-group" role="group" aria-label="Codificación de color del mapa">
          <span className="toolbar-label">Color:</span>
          <button
            type="button"
            className={`chip-btn ${colorMode === "depth" ? "active" : ""}`}
            aria-pressed={colorMode === "depth"}
            onClick={() => setColorMode("depth")}
          >
            Profundidad
          </button>
          <button
            type="button"
            className={`chip-btn ${colorMode === "magnitude" ? "active" : ""}`}
            aria-pressed={colorMode === "magnitude"}
            onClick={() => setColorMode("magnitude")}
          >
            Magnitud
          </button>
        </div>

        <div className="map-toolbar-group">
          <button
            type="button"
            className={`chip-btn ${showPlates ? "active" : ""}`}
            aria-pressed={showPlates}
            disabled={platesLoading}
            onClick={() => setShowPlates((prev) => !prev)}
          >
            {platesLoading ? "Cargando placas…" : showPlates ? "Ocultar placas tectónicas" : "Placas tectónicas"}
          </button>
          <button
            type="button"
            className={`chip-btn ${useOfflineBase ? "active" : ""}`}
            aria-pressed={useOfflineBase}
            onClick={() => {
              setTileAutoFallback(false);
              setUseOfflineBase((prev) => !prev);
            }}
          >
            {useOfflineBase ? "Mapa vectorial local activo" : "Modo mapa offline"}
          </button>
        </div>
      </div>

      {tileAutoFallback && (
        <div className="map-notice" role="status">
          Los tiles externos no respondieron. Se activó automáticamente el mapa vectorial local verificado por SHA-256 (boundaries.geojson).
        </div>
      )}

      {platesError && (
        <div className="map-notice error" role="alert">
          {platesError}
        </div>
      )}

      <div
        ref={containerRef}
        className={`leaflet-host ${useOfflineBase ? "offline-bg" : ""}`}
        aria-label="Mapa interactivo de eventos sísmicos históricos del catálogo USGS ComCat"
      />

      <div className="map-legend">
        {colorMode === "depth" ? (
          <div className="legend-items">
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#c84b31" }} /> Superficial (&lt; 70 km)
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#d48a1f" }} /> Intermedia (70–300 km)
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#1e6091" }} /> Profunda (≥ 300 km)
            </span>
          </div>
        ) : (
          <div className="legend-items">
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#0b6e79" }} /> M 4.5–4.9
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#d48a1f" }} /> M 5.0–5.9
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#c84b31" }} /> M 6.0–6.9
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#7f1d1d" }} /> M ≥ 7.0
            </span>
          </div>
        )}
        <span className="legend-note">
          Radio proporcional a magnitud · Ventana punteada: región de consulta USGS
          {showPlates ? " · Límites tectónicos: Hasterok et al. (2022)" : ""}
        </span>
      </div>
    </div>
  );
}