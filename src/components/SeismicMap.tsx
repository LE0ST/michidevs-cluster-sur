import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import type { FeatureCollection, GeoJsonObject } from "geojson";
import type { CatalogManifest, SeismicEvent } from "../types/app";
import { classifyDepth } from "../domain/canonical";
import { loadVerifiedGeoJson } from "../data/catalogLoader";
import { loadVerifiedLocalBasemap, type LoadedLocalBasemap } from "../data/basemapLoader";
import { probeOnlineTile, resolveOnlineBasemapConfig } from "../config/basemapConfig";

type ColorMode = "depth" | "magnitude";
type BasemapMode = "local" | "online";

interface SeismicMapProps {
  readonly events: readonly SeismicEvent[];
  readonly manifest: CatalogManifest;
  readonly selectedEventId: string | null;
  readonly onSelectEvent: (event: SeismicEvent) => void;
  readonly selectedCountryAdm0?: string | null;
  readonly onSelectCountry?: (adm0: string | null) => void;
  readonly onBasemapLoaded?: (basemap: LoadedLocalBasemap) => void;
  readonly tectonicsFocusRequest?: { readonly seq: number } | null;
  readonly onConsumeTectonicsFocus?: () => void;
}

interface CountryLabelFeatureProps {
  readonly adm0?: string;
  readonly name?: string;
  readonly nameEs?: string;
  readonly labelLat?: number;
  readonly labelLon?: number;
}

const SOUTH_AMERICA_CENTER: L.LatLngExpression = [-15, -73];
const SOUTH_AMERICA_ZOOM = 3.5;

const PRIMARY_COUNTRY_CODES = new Set([
  "PER",
  "ECU",
  "COL",
  "BRA",
  "BOL",
  "CHL",
  "ARG",
  "PRY",
  "URY",
  "VEN",
  "PAN",
  "MEX",
  "CUB",
  "USA",
  "CAN",
]);

const OCEAN_LABELS: readonly { readonly name: string; readonly lat: number; readonly lon: number }[] = [
  { name: "OCÉANO PACÍFICO SUR", lat: -19, lon: -94 },
  { name: "OCÉANO PACÍFICO NORTE", lat: 14, lon: -108 },
  { name: "OCÉANO ATLÁNTICO", lat: -22, lon: -36 },
  { name: "MAR CARIBE", lat: 15, lon: -75 },
];

function colorForDepth(depthKm: number): string {
  const bin = classifyDepth(depthKm);
  if (bin === "shallow") return "#d95f02";
  if (bin === "intermediate") return "#2563eb";
  return "#6d28d9";
}

function colorForMagnitude(mag: number): string {
  if (mag >= 7.0) return "#9b0d3d";
  if (mag >= 6.0) return "#d95f02";
  if (mag >= 5.0) return "#d97706";
  return "#0f766e";
}

function radiusForMagnitude(mag: number, zoom: number = SOUTH_AMERICA_ZOOM): number {
  const zoomScale = Math.max(0.76, Math.min(1.38, 0.76 + (zoom - 3.0) * 0.14));
  const base = 2.4 + (mag - 4.3) * 3.1;
  return Math.max(2.6, Math.min(18, Number((base * zoomScale).toFixed(2))));
}

function styleCountryFeature(
  feature: GeoJSON.Feature | undefined,
  selectedCountryAdm0: string | null,
): L.PathOptions {
  const adm0 = (feature?.properties as CountryLabelFeatureProps | undefined)?.adm0 ?? null;
  const isSelected = Boolean(selectedCountryAdm0 && adm0 === selectedCountryAdm0);
  return {
    color: isSelected ? "#b9114a" : "#9c8f86",
    weight: isSelected ? 1.7 : 0.7,
    fillColor: isSelected ? "#ffe8de" : "#f7efe9",
    fillOpacity: isSelected ? 0.96 : 0.92,
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function buildGraticuleGeoJson(): FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (let lon = -135; lon <= -30; lon += 15) {
    features.push({
      type: "Feature",
      properties: {},
      geometry: {
        type: "LineString",
        coordinates: [
          [lon, -58],
          [lon, 50],
        ],
      },
    });
  }
  for (let lat = -45; lat <= 45; lat += 15) {
    features.push({
      type: "Feature",
      properties: {},
      geometry: {
        type: "LineString",
        coordinates: [
          [-138, lat],
          [-22, lat],
        ],
      },
    });
  }
  return { type: "FeatureCollection", features };
}

function geoJsonInPane(
  data: GeoJsonObject,
  pane: string,
  renderer: L.SVG,
  style: L.PathOptions | L.StyleFunction,
  interactive = false,
  onEachFeature?: (feature: GeoJSON.Feature, layer: L.Layer) => void,
): L.GeoJSON {
  const options: L.GeoJSONOptions & { renderer?: L.Renderer } = {
    pane,
    renderer,
    interactive,
    style,
    onEachFeature,
  };
  return L.geoJSON(data, options);
}

export default function SeismicMap({
  events,
  manifest,
  selectedEventId,
  onSelectEvent,
  selectedCountryAdm0 = null,
  onSelectCountry,
  onBasemapLoaded,
  tectonicsFocusRequest = null,
  onConsumeTectonicsFocus,
}: SeismicMapProps) {
  // Referencias separadas: React controla solo .leaflet-stage; Leaflet controla exclusivamente containerRef.
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const canvasRendererRef = useRef<L.Canvas | null>(null);
  const landSvgRef = useRef<L.SVG | null>(null);
  const borderSvgRef = useRef<L.SVG | null>(null);
  const tectonicSvgRef = useRef<L.SVG | null>(null);
  const lastPannedSelectedIdRef = useRef<string | null>(null);

  const graticuleLayerRef = useRef<L.GeoJSON | null>(null);
  const countriesLayerRef = useRef<L.GeoJSON | null>(null);
  const coastlineLayerRef = useRef<L.GeoJSON | null>(null);
  const bordersLayerRef = useRef<L.GeoJSON | null>(null);
  const labelsLayerRef = useRef<L.LayerGroup | null>(null);
  const onlineTileLayerRef = useRef<L.TileLayer | null>(null);
  const tectonicGroupRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const highlightLayerRef = useRef<L.LayerGroup | null>(null);

  const onlineErrorsRef = useRef(0);
  const onlineProbeSeqRef = useRef(0);
  const onSelectRef = useRef(onSelectEvent);
  onSelectRef.current = onSelectEvent;
  const onSelectCountryRef = useRef(onSelectCountry);
  onSelectCountryRef.current = onSelectCountry;
  const onBasemapLoadedRef = useRef(onBasemapLoaded);
  onBasemapLoadedRef.current = onBasemapLoaded;
  const selectedCountryAdm0Ref = useRef<string | null>(selectedCountryAdm0 ?? null);
  selectedCountryAdm0Ref.current = selectedCountryAdm0 ?? null;
  const prevSelectedCountryRef = useRef<string | null>(null);

  const onlineConfig = useMemo(() => resolveOnlineBasemapConfig(), []);
  const queryBounds = useMemo(
    () =>
      L.latLngBounds(
        [manifest.coverage.minLatitude, manifest.coverage.minLongitude],
        [manifest.coverage.maxLatitude, manifest.coverage.maxLongitude],
      ),
    [manifest],
  );

  const [colorMode, setColorMode] = useState<ColorMode>("depth");
  const [baseMode, setBaseMode] = useState<BasemapMode>("local");
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [onlineStatusNote, setOnlineStatusNote] = useState<string | null>(null);
  const [onlineVerifying, setOnlineVerifying] = useState(false);

  const [localBasemap, setLocalBasemap] = useState<LoadedLocalBasemap | null>(null);
  const [localBasemapError, setLocalBasemapError] = useState<string | null>(null);

  const [showTectonics, setShowTectonics] = useState(false);
  const [tectonicsLoading, setTectonicsLoading] = useState(false);
  const [tectonicsError, setTectonicsError] = useState<string | null>(null);
  const [tectonicData, setTectonicData] = useState<{
    readonly plates: FeatureCollection;
    readonly boundaries: FeatureCollection;
  } | null>(null);

  const [mapZoom, setMapZoom] = useState<number>(SOUTH_AMERICA_ZOOM);
  const lastHandledTectonicsSeqRef = useRef<number>(0);

  // Seguimiento de conectividad sin pérdida silenciosa de la cartografía local.
  useEffect(() => {
    const handleOnline = () => {
      setIsBrowserOnline(true);
      setOnlineStatusNote((prev) =>
        prev?.includes("conexión")
          ? "Conexión restablecida. La base local sigue activa; puedes intentar el detalle online si está configurado."
          : prev,
      );
    };
    const handleOffline = () => {
      setIsBrowserOnline(false);
      onlineProbeSeqRef.current += 1;
      setOnlineVerifying(false);
      setBaseMode((current) => {
        if (current === "online") {
          setOnlineStatusNote(
            "Se perdió la conexión a Internet. Se mantuvo activa la cartografía local Natural Earth 50m.",
          );
        }
        return "local";
      });
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Carga verificada por SHA-256 de la cartografía base local (Natural Earth 50m, Dominio Público).
  useEffect(() => {
    let cancelled = false;
    loadVerifiedLocalBasemap()
      .then((loaded) => {
        if (!cancelled) {
          setLocalBasemap(loaded);
          setLocalBasemapError(null);
          onBasemapLoadedRef.current?.(loaded);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLocalBasemapError(
            error instanceof Error ? error.message : "No se pudo cargar la cartografía base local Natural Earth.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Carga bajo demanda de las capas tectónicas (polígonos + límites), nunca como mapa base geográfico.
  useEffect(() => {
    if (!showTectonics || tectonicData) return;
    let cancelled = false;
    setTectonicsLoading(true);
    setTectonicsError(null);

    Promise.all([
      loadVerifiedGeoJson(manifest, "plates.geojson"),
      loadVerifiedGeoJson(manifest, "boundaries.geojson"),
    ])
      .then(([plates, boundaries]) => {
        if (!cancelled) {
          setTectonicData({ plates, boundaries });
          setTectonicsLoading(false);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setTectonicsError(
            error instanceof Error ? error.message : "No se pudieron cargar las capas tectónicas verificadas.",
          );
          setTectonicsLoading(false);
          setShowTectonics(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [showTectonics, tectonicData, manifest]);

  // Montaje único del mapa Leaflet y sus panes ordenados sobre un nodo DOM estable.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: SOUTH_AMERICA_CENTER,
      zoom: SOUTH_AMERICA_ZOOM,
      zoomSnap: 0.5,
      minZoom: 2,
      maxZoom: 11,
      worldCopyJump: true,
    });

    const createPane = (name: string, zIndex: number, interactive = false) => {
      const pane = map.createPane(name);
      pane.style.zIndex = String(zIndex);
      if (!interactive) {
        pane.style.pointerEvents = "none";
      }
    };

    createPane("basemapOceanPane", 210, false);
    createPane("basemapLandPane", 220, true);
    createPane("basemapBorderPane", 230, false);
    createPane("onlineTilePane", 250, false);
    createPane("tectonicPane", 310, false);
    createPane("queryWindowPane", 340, false);
    createPane("basemapLabelsPane", 360, false);
    createPane("epicentersPane", 420, true);
    createPane("highlightPane", 430, false);

    const oceanSvg = L.svg({ pane: "basemapOceanPane" });
    landSvgRef.current = L.svg({ pane: "basemapLandPane" });
    borderSvgRef.current = L.svg({ pane: "basemapBorderPane" });
    tectonicSvgRef.current = L.svg({ pane: "tectonicPane" });
    const querySvg = L.svg({ pane: "queryWindowPane" });

    L.control.scale({ metric: true, imperial: false, position: "bottomleft" }).addTo(map);

    graticuleLayerRef.current = geoJsonInPane(buildGraticuleGeoJson() as GeoJsonObject, "basemapOceanPane", oceanSvg, {
      color: "#a7c3d6",
      weight: 0.65,
      dashArray: "2 4",
      opacity: 0.7,
    }).addTo(map);

    L.rectangle(queryBounds, {
      pane: "queryWindowPane",
      renderer: querySvg,
      color: "#0b6e79",
      weight: 1.4,
      dashArray: "6 5",
      fill: false,
      interactive: false,
      opacity: 0.72,
    }).addTo(map);

    canvasRendererRef.current = L.canvas({ padding: 0.5, pane: "epicentersPane" });
    labelsLayerRef.current = L.layerGroup().addTo(map);
    tectonicGroupRef.current = L.layerGroup().addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    highlightLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const handleZoom = () => {
      setMapZoom(map.getZoom());
    };
    map.on("zoomend", handleZoom);

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            if (mapRef.current === map) {
              map.invalidateSize({ pan: false });
            }
          })
        : null;
    resizeObserver?.observe(el);

    return () => {
      resizeObserver?.disconnect();
      map.off("zoomend", handleZoom);
      map.remove();
      mapRef.current = null;
      canvasRendererRef.current = null;
      landSvgRef.current = null;
      borderSvgRef.current = null;
      tectonicSvgRef.current = null;
      graticuleLayerRef.current = null;
      countriesLayerRef.current = null;
      coastlineLayerRef.current = null;
      bordersLayerRef.current = null;
      labelsLayerRef.current = null;
      onlineTileLayerRef.current = null;
      tectonicGroupRef.current = null;
      markersLayerRef.current = null;
      highlightLayerRef.current = null;
    };
  }, [queryBounds]);

  // Activación cruzada desde Datos curiosos (ejecutado tras montar mapRef).
  useEffect(() => {
    if (!tectonicsFocusRequest) return;
    if (lastHandledTectonicsSeqRef.current === tectonicsFocusRequest.seq) return;
    lastHandledTectonicsSeqRef.current = tectonicsFocusRequest.seq;
    setShowTectonics(true);
    const map = mapRef.current;
    if (map) {
      const reducedMotion =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      map.setView([-16, -75], 4, { animate: !reducedMotion });
    }
    onConsumeTectonicsFocus?.();
  }, [tectonicsFocusRequest, onConsumeTectonicsFocus]);

  // Renderizado persistente de la cartografía base local Natural Earth 50m.
  useEffect(() => {
    const map = mapRef.current;
    const landSvg = landSvgRef.current;
    const borderSvg = borderSvgRef.current;
    if (!map || !localBasemap || !landSvg || !borderSvg) return;

    if (!countriesLayerRef.current) {
      countriesLayerRef.current = geoJsonInPane(
        localBasemap.countries as GeoJsonObject,
        "basemapLandPane",
        landSvg,
        (feature) => styleCountryFeature(feature, selectedCountryAdm0Ref.current),
        true,
        (feature, layer) => {
          const props = (feature.properties ?? {}) as CountryLabelFeatureProps;
          const adm0 = props.adm0 ?? "";
          if (!adm0) return;
          const label = props.nameEs ?? props.name ?? adm0;
          layer.on("click", (ev) => {
            L.DomEvent.stopPropagation(ev);
            const current = selectedCountryAdm0Ref.current;
            onSelectCountryRef.current?.(current === adm0 ? null : adm0);
          });
          layer.bindTooltip(escapeHtml(label), {
            sticky: true,
            direction: "top",
            className: "country-hover-tooltip",
          });
        },
      ).addTo(map);
    }

    if (!coastlineLayerRef.current) {
      coastlineLayerRef.current = geoJsonInPane(
        localBasemap.coastline as GeoJsonObject,
        "basemapBorderPane",
        borderSvg,
        {
          color: "#4a718c",
          weight: 1.15,
          opacity: 0.85,
        },
      ).addTo(map);
    }

    if (!bordersLayerRef.current) {
      bordersLayerRef.current = geoJsonInPane(
        localBasemap.borders as GeoJsonObject,
        "basemapBorderPane",
        borderSvg,
        {
          color: "#6b8192",
          weight: 0.9,
          dashArray: "3 3",
          opacity: 0.8,
        },
      ).addTo(map);
    }
  }, [localBasemap]);

  // Etiquetas geográficas de países y océanos visibles en modo local.
  useEffect(() => {
    const labelsGroup = labelsLayerRef.current;
    if (!labelsGroup) return;
    labelsGroup.clearLayers();
    if (!localBasemap || baseMode !== "local") return;

    for (const ocean of OCEAN_LABELS) {
      L.marker([ocean.lat, ocean.lon], {
        pane: "basemapOceanPane",
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: "map-ocean-label-wrap",
          html: `<span class="map-ocean-label">${escapeHtml(ocean.name)}</span>`,
          iconSize: [0, 0],
        }),
      }).addTo(labelsGroup);
    }

    for (const feature of localBasemap.countries.features) {
      const props = (feature.properties ?? {}) as CountryLabelFeatureProps;
      const adm0 = props.adm0 ?? "";
      const labelText = props.nameEs ?? props.name ?? adm0;
      if (
        !labelText ||
        typeof props.labelLat !== "number" ||
        typeof props.labelLon !== "number"
      ) {
        continue;
      }
      if (mapZoom < 5 && !PRIMARY_COUNTRY_CODES.has(adm0)) {
        continue;
      }
      const isSelected = Boolean(selectedCountryAdm0 && adm0 === selectedCountryAdm0);
      L.marker([props.labelLat, props.labelLon], {
        pane: "basemapLabelsPane",
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: "map-country-label-wrap",
          html: `<span class="map-country-label${isSelected ? " is-selected" : ""}">${escapeHtml(labelText)}</span>`,
          iconSize: [0, 0],
        }),
      }).addTo(labelsGroup);
    }
  }, [localBasemap, baseMode, mapZoom, selectedCountryAdm0]);

  // Resaltado y encuadre geográfico al seleccionar o limpiar un país.
  useEffect(() => {
    const map = mapRef.current;
    const countriesLayer = countriesLayerRef.current;
    if (!map || !countriesLayer || !localBasemap) return;

    const targetAdm0 = selectedCountryAdm0 ?? null;
    countriesLayer.setStyle((feature) => styleCountryFeature(feature, targetAdm0));

    if (targetAdm0 && targetAdm0 !== prevSelectedCountryRef.current) {
      let matchedBounds: L.LatLngBounds | null = null;
      countriesLayer.eachLayer((subLayer) => {
        const layerFeature = (subLayer as L.GeoJSON & { feature?: GeoJSON.Feature }).feature;
        const adm0 = (layerFeature?.properties as CountryLabelFeatureProps | undefined)?.adm0;
        if (adm0 === targetAdm0 && "getBounds" in subLayer && typeof (subLayer as L.Polygon).getBounds === "function") {
          const layerBounds = (subLayer as L.Polygon).getBounds();
          matchedBounds = matchedBounds ? matchedBounds.extend(layerBounds) : layerBounds;
        }
      });
      if (matchedBounds && (matchedBounds as L.LatLngBounds).isValid()) {
        map.fitBounds((matchedBounds as L.LatLngBounds).pad(0.18), { padding: [24, 24], maxZoom: 6.5, animate: true });
      }
    } else if (!targetAdm0 && prevSelectedCountryRef.current) {
      map.setView(SOUTH_AMERICA_CENTER, SOUTH_AMERICA_ZOOM, { animate: true });
    }

    prevSelectedCountryRef.current = targetAdm0;
  }, [selectedCountryAdm0, localBasemap]);

  // Gestión del modo online opcional: nunca destruye la cartografía local subyacente.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (onlineTileLayerRef.current) {
      map.removeLayer(onlineTileLayerRef.current);
      onlineTileLayerRef.current = null;
    }

    if (baseMode !== "online" || !onlineConfig.configured) {
      return;
    }

    onlineErrorsRef.current = 0;
    const seq = ++onlineProbeSeqRef.current;
    setOnlineVerifying(true);

    const fallbackToLocal = (reason: string) => {
      if (onlineProbeSeqRef.current !== seq) return;
      setOnlineVerifying(false);
      setBaseMode("local");
      setOnlineStatusNote(
        `El modo online falló (${reason}). Se conservó intacta la cartografía local Natural Earth 50m.`,
      );
    };

    const tileLayer = L.tileLayer(onlineConfig.tileUrlTemplate, {
      pane: "onlineTilePane",
      ...(onlineConfig.subdomains ? { subdomains: onlineConfig.subdomains } : {}),
      attribution: onlineConfig.attribution,
      maxZoom: onlineConfig.maxZoom,
      opacity: 0.92,
    });

    tileLayer.on("tileerror", () => {
      onlineErrorsRef.current += 1;
      if (onlineErrorsRef.current >= 2) {
        fallbackToLocal("error al cargar teselas");
      }
    });

    void probeOnlineTile(onlineConfig).then((result) => {
      if (onlineProbeSeqRef.current !== seq || mapRef.current !== map) return;
      setOnlineVerifying(false);
      if (!result.ok) {
        fallbackToLocal(result.reason ?? "respuesta no válida");
        return;
      }
      tileLayer.addTo(map);
      onlineTileLayerRef.current = tileLayer;
      setOnlineStatusNote(
        "Proveedor online externo activo (sonda técnica HTTP/imagen OK; sin verificación visual de contenido ni de avisos de API key del proveedor). Si notas una marca de agua o mapa vacío, vuelve a «Mapa local».",
      );
    });

    return () => {
      onlineProbeSeqRef.current += 1;
      if (onlineTileLayerRef.current === tileLayer) {
        map.removeLayer(tileLayer);
        onlineTileLayerRef.current = null;
      }
    };
  }, [baseMode, onlineConfig]);

  // Separación estricta de capas tectónicas: solo existen cuando el usuario activa el control.
  useEffect(() => {
    const tectonicGroup = tectonicGroupRef.current;
    const tectonicSvg = tectonicSvgRef.current;
    if (!tectonicGroup || !tectonicSvg) return;
    tectonicGroup.clearLayers();

    if (!showTectonics || !tectonicData) return;

    geoJsonInPane(tectonicData.plates as GeoJsonObject, "tectonicPane", tectonicSvg, {
      color: "#9a3412",
      weight: 0.9,
      opacity: 0.4,
      fillColor: "#c2410c",
      fillOpacity: 0.04,
    }).addTo(tectonicGroup);

    geoJsonInPane(tectonicData.boundaries as GeoJsonObject, "tectonicPane", tectonicSvg, {
      color: "#8c2f15",
      weight: 1.85,
      dashArray: "6 4",
      opacity: 0.88,
    }).addTo(tectonicGroup);
  }, [showTectonics, tectonicData]);

  // Dibujo de epicentros en canvas dentro de epicentersPane.
  useEffect(() => {
    const layerGroup = markersLayerRef.current;
    const renderer = canvasRendererRef.current;
    if (!layerGroup || !renderer) return;

    layerGroup.clearLayers();
    const ordered = [...events].sort((a, b) => a.mag - b.mag);

    for (const ev of ordered) {
      const fill = colorMode === "depth" ? colorForDepth(ev.depthKm) : colorForMagnitude(ev.mag);
      const isStrong = ev.mag >= 6.0;
      const strokeWeight =
        mapZoom <= 4 ? (isStrong ? 1.1 : 0) : mapZoom < 6 ? (ev.mag >= 5.5 ? 0.85 : 0.3) : isStrong ? 1.2 : 0.55;
      const opacityFill =
        mapZoom <= 4 ? (isStrong ? 0.86 : 0.6) : mapZoom < 6 ? (isStrong ? 0.9 : 0.7) : isStrong ? 0.92 : 0.78;
      const marker = L.circleMarker([ev.lat, ev.lon], {
        renderer,
        pane: "epicentersPane",
        radius: radiusForMagnitude(ev.mag, mapZoom),
        color: "#101b2d",
        weight: strokeWeight,
        fillColor: fill,
        fillOpacity: opacityFill,
      });

      marker.bindTooltip(
        `<strong>M ${ev.mag.toFixed(1)}</strong> · ${ev.depthKm.toFixed(1)} km<br/>${escapeHtml(ev.place ?? "Sin lugar")}<br/>${ev.timeUtc.slice(0, 10)} UTC`,
        { direction: "top", sticky: true },
      );

      marker.on("click", (mouseEv) => {
        L.DomEvent.stopPropagation(mouseEv);
        onSelectRef.current(ev);
      });

      marker.addTo(layerGroup);
    }
  }, [events, colorMode, mapZoom]);

  // Resaltado del evento seleccionado siempre por encima de los marcadores.
  useEffect(() => {
    const highlightGroup = highlightLayerRef.current;
    const map = mapRef.current;
    if (!highlightGroup || !map) return;

    highlightGroup.clearLayers();
    if (!selectedEventId) return;

    const selected = events.find((e) => e.id === selectedEventId);
    if (!selected) return;

    L.circleMarker([selected.lat, selected.lon], {
      pane: "highlightPane",
      radius: radiusForMagnitude(selected.mag, mapZoom) + 5,
      color: "#101b2d",
      weight: 2.5,
      fillColor: "#ffffff",
      fillOpacity: 0.28,
      interactive: false,
    }).addTo(highlightGroup);

    // Conservar encuadre inicial sobre Perú/Sudamérica y solo desplazar si el usuario selecciona otro evento.
    if (lastPannedSelectedIdRef.current !== null && lastPannedSelectedIdRef.current !== selectedEventId) {
      const bounds = map.getBounds();
      if (!bounds.contains([selected.lat, selected.lon])) {
        map.panTo([selected.lat, selected.lon], { animate: true });
      }
    }
    lastPannedSelectedIdRef.current = selectedEventId;
  }, [selectedEventId, events, mapZoom]);

  const handleSelectLocalMode = useCallback(() => {
    onlineProbeSeqRef.current += 1;
    onlineErrorsRef.current = 0;
    setOnlineVerifying(false);
    setBaseMode("local");
    setOnlineStatusNote(null);
  }, []);

  const handleSelectOnlineMode = useCallback(() => {
    if (!onlineConfig.configured) return;
    if (!isBrowserOnline) {
      setOnlineStatusNote(
        "El navegador indica estado sin conexión. Se mantiene la cartografía local Natural Earth 50m.",
      );
      return;
    }
    onlineErrorsRef.current = 0;
    setOnlineStatusNote(null);
    setBaseMode("online");
  }, [onlineConfig, isBrowserOnline]);

  const handleResetSouthAmerica = useCallback(() => {
    if (selectedCountryAdm0Ref.current) {
      onSelectCountryRef.current?.(null);
    }
    mapRef.current?.setView(SOUTH_AMERICA_CENTER, SOUTH_AMERICA_ZOOM, { animate: true });
  }, []);

  const handleFitQueryWindow = useCallback(() => {
    mapRef.current?.fitBounds(queryBounds, { padding: [16, 16], animate: true });
  }, [queryBounds]);

  const baseBadgeLabel =
    baseMode === "online" && onlineConfig.configured
      ? onlineVerifying
        ? "Probando transporte online… (base local Natural Earth activa)"
        : "Proveedor online externo activo (sin verificación visual) · Natural Earth 50m debajo"
      : onlineConfig.configured
        ? "Base local verificada · Natural Earth 50m (SHA-256 OK)"
        : "Base local verificada · Natural Earth 50m · Online no configurado";

  return (
    <div className="map-card">
      <div className="map-toolbar">
        <div className="map-toolbar-group" role="group" aria-label="Colorear epicentros por">
          <span className="toolbar-label">Colorear por:</span>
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

        <div className="map-toolbar-group" role="group" aria-label="Capas tectónicas">
          <span className="toolbar-label">Capas:</span>
          <button
            type="button"
            className={`chip-btn ${showTectonics ? "active" : ""}`}
            aria-pressed={showTectonics}
            disabled={tectonicsLoading}
            onClick={() => setShowTectonics((prev) => !prev)}
          >
            {tectonicsLoading
              ? "Cargando tectónica…"
              : showTectonics
                ? "Ocultar placas y límites"
                : "Placas y límites tectónicos"}
          </button>
        </div>

        <div className="map-toolbar-group" role="group" aria-label="Cartografía base">
          <span className="toolbar-label">Cartografía:</span>
          <button
            type="button"
            className={`chip-btn ${baseMode === "local" ? "active" : ""}`}
            aria-pressed={baseMode === "local"}
            onClick={handleSelectLocalMode}
          >
            Mapa local
          </button>
          <button
            type="button"
            className={`chip-btn ${baseMode === "online" ? "active" : ""}`}
            aria-pressed={baseMode === "online"}
            disabled={!onlineConfig.configured || !isBrowserOnline}
            title={
              !onlineConfig.configured
                ? onlineConfig.reason
                : !isBrowserOnline
                  ? "Navegador sin conexión"
                  : "Activar teselas de detalle online"
            }
            onClick={handleSelectOnlineMode}
          >
            {onlineConfig.configured ? "Mapa online" : "Online (no configurado)"}
          </button>
        </div>

        <div className="map-toolbar-group" role="group" aria-label="Encuadre geográfico">
          <button type="button" className="chip-btn" onClick={handleResetSouthAmerica}>
            Volver a Sudamérica
          </button>
          <button type="button" className="chip-btn" onClick={handleFitQueryWindow}>
            Ventana USGS
          </button>
        </div>
      </div>

      <div className="map-status-bar" role="status" aria-live="polite">
        <span className={`map-base-pill ${baseMode === "online" ? "is-online" : "is-local"}`}>
          {baseBadgeLabel}
        </span>
        <span className="map-coverage-tag mono">
          Región USGS: lat [{manifest.coverage.minLatitude}°, {manifest.coverage.maxLatitude}°] · lon [
          {manifest.coverage.minLongitude}°, {manifest.coverage.maxLongitude}°]
        </span>
      </div>

      {onlineStatusNote && (
        <div className="map-notice" role="status">
          {onlineStatusNote}
        </div>
      )}

      {localBasemapError && (
        <div className="map-notice error" role="alert">
          {localBasemapError}
        </div>
      )}

      {tectonicsError && (
        <div className="map-notice error" role="alert">
          {tectonicsError}
        </div>
      )}

      {/* Separación estructural: React modifica clases únicamente en .leaflet-stage; Leaflet posee containerRef sin reescrituras */}
      <div
        className={`leaflet-stage ${baseMode === "online" ? "base-online" : "base-local"}`}
        data-basemap-mode={baseMode}
      >
        <div
          ref={containerRef}
          className="leaflet-host"
          aria-label="Mapa interactivo de eventos sísmicos históricos del catálogo USGS ComCat"
        />
      </div>

      <div className="map-legend">
        {colorMode === "depth" ? (
          <div className="legend-items">
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#d95f02" }} /> Superficial (&lt; 70 km)
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#2563eb" }} /> Intermedia (70–300 km)
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#6d28d9" }} /> Profunda (≥ 300 km)
            </span>
          </div>
        ) : (
          <div className="legend-items">
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#0f766e" }} /> M 4.5–4.9
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#d97706" }} /> M 5.0–5.9
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#d95f02" }} /> M 6.0–6.9
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#9b0d3d" }} /> M ≥ 7.0
            </span>
          </div>
        )}

        <div className="legend-geo-items">
          <span className="legend-item">
            <span className="legend-line base-border" /> Costas y fronteras (Natural Earth 50m)
          </span>
          <span className="legend-item">
            <span className="legend-line usgs-box" /> Ventana de consulta USGS
          </span>
          {showTectonics && (
            <span className="legend-item">
              <span className="legend-line tectonic-line" /> Placas y límites tectónicos (Hasterok et al., 2022)
            </span>
          )}
        </div>

        <span className="legend-note">
          Radio proporcional a la magnitud · Perú y países vecinos destacados en cartografía base independiente
        </span>
      </div>
    </div>
  );
}
