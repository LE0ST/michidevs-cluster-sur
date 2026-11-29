import fs from "node:fs";
import path from "node:path";
import type { FeatureCollection } from "geojson";
import { describe, expect, it } from "vitest";
import type { ReferenceV1, SeismicEvent } from "../../src/domain/catalog";
import {
  buildGeographicIndex,
  classifyPointGeography,
  distanceToCountryBorderKm,
  filterEventsByGeography,
  haversineKm,
  prepareCountryGeometries,
  summarizeGeoCounts,
} from "../../src/domain/geoFilter";
import { verifyReference } from "../../src/domain/scientific-engine";

function syntheticCollection(): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { adm0: "AAA", name: "Alpha", nameEs: "Alfa" },
        geometry: {
          type: "Polygon",
          coordinates: [
            // Cuadrado exterior 0..2 x 0..2 con hueco interior 0.6..1.4 x 0.6..1.4
            [
              [0, 0],
              [2, 0],
              [2, 2],
              [0, 2],
              [0, 0],
            ],
            [
              [0.6, 0.6],
              [0.6, 1.4],
              [1.4, 1.4],
              [1.4, 0.6],
              [0.6, 0.6],
            ],
          ],
        },
      },
      {
        type: "Feature",
        properties: { adm0: "BBB", name: "Beta", nameEs: "Beta" },
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [2, 0],
                [4, 0],
                [4, 2],
                [2, 2],
                [2, 0],
              ],
            ],
            // Isla separada
            [
              [
                [5, 0.2],
                [5.5, 0.2],
                [5.5, 0.7],
                [5, 0.7],
                [5, 0.2],
              ],
            ],
          ],
        },
      },
    ],
  };
}

describe("Módulo puro geoFilter — Point-in-Polygon, MultiPolygon, huecos y proximidad costera", () => {
  it("maneja interior, huecos excluidos, islas en MultiPolygon, empate en frontera y franja 200 km", () => {
    const countries = prepareCountryGeometries(syntheticCollection());

    // Interior de AAA
    expect(classifyPointGeography(0.3, 0.3, countries)).toMatchObject({
      band: "inland",
      adm0: "AAA",
      distanceKm: 0,
    });

    // Dentro del hueco de AAA (no debe contar como tierra firme de AAA; su borde está dentro de 200 km)
    const inHole = classifyPointGeography(1.0, 1.0, countries);
    expect(inHole.band).toBe("coastal_200km");
    expect(inHole.adm0).toBe("AAA");

    // Isla del MultiPolygon de BBB
    expect(classifyPointGeography(5.2, 0.4, countries)).toMatchObject({
      band: "inland",
      adm0: "BBB",
      distanceKm: 0,
    });

    // Empate exacto sobre frontera x = 2 entre AAA y BBB -> desempate determinista por adm0 ascendente ("AAA")
    expect(classifyPointGeography(2.0, 1.0, countries)).toMatchObject({
      band: "inland",
      adm0: "AAA",
    });

    // Punto costero ~0.5° (~55 km) fuera de la isla de BBB -> coastal_200km asignado a BBB
    const coastal = classifyPointGeography(6.0, 0.45, countries);
    expect(coastal.band).toBe("coastal_200km");
    expect(coastal.adm0).toBe("BBB");
    expect(coastal.distanceKm!).toBeGreaterThan(40);
    expect(coastal.distanceKm!).toBeLessThan(80);

    // Punto lejano (> 200 km de cualquier país) -> outside_200km
    const offshore = classifyPointGeography(10.0, 0.45, countries);
    expect(offshore).toMatchObject({
      band: "outside_200km",
      adm0: null,
    });
  });

  it("particiona los 1,901 eventos reales sin pérdida ni duplicación y preserva hashes científicos", async () => {
    const root = process.cwd();
    const events = JSON.parse(
      fs.readFileSync(path.join(root, "data/events.json"), "utf-8"),
    ) as readonly SeismicEvent[];
    const reference = JSON.parse(
      fs.readFileSync(path.join(root, "data/reference.json"), "utf-8"),
    ) as ReferenceV1;
    const countries = JSON.parse(
      fs.readFileSync(path.join(root, "public/basemap/americas-countries.geojson"), "utf-8"),
    ) as FeatureCollection;

    expect(events).toHaveLength(1901);

    const index = buildGeographicIndex(events, countries);
    const summary = summarizeGeoCounts(events, index);

    // Partición exclusiva exacta: ningún evento se pierde ni se duplica.
    expect(summary.total).toBe(1901);
    expect(summary.inlandTotal + summary.coastalTotal + summary.outside200km).toBe(1901);

    // Suma directa de todos los países debe coincidir exactamente con inlandTotal y coastalTotal.
    let sumInland = 0;
    let sumCoastal = 0;
    for (const c of summary.sortedCountries) {
      sumInland += c.inland;
      sumCoastal += c.coastal200km;
      expect(c.totalWithCoastal).toBe(c.inland + c.coastal200km);
    }
    expect(sumInland).toBe(summary.inlandTotal);
    expect(sumCoastal).toBe(summary.coastalTotal);

    // Verificar filtros específicos reales (Perú, México, Chile, fuera de franja)
    const peruLand = filterEventsByGeography(events, { scope: "country", adm0: "PER", includeCoastal200km: false }, index);
    const peruAll = filterEventsByGeography(events, { scope: "country", adm0: "PER", includeCoastal200km: true }, index);
    const peruStats = summary.byCountry.get("PER");
    expect(peruStats).toBeDefined();
    expect(peruLand).toHaveLength(peruStats!.inland);
    expect(peruAll).toHaveLength(peruStats!.totalWithCoastal);
    expect(peruAll.length).toBeGreaterThan(peruLand.length);

    // Comparación informativa frente a texto place USGS para Perú (sin usar place como filtro).
    const usgsPeruMentions = events.filter((ev) => (ev.place ?? "").toLowerCase().includes("peru")).length;
    expect(usgsPeruMentions).toBeGreaterThan(100);
    expect(peruAll.length).toBeGreaterThanOrEqual(190);

    const mexAll = filterEventsByGeography(events, { scope: "country", adm0: "MEX", includeCoastal200km: true }, index);
    const chlAll = filterEventsByGeography(events, { scope: "country", adm0: "CHL", includeCoastal200km: true }, index);
    const outside = filterEventsByGeography(events, { scope: "outside_200km" }, index);
    expect(mexAll.length).toBeGreaterThan(150);
    expect(chlAll.length).toBeGreaterThan(200);
    expect(outside).toHaveLength(summary.outside200km);

    // Filtrar geográficamente no altera el arreglo original ni los hashes científicos del catálogo completo.
    const refCheck = await verifyReference(events, reference);
    expect(refCheck.verified).toBe(true);
    expect(refCheck.actual.integrity.recordsHash).toBe(reference.integrity.recordsHash);
    expect(refCheck.actual.integrity.aggregatesHash).toBe(reference.integrity.aggregatesHash);

    // Reproducción auditable de conteos sobre Natural Earth 50m y verificación de ausencia de cortes por recorte BBOX.
    expect(summary.inlandTotal).toBe(851);
    expect(summary.coastalTotal).toBe(642);
    expect(summary.outside200km).toBe(408);
    expect(peruStats!.inland).toBe(126);
    expect(peruStats!.coastal200km).toBe(68);
    expect(peruStats!.totalWithCoastal).toBe(194);
  });

  it("cubre umbral exacto de 200 km, empates equidistantes offshore, vértices, segmentos degenerados y latitud alta", () => {
    const edgeCollection: FeatureCollection = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { adm0: "ZET", name: "Zeta", nameEs: "Zeta" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [0, 0],
                [0, 0], // vértice duplicado (segmento degenerado)
                [2, 0],
                [2, 2],
                [0, 2],
                [0, 0],
              ],
            ],
          },
        },
        {
          type: "Feature",
          properties: { adm0: "ALP", name: "Alpha", nameEs: "Alfa" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [4, 0],
                [6, 0],
                [6, 2],
                [4, 2],
                [4, 0],
              ],
            ],
          },
        },
        {
          type: "Feature",
          properties: { adm0: "POL", name: "Polar", nameEs: "Polar" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-10, 60],
                [-8, 60],
                [-8, 62],
                [-10, 62],
                [-10, 60],
              ],
            ],
          },
        },
      ],
    };

    const countries = prepareCountryGeometries(edgeCollection);
    // Orden ASCII determinista por adm0: ALP, POL, ZET
    expect(countries.map((c) => c.adm0)).toEqual(["ALP", "POL", "ZET"]);

    // Punto exactamente sobre vértice de ZET -> inland
    expect(classifyPointGeography(0, 0, countries)).toMatchObject({
      band: "inland",
      adm0: "ZET",
      distanceKm: 0,
    });

    // Equidistante en mar entre ZET (x=2) y ALP (x=4) en x=3 -> empate exacto resuelto a favor de ALP (orden ASCII)
    const tiePoint = classifyPointGeography(3.0, 1.0, countries);
    expect(tiePoint.band).toBe("coastal_200km");
    expect(tiePoint.adm0).toBe("ALP");

    // Umbral exacto 200 km: justo <= 200 km vs > 200 km desde x=6, y=1 (borde este de ALP)
    const kmPerDegLonEq = haversineKm(6, 1, 7, 1);
    const deltaInside = 199.9 / kmPerDegLonEq;
    const deltaOutside = 200.1 / kmPerDegLonEq;
    expect(classifyPointGeography(6 + deltaInside, 1, countries).band).toBe("coastal_200km");
    expect(classifyPointGeography(6 + deltaOutside, 1, countries).band).toBe("outside_200km");

    // Compensación cosLat en latitud alta (61° N): 1° lon ≈ 53.9 km (<< 111 km)
    const pol = countries.find((c) => c.adm0 === "POL")!;
    const distHighLat = distanceToCountryBorderKm(-7.0, 61.0, pol);
    expect(distHighLat).toBeGreaterThan(45);
    expect(distHighLat).toBeLessThan(65);
  });
});
