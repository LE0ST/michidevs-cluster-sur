import type { FeatureCollection } from "geojson";
import type { CatalogManifest, LoadedCatalogBundle } from "../types/app";
import { readVerifiedBytes, snapshotUrl } from "./resource";
import { validateCatalog, validateManifest, validateReferenceV1 } from "../domain/validators";

const decoder = new TextDecoder("utf-8", { fatal: true });

async function readVerifiedJson(manifest: CatalogManifest, fileName: string): Promise<unknown> {
  const digest = manifest.files[fileName];
  if (!digest) {
    throw new Error(`El archivo "${fileName}" no está declarado en manifest.json`);
  }
  const bytes = await readVerifiedBytes(snapshotUrl(fileName), digest);
  return JSON.parse(decoder.decode(bytes)) as unknown;
}

export async function loadVerifiedCatalog(): Promise<LoadedCatalogBundle> {
  const manifestUrl = snapshotUrl("manifest.json");
  const response = await fetch(manifestUrl);
  if (!response.ok) {
    throw new Error(`No se pudo cargar manifest.json (HTTP ${response.status})`);
  }
  const manifestRaw = (await response.json()) as unknown;
  const manifest = validateManifest(manifestRaw);

  const [eventsRaw, referenceRaw] = await Promise.all([
    readVerifiedJson(manifest, "events.json"),
    readVerifiedJson(manifest, "reference.json"),
  ]);

  const events = validateCatalog(eventsRaw);
  const reference = validateReferenceV1(referenceRaw);

  if (events.length !== reference.totalEvents || events.length !== manifest.quality.totalEvents) {
    throw new Error(
      `Desajuste de conteos entre manifest (${manifest.quality.totalEvents}), events (${events.length}) y reference (${reference.totalEvents})`,
    );
  }

  return {
    manifest,
    events,
    reference,
    verifiedFiles: ["events.json", "reference.json"],
    loadedAtUtc: new Date().toISOString(),
  };
}

export async function loadVerifiedGeoJson(
  manifest: CatalogManifest,
  fileName: "boundaries.geojson" | "plates.geojson",
): Promise<GeoJSON.FeatureCollection> {
  const parsed = await readVerifiedJson(manifest, fileName);
  if (!parsed || typeof parsed !== "object" || (parsed as { type?: unknown }).type !== "FeatureCollection") {
    throw new Error(`GeoJSON inválido en ${fileName}`);
  }
  return parsed as GeoJSON.FeatureCollection;
}