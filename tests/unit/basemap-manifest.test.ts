import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { BasemapManifest, LocalBasemapFile } from "../../src/data/basemapLoader";

const BASEMAP_DIR = path.resolve(process.cwd(), "public", "basemap");

describe("Cartografía base local Natural Earth 50m (public/basemap)", () => {
  it("verifica tamaño y SHA-256 exacto de los tres GeoJSON y procedencia de Dominio Público", async () => {
    const manifest = JSON.parse(
      await fs.readFile(path.join(BASEMAP_DIR, "basemap-manifest.json"), "utf-8"),
    ) as BasemapManifest;

    expect(manifest.schemaVersion).toBe("1.0");
    expect(manifest.license).toBe("Public Domain");
    expect(manifest.source).toContain("Natural Earth 50m");

    const expectedFiles: readonly LocalBasemapFile[] = [
      "americas-countries.geojson",
      "americas-coastline.geojson",
      "americas-borders.geojson",
    ];

    for (const file of expectedFiles) {
      const bytes = await fs.readFile(path.join(BASEMAP_DIR, file));
      const digest = manifest.files[file];
      expect(bytes.byteLength).toBe(digest.sizeBytes);
      const actualSha = crypto.createHash("sha256").update(bytes).digest("hex");
      expect(actualSha).toBe(digest.sha256);
    }
  });

  it("incluye Perú y países vecinos requeridos con etiquetas y coordenadas válidas", async () => {
    const countries = JSON.parse(
      await fs.readFile(path.join(BASEMAP_DIR, "americas-countries.geojson"), "utf-8"),
    ) as {
      type: string;
      features: Array<{
        properties: { adm0: string; nameEs: string; labelLat: number; labelLon: number };
      }>;
    };

    expect(countries.type).toBe("FeatureCollection");
    const byCode = new Map(countries.features.map((f) => [f.properties.adm0, f.properties]));

    for (const [code, expectedName] of [
      ["PER", "Perú"],
      ["ECU", "Ecuador"],
      ["COL", "Colombia"],
      ["BRA", "Brasil"],
      ["BOL", "Bolivia"],
      ["CHL", "Chile"],
    ] as const) {
      const entry = byCode.get(code);
      expect(entry).toBeDefined();
      expect(entry?.nameEs).toBe(expectedName);
      expect(Number.isFinite(entry?.labelLat)).toBe(true);
      expect(Number.isFinite(entry?.labelLon)).toBe(true);
    }

    // Verifica además que Guayana Francesa (FRA) conserve etiqueta regional en Sudamérica y no en Europa.
    const fg = byCode.get("FRA");
    expect(fg?.nameEs).toBe("Guayana Francesa");
    expect(fg?.labelLon).toBeLessThan(-40);
  });
});
