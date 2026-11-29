import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon, Position } from "geojson";
import type { GeoFilterSelection, SeismicEvent } from "../types/app";

export const COASTAL_PROXIMITY_KM = 200;
const EARTH_RADIUS_KM = 6371;
const BOUNDARY_EPSILON = 1e-10;

export type GeoClassificationBand = "inland" | "coastal_200km" | "outside_200km";

export interface CountryPolygonEntry {
  readonly adm0: string;
  readonly name: string;
  readonly nameEs: string;
  readonly polygons: readonly (readonly (readonly Position[])[])[];
  readonly bbox: readonly [minLon: number, minLat: number, maxLon: number, maxLat: number];
}

export interface EventGeoClassification {
  readonly eventId: string;
  readonly band: GeoClassificationBand;
  readonly adm0: string | null;
  readonly countryNameEs: string | null;
  readonly distanceKm: number | null;
}

export interface CountryGeoCount {
  readonly adm0: string;
  readonly nameEs: string;
  readonly inland: number;
  readonly coastal200km: number;
  readonly totalWithCoastal: number;
}

export interface GeoSummaryCounts {
  readonly total: number;
  readonly inlandTotal: number;
  readonly coastalTotal: number;
  readonly outside200km: number;
  readonly byCountry: ReadonlyMap<string, CountryGeoCount>;
  readonly sortedCountries: readonly CountryGeoCount[];
}

export interface GeographicIndex {
  readonly countries: readonly CountryPolygonEntry[];
  readonly countriesByCode: ReadonlyMap<string, CountryPolygonEntry>;
  readonly classifications: ReadonlyMap<string, EventGeoClassification>;
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function extractPolygons(geometry: Geometry | null | undefined): readonly (readonly (readonly Position[])[])[] {
  if (!geometry) return [];
  if (geometry.type === "Polygon") {
    return [(geometry as Polygon).coordinates];
  }
  if (geometry.type === "MultiPolygon") {
    return (geometry as MultiPolygon).coordinates;
  }
  return [];
}

/** Construye el catálogo geométrico ordenado determinísticamente por código adm0. */
export function prepareCountryGeometries(collection: FeatureCollection): readonly CountryPolygonEntry[] {
  const entries: CountryPolygonEntry[] = [];

  for (const feature of collection.features as readonly Feature[]) {
    const props = (feature.properties ?? {}) as Record<string, unknown>;
    const adm0 = typeof props.adm0 === "string" ? props.adm0.trim() : "";
    if (!adm0) continue;
    const polygons = extractPolygons(feature.geometry);
    if (polygons.length === 0) continue;

    let minLon = Infinity;
    let minLat = Infinity;
    let maxLon = -Infinity;
    let maxLat = -Infinity;

    for (const poly of polygons) {
      const outer = poly[0];
      if (!outer) continue;
      for (const pos of outer) {
        const lon = pos[0];
        const lat = pos[1];
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }

    if (!Number.isFinite(minLon)) continue;

    const name = typeof props.name === "string" ? props.name : adm0;
    const nameEs = typeof props.nameEs === "string" ? props.nameEs : name;

    entries.push({
      adm0,
      name,
      nameEs,
      polygons,
      bbox: [minLon, minLat, maxLon, maxLat],
    });
  }

  return entries.sort((a, b) => compareAscii(a.adm0, b.adm0));
}

function isPointOnSegment(lon: number, lat: number, a: Position, b: Position): boolean {
  const ax = a[0];
  const ay = a[1];
  const bx = b[0];
  const by = b[1];

  const minX = Math.min(ax, bx) - BOUNDARY_EPSILON;
  const maxX = Math.max(ax, bx) + BOUNDARY_EPSILON;
  const minY = Math.min(ay, by) - BOUNDARY_EPSILON;
  const maxY = Math.max(ay, by) + BOUNDARY_EPSILON;
  if (lon < minX || lon > maxX || lat < minY || lat > maxY) {
    return false;
  }

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= BOUNDARY_EPSILON * BOUNDARY_EPSILON) {
    return Math.hypot(lon - ax, lat - ay) <= BOUNDARY_EPSILON;
  }

  const cross = Math.abs((lon - ax) * dy - (lat - ay) * dx);
  return cross / Math.sqrt(lenSq) <= BOUNDARY_EPSILON;
}

/** Ray casting sobre anillo GeoJSON cerrado o abierto, considerando borde como interior. */
export function isPointInRing(lon: number, lat: number, ring: readonly Position[]): boolean {
  if (ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (isPointOnSegment(lon, lat, a, b)) {
      return true;
    }
    const yi = a[1];
    const yj = b[1];
    const xi = a[0];
    const xj = b[0];
    const intersects = (yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

/** Evalúa pertenencia terrestre soportando MultiPolygon (islas) y excluyendo huecos interiores. */
export function isPointInCountry(lon: number, lat: number, country: CountryPolygonEntry): boolean {
  const [minLon, minLat, maxLon, maxLat] = country.bbox;
  if (
    lon < minLon - BOUNDARY_EPSILON ||
    lon > maxLon + BOUNDARY_EPSILON ||
    lat < minLat - BOUNDARY_EPSILON ||
    lat > maxLat + BOUNDARY_EPSILON
  ) {
    return false;
  }

  for (const poly of country.polygons) {
    const outer = poly[0];
    if (!outer || !isPointInRing(lon, lat, outer)) {
      continue;
    }
    let inHole = false;
    for (let h = 1; h < poly.length; h += 1) {
      const hole = poly[h];
      if (hole && isPointInRing(lon, lat, hole)) {
        // Si cae exactamente sobre el borde interior del hueco, continúa considerándose fuera del terreno sólido salvo borde exterior.
        inHole = true;
        break;
      }
    }
    if (!inHole) {
      return true;
    }
  }
  return false;
}

export function haversineKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const toRad = Math.PI / 180;
  const p1 = lat1 * toRad;
  const p2 = lat2 * toRad;
  const dp = (lat2 - lat1) * toRad;
  const dl = (lon2 - lon1) * toRad;
  const sinDp = Math.sin(dp / 2);
  const sinDl = Math.sin(dl / 2);
  const a = sinDp * sinDp + Math.cos(p1) * Math.cos(p2) * sinDl * sinDl;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function pointToSegmentKm(lon: number, lat: number, a: Position, b: Position): number {
  const ax = a[0];
  const ay = a[1];
  const bx = b[0];
  const by = b[1];

  const cosLat = Math.max(0.15, Math.cos(((lat + (ay + by) * 0.5) * 0.5 * Math.PI) / 180));
  const dx = (bx - ax) * cosLat;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq <= 1e-14) {
    return haversineKm(lon, lat, ax, ay);
  }

  const px = (lon - ax) * cosLat;
  const py = lat - ay;
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / lenSq));
  const closestLon = ax + t * (bx - ax);
  const closestLat = ay + t * (by - ay);
  return haversineKm(lon, lat, closestLon, closestLat);
}

/** Distancia mínima en km desde (lon, lat) al borde de los anillos exteriores/huecos del país. */
export function distanceToCountryBorderKm(lon: number, lat: number, country: CountryPolygonEntry): number {
  let minKm = Infinity;
  for (const poly of country.polygons) {
    for (const ring of poly) {
      if (ring.length < 2) continue;
      for (let i = 0; i < ring.length - 1; i += 1) {
        const d = pointToSegmentKm(lon, lat, ring[i], ring[i + 1]);
        if (d < minKm) minKm = d;
      }
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first && last && (first[0] !== last[0] || first[1] !== last[1])) {
        const d = pointToSegmentKm(lon, lat, last, first);
        if (d < minKm) minKm = d;
      }
    }
  }
  return minKm;
}

/** Clasifica exclusivamente un punto geográfico en territorio terrestre, proximidad costera <=200 km u océano/exterior. */
export function classifyPointGeography(
  lon: number,
  lat: number,
  countries: readonly CountryPolygonEntry[],
  maxCoastalKm: number = COASTAL_PROXIMITY_KM,
): Omit<EventGeoClassification, "eventId"> {
  // 1. Territorio terrestre (Países ordenados por adm0 ascendente garantizan desempate determinista en frontera).
  for (const country of countries) {
    if (isPointInCountry(lon, lat, country)) {
      return {
        band: "inland",
        adm0: country.adm0,
        countryNameEs: country.nameEs,
        distanceKm: 0,
      };
    }
  }

  // 2. Proximidad costera <= maxCoastalKm al país más cercano (criterio espacial puro, no jurisdicción).
  const padLat = maxCoastalKm / 111 + 0.5;
  const padLon = maxCoastalKm / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180))) + 0.5;

  let bestCountry: CountryPolygonEntry | null = null;
  let bestDistance = Infinity;

  for (const country of countries) {
    const [minLon, minLat, maxLon, maxLat] = country.bbox;
    if (lon < minLon - padLon || lon > maxLon + padLon || lat < minLat - padLat || lat > maxLat + padLat) {
      continue;
    }
    const dist = distanceToCountryBorderKm(lon, lat, country);
    if (
      dist < bestDistance - 1e-9 ||
      (Math.abs(dist - bestDistance) <= 1e-9 && bestCountry && compareAscii(country.adm0, bestCountry.adm0) < 0)
    ) {
      bestDistance = dist;
      bestCountry = country;
    }
  }

  if (bestCountry && bestDistance <= maxCoastalKm) {
    return {
      band: "coastal_200km",
      adm0: bestCountry.adm0,
      countryNameEs: bestCountry.nameEs,
      distanceKm: bestDistance,
    };
  }

  return {
    band: "outside_200km",
    adm0: null,
    countryNameEs: null,
    distanceKm: bestCountry ? bestDistance : null,
  };
}

/** Precalcula la clasificación geográfica inmutable para todos los eventos del catálogo. */
export function buildGeographicIndex(
  events: readonly SeismicEvent[],
  countryCollection: FeatureCollection,
  maxCoastalKm: number = COASTAL_PROXIMITY_KM,
): GeographicIndex {
  const countries = prepareCountryGeometries(countryCollection);
  const countriesByCode = new Map<string, CountryPolygonEntry>();
  for (const c of countries) {
    countriesByCode.set(c.adm0, c);
  }

  const classifications = new Map<string, EventGeoClassification>();
  for (const ev of events) {
    const res = classifyPointGeography(ev.lon, ev.lat, countries, maxCoastalKm);
    classifications.set(ev.id, { eventId: ev.id, ...res });
  }

  return { countries, countriesByCode, classifications };
}

/** Filtra los eventos según la selección geográfica sin mutar los registros originales. */
export function filterEventsByGeography(
  events: readonly SeismicEvent[],
  selection: GeoFilterSelection,
  index: GeographicIndex | null,
): readonly SeismicEvent[] {
  if (!index || selection.scope === "all") {
    return events;
  }

  if (selection.scope === "outside_200km") {
    return events.filter((ev) => index.classifications.get(ev.id)?.band === "outside_200km");
  }

  return events.filter((ev) => {
    const info = index.classifications.get(ev.id);
    if (!info || info.adm0 !== selection.adm0) return false;
    if (selection.includeCoastal200km) {
      return info.band === "inland" || info.band === "coastal_200km";
    }
    return info.band === "inland";
  });
}

/** Calcula dinámicamente los conteos exactos por país y categoría sobre un conjunto de eventos. */
export function summarizeGeoCounts(
  events: readonly SeismicEvent[],
  index: GeographicIndex | null,
): GeoSummaryCounts {
  const byCountry = new Map<string, CountryGeoCount>();
  if (!index) {
    return {
      total: events.length,
      inlandTotal: 0,
      coastalTotal: 0,
      outside200km: 0,
      byCountry,
      sortedCountries: [],
    };
  }

  let inlandTotal = 0;
  let coastalTotal = 0;
  let outside200km = 0;

  for (const ev of events) {
    const info = index.classifications.get(ev.id);
    if (!info || info.band === "outside_200km" || !info.adm0) {
      outside200km += 1;
      continue;
    }

    const prev = byCountry.get(info.adm0) ?? {
      adm0: info.adm0,
      nameEs: info.countryNameEs ?? info.adm0,
      inland: 0,
      coastal200km: 0,
      totalWithCoastal: 0,
    };

    if (info.band === "inland") {
      inlandTotal += 1;
      byCountry.set(info.adm0, {
        ...prev,
        inland: prev.inland + 1,
        totalWithCoastal: prev.totalWithCoastal + 1,
      });
    } else {
      coastalTotal += 1;
      byCountry.set(info.adm0, {
        ...prev,
        coastal200km: prev.coastal200km + 1,
        totalWithCoastal: prev.totalWithCoastal + 1,
      });
    }
  }

  const sortedCountries = Array.from(byCountry.values()).sort(
    (a, b) => b.totalWithCoastal - a.totalWithCoastal || compareAscii(a.nameEs, b.nameEs),
  );

  return {
    total: events.length,
    inlandTotal,
    coastalTotal,
    outside200km,
    byCountry,
    sortedCountries,
  };
}
