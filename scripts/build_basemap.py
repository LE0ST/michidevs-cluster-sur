#!/usr/bin/env python3
"""Construye la cartografía base local determinista desde Natural Earth 50m (Dominio Público).

Descarga los tres conjuntos vectoriales 50m de Natural Earth desde el repositorio oficial
nvkelso/natural-earth-vector, filtra geometrías a la región extendida de las Américas y el
Pacífico oriental, redondea coordenadas a 3 decimales (~110 m), elimina vértices consecutivos
duplicados y genera un manifiesto con hashes SHA-256 reproducibles en public/basemap/.
"""

from __future__ import annotations

import hashlib
import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "public" / "basemap"

BASE_RAW_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson"
TERMS_URL = "https://www.naturalearthdata.com/about/terms-of-use/"
REPO_URL = "https://github.com/nvkelso/natural-earth-vector"

# Región extendida: cubre toda Sudamérica, Centroamérica, Caribe, Norteamérica y Pacífico oriental.
BBOX = {
    "minLon": -140.0,
    "maxLon": -20.0,
    "minLat": -60.0,
    "maxLat": 52.0,
}

# Países/territorios esperados con nombre en español explícito como respaldo o corrección local.
SPANISH_NAMES: dict[str, str] = {
    "PER": "Perú",
    "ECU": "Ecuador",
    "COL": "Colombia",
    "BRA": "Brasil",
    "BOL": "Bolivia",
    "CHL": "Chile",
    "ARG": "Argentina",
    "URY": "Uruguay",
    "PRY": "Paraguay",
    "VEN": "Venezuela",
    "GUY": "Guyana",
    "SUR": "Surinam",
    "FRA": "Guayana Francesa",
    "PAN": "Panamá",
    "CRI": "Costa Rica",
    "NIC": "Nicaragua",
    "HND": "Honduras",
    "SLV": "El Salvador",
    "GTM": "Guatemala",
    "BLZ": "Belice",
    "MEX": "México",
    "CUB": "Cuba",
    "HTI": "Haití",
    "DOM": "República Dominicana",
    "JAM": "Jamaica",
    "PRI": "Puerto Rico",
    "BHS": "Bahamas",
    "TTO": "Trinidad y Tobago",
    "USA": "Estados Unidos",
    "CAN": "Canadá",
}

REQUIRED_SOUTH_AMERICA = ("PER", "ECU", "COL", "BRA", "BOL", "CHL")

SOURCE_FILES = {
    "countries": "ne_50m_admin_0_countries.geojson",
    "coastline": "ne_50m_coastline.geojson",
    "borders": "ne_50m_admin_0_boundary_lines_land.geojson",
}


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def point_in_bbox(lon: float, lat: float) -> bool:
    return BBOX["minLon"] <= lon <= BBOX["maxLon"] and BBOX["minLat"] <= lat <= BBOX["maxLat"]


def coords_bbox(points: list[list[float]]) -> tuple[float, float, float, float]:
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    return min(xs), min(ys), max(xs), max(ys)


def bbox_intersects(bbox: tuple[float, float, float, float]) -> bool:
    min_x, min_y, max_x, max_y = bbox
    # Evitar anillos que cruzan el antimeridiano abarcando casi 360 grados.
    if max_x - min_x > 180.0:
        return False
    return not (
        max_x < BBOX["minLon"]
        or min_x > BBOX["maxLon"]
        or max_y < BBOX["minLat"]
        or min_y > BBOX["maxLat"]
    )


def simplify_line(points: list[list[float]], close_ring: bool = False) -> list[list[float]]:
    rounded: list[list[float]] = []
    for pt in points:
        lon = round(float(pt[0]), 3)
        lat = round(float(pt[1]), 3)
        if not rounded or rounded[-1][0] != lon or rounded[-1][1] != lat:
            rounded.append([lon, lat])
    if close_ring and rounded:
        if rounded[0] != rounded[-1]:
            rounded.append([rounded[0][0], rounded[0][1]])
        if len(rounded) < 4:
            return []
    elif len(rounded) < 2:
        return []
    return rounded


def filter_polygon_rings(rings: list[list[list[float]]]) -> list[list[list[float]]] | None:
    if not rings:
        return None
    outer = simplify_line(rings[0], close_ring=True)
    if not outer:
        return None
    if not bbox_intersects(coords_bbox(outer)):
        return None
    kept = [outer]
    for hole in rings[1:]:
        cleaned = simplify_line(hole, close_ring=True)
        if cleaned:
            kept.append(cleaned)
    return kept


def polygon_centroid(rings: list[list[list[float]]]) -> tuple[float, float]:
    outer = rings[0]
    pts = outer[:-1] if len(outer) > 1 and outer[0] == outer[-1] else outer
    lon = sum(p[0] for p in pts) / len(pts)
    lat = sum(p[1] for p in pts) / len(pts)
    return round(lon, 3), round(lat, 3)


def largest_polygon_centroid(polygons: list[list[list[list[float]]]]) -> tuple[float, float]:
    def span_score(poly: list[list[list[float]]]) -> float:
        min_x, min_y, max_x, max_y = coords_bbox(poly[0])
        return (max_x - min_x) * (max_y - min_y)

    best = max(polygons, key=span_score)
    return polygon_centroid(best)


def process_countries(raw_geojson: dict[str, Any]) -> dict[str, Any]:
    features_out: list[dict[str, Any]] = []
    for feat in raw_geojson.get("features", []):
        props = feat.get("properties") or {}
        geom = feat.get("geometry") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates")
        if not coords:
            continue

        kept_polygons: list[list[list[list[float]]]] = []
        if gtype == "Polygon":
            poly = filter_polygon_rings(coords)
            if poly:
                kept_polygons.append(poly)
        elif gtype == "MultiPolygon":
            for poly_coords in coords:
                poly = filter_polygon_rings(poly_coords)
                if poly:
                    kept_polygons.append(poly)

        if not kept_polygons:
            continue

        adm0 = str(props.get("ADM0_A3") or "").strip()
        if adm0 == "ATA":
            continue

        name = str(props.get("NAME") or adm0).strip()
        name_es = SPANISH_NAMES.get(adm0) or str(props.get("NAME_ES") or name).strip()
        subregion = str(props.get("SUBREGION") or "").strip()

        raw_lx = props.get("LABEL_X")
        raw_ly = props.get("LABEL_Y")
        if (
            isinstance(raw_lx, (int, float))
            and isinstance(raw_ly, (int, float))
            and point_in_bbox(float(raw_lx), float(raw_ly))
            and adm0 != "FRA"
        ):
            label_lon = round(float(raw_lx), 3)
            label_lat = round(float(raw_ly), 3)
        else:
            label_lon, label_lat = largest_polygon_centroid(kept_polygons)

        out_geom: dict[str, Any]
        if len(kept_polygons) == 1:
            out_geom = {"type": "Polygon", "coordinates": kept_polygons[0]}
        else:
            out_geom = {"type": "MultiPolygon", "coordinates": kept_polygons}

        features_out.append(
            {
                "type": "Feature",
                "properties": {
                    "adm0": adm0,
                    "name": name,
                    "nameEs": name_es,
                    "subregion": subregion,
                    "labelLat": label_lat,
                    "labelLon": label_lon,
                },
                "geometry": out_geom,
            }
        )

    features_out.sort(key=lambda f: f["properties"]["adm0"])
    return {"type": "FeatureCollection", "features": features_out}


def process_lines(raw_geojson: dict[str, Any]) -> dict[str, Any]:
    features_out: list[dict[str, Any]] = []
    for feat in raw_geojson.get("features", []):
        geom = feat.get("geometry") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates")
        if not coords:
            continue

        kept_lines: list[list[list[float]]] = []
        if gtype == "LineString":
            cleaned = simplify_line(coords, close_ring=False)
            if cleaned and bbox_intersects(coords_bbox(cleaned)):
                kept_lines.append(cleaned)
        elif gtype == "MultiLineString":
            for line_coords in coords:
                cleaned = simplify_line(line_coords, close_ring=False)
                if cleaned and bbox_intersects(coords_bbox(cleaned)):
                    kept_lines.append(cleaned)

        if not kept_lines:
            continue

        out_geom: dict[str, Any]
        if len(kept_lines) == 1:
            out_geom = {"type": "LineString", "coordinates": kept_lines[0]}
        else:
            out_geom = {"type": "MultiLineString", "coordinates": kept_lines}

        features_out.append({"type": "Feature", "properties": {}, "geometry": out_geom})

    return {"type": "FeatureCollection", "features": features_out}


def download_source(filename: str) -> bytes:
    url = f"{BASE_RAW_URL}/{filename}"
    req = urllib.request.Request(url, headers={"User-Agent": "michidevs-cluster-sur-basemap-builder/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def dump_deterministic(obj: Any) -> bytes:
    return (json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    source_meta: dict[str, dict[str, Any]] = {}
    parsed_sources: dict[str, dict[str, Any]] = {}

    for key, filename in SOURCE_FILES.items():
        raw_bytes = download_source(filename)
        source_meta[filename] = {
            "url": f"{BASE_RAW_URL}/{filename}",
            "sizeBytes": len(raw_bytes),
            "sha256": sha256_hex(raw_bytes),
        }
        parsed_sources[key] = json.loads(raw_bytes.decode("utf-8"))

    countries_out = process_countries(parsed_sources["countries"])
    coastline_out = process_lines(parsed_sources["coastline"])
    borders_out = process_lines(parsed_sources["borders"])

    present_codes = {f["properties"]["adm0"] for f in countries_out["features"]}
    missing_sa = [code for code in REQUIRED_SOUTH_AMERICA if code not in present_codes]
    if missing_sa:
        raise RuntimeError(f"Faltan países requeridos en la salida: {missing_sa}")

    outputs = {
        "americas-countries.geojson": dump_deterministic(countries_out),
        "americas-coastline.geojson": dump_deterministic(coastline_out),
        "americas-borders.geojson": dump_deterministic(borders_out),
    }

    files_meta: dict[str, dict[str, Any]] = {}
    for out_name, payload in outputs.items():
        target = OUT_DIR / out_name
        target.write_bytes(payload)
        files_meta[out_name] = {
            "sizeBytes": len(payload),
            "sha256": sha256_hex(payload),
        }

    manifest = {
        "schemaVersion": "1.0",
        "source": "Natural Earth 50m Vector (1:50,000,000)",
        "license": "Public Domain",
        "termsUrl": TERMS_URL,
        "repositoryUrl": REPO_URL,
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "bbox": BBOX,
        "coordinatePrecisionDecimals": 3,
        "featureCounts": {
            "countries": len(countries_out["features"]),
            "coastline": len(coastline_out["features"]),
            "borders": len(borders_out["features"]),
        },
        "sourceFiles": source_meta,
        "files": files_meta,
    }

    manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    (OUT_DIR / "basemap-manifest.json").write_bytes(manifest_bytes)

    total_kb = sum(m["sizeBytes"] for m in files_meta.values()) / 1024.0
    print(f"OK: {len(countries_out['features'])} países, {len(coastline_out['features'])} costas, {len(borders_out['features'])} fronteras ({total_kb:.1f} KiB)")


if __name__ == "__main__":
    main()
