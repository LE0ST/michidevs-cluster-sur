import type { FeatureCollection } from "geojson";
import { readVerifiedBytes, type FileDigest } from "./resource";

export type LocalBasemapFile =
  | "americas-countries.geojson"
  | "americas-coastline.geojson"
  | "americas-borders.geojson";

export interface BasemapManifest {
  readonly schemaVersion: "1.0";
  readonly source: string;
  readonly license: string;
  readonly termsUrl: string;
  readonly repositoryUrl: string;
  readonly generatedAtUtc: string;
  readonly bbox: {
    readonly minLon: number;
    readonly maxLon: number;
    readonly minLat: number;
    readonly maxLat: number;
  };
  readonly featureCounts: {
    readonly countries: number;
    readonly coastline: number;
    readonly borders: number;
  };
  readonly files: Readonly<Record<LocalBasemapFile, FileDigest>>;
}

export interface LoadedLocalBasemap {
  readonly manifest: BasemapManifest;
  readonly countries: FeatureCollection;
  readonly coastline: FeatureCollection;
  readonly borders: FeatureCollection;
}

const decoder = new TextDecoder("utf-8", { fatal: true });

export function basemapUrl(file: string, base = import.meta.env.BASE_URL): URL {
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return new URL("basemap/" + encodeURIComponent(file), new URL(normalizedBase, document.baseURI));
}

function isFileDigest(value: unknown): value is FileDigest {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.sizeBytes === "number" &&
    Number.isInteger(candidate.sizeBytes) &&
    candidate.sizeBytes > 0 &&
    typeof candidate.sha256 === "string" &&
    /^[0-9a-f]{64}$/.test(candidate.sha256)
  );
}

function validateBasemapManifest(raw: unknown): BasemapManifest {
  if (!raw || typeof raw !== "object") {
    throw new Error("Manifiesto de cartografía base inválido");
  }
  const m = raw as Record<string, unknown>;
  if (m.schemaVersion !== "1.0" || typeof m.source !== "string" || typeof m.license !== "string") {
    throw new Error("Esquema de basemap-manifest.json incompatible");
  }
  const files = m.files as Record<string, unknown> | undefined;
  if (
    !files ||
    !isFileDigest(files["americas-countries.geojson"]) ||
    !isFileDigest(files["americas-coastline.geojson"]) ||
    !isFileDigest(files["americas-borders.geojson"])
  ) {
    throw new Error("Faltan digests válidos en basemap-manifest.json");
  }
  return raw as BasemapManifest;
}

async function readVerifiedBasemapJson(
  manifest: BasemapManifest,
  fileName: LocalBasemapFile,
): Promise<FeatureCollection> {
  const digest = manifest.files[fileName];
  const bytes = await readVerifiedBytes(basemapUrl(fileName), digest);
  const parsed = JSON.parse(decoder.decode(bytes)) as unknown;
  if (!parsed || typeof parsed !== "object" || (parsed as { type?: unknown }).type !== "FeatureCollection") {
    throw new Error(`GeoJSON inválido en cartografía local (${fileName})`);
  }
  return parsed as FeatureCollection;
}

export async function loadVerifiedLocalBasemap(): Promise<LoadedLocalBasemap> {
  const response = await fetch(basemapUrl("basemap-manifest.json"));
  if (!response.ok) {
    throw new Error(`No se pudo cargar basemap-manifest.json (HTTP ${response.status})`);
  }
  const manifestRaw = (await response.json()) as unknown;
  const manifest = validateBasemapManifest(manifestRaw);

  const [countries, coastline, borders] = await Promise.all([
    readVerifiedBasemapJson(manifest, "americas-countries.geojson"),
    readVerifiedBasemapJson(manifest, "americas-coastline.geojson"),
    readVerifiedBasemapJson(manifest, "americas-borders.geojson"),
  ]);

  return {
    manifest,
    countries,
    coastline,
    borders,
  };
}
