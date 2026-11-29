# Avisos de Terceros y Licencias de Datos — Clúster Sur

Este documento distingue explícitamente la licencia del código original desarrollado por el equipo **MichiDevs** respecto de los conjuntos de datos científicos, recursos cartográficos, librerías de código abierto, servicios opcionales de teselas y fuentes de contexto histórico incorporados o referenciados por **Clúster Sur**.

---

## 1. Código fuente propio (MichiDevs)

- **Licencia:** MIT License ([LICENSE](LICENSE)).
- **Alcance:** Aplica únicamente al código fuente y documentación original producidos por el equipo MichiDevs para el Reto 01 de CoAfina 2026. **No** cubre ni modifica las licencias o términos de los conjuntos de datos de terceros ni de los proveedores cartográficos externos listados a continuación.

---

## 2. Catálogo sísmico histórico — USGS ComCat

- **Fuente:** U.S. Geological Survey (USGS), *Comprehensive Earthquake Catalog (ComCat)* — FDSN Event Web Service (`https://earthquake.usgs.gov/fdsnws/event/1/`).
- **Consulta y cobertura exactas:** registradas en [data/manifest.json](data/manifest.json) (ventana `2025-01-01T00:00:00Z` a `2026-11-27T00:00:00Z`, `M >= 4.5`, latitud `-56` a `33`, longitud `-118` a `-34`, `1,901` eventos).
- **Condiciones y créditos:** Material producido por el gobierno federal de EE. UU. en **dominio público** conforme a la política de derechos y créditos del USGS (`https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits`), con crédito expreso al **U.S. Geological Survey** y a las redes sísmicas contribuyentes.
- **Trazabilidad:** Los hashes SHA-256 registrados en `data/manifest.json` verifican la integridad local respecto del corte recibido; no constituyen firma criptográfica oficial del USGS.

---

## 3. Cartografía base local — Natural Earth 50m

- **Fuente:** Natural Earth Vector (`1:50,000,000`, `https://github.com/nvkelso/natural-earth-vector`).
- **Términos de uso:** **Dominio Público** (`https://www.naturalearthdata.com/about/terms-of-use/`).
- **Archivos incluidos y transformaciones:** `public/basemap/americas-countries.geojson` (`57` entidades), `public/basemap/americas-coastline.geojson` (`258` trazos) y `public/basemap/americas-borders.geojson` (`48` fronteras), generados mediante `scripts/build_basemap.py` con recorte al corredor Américas/Pacífico (`[-140, -60, -20, 52]`) y precisión de `3` decimales. Verificados mediante SHA-256 en [public/basemap/basemap-manifest.json](public/basemap/basemap-manifest.json).

---

## 4. Capas tectónicas derivadas (`data/plates.geojson` y `data/boundaries.geojson`)

- **Obra original y cita recomendada:**
  Hasterok, D., Halpin, J. A., Collins, A. S., Hand, M., Kreemer, C., Gard, M. G., & Glorie, S. (2022). *New maps of global geological provinces and tectonic plates*. **Earth-Science Reviews**, 231, 104069. DOI: `https://doi.org/10.1016/j.earscirev.2022.104069`.
- **Depósito oficial con licencia compatible acreditada:**
  Zenodo Record `6586972` (versión 1, `2022-05-28`), DOI: `https://doi.org/10.5281/zenodo.6586972`, archivo `global_tectonics.zip`.
- **Licencia acreditada:** **Creative Commons Attribution 4.0 International (CC BY 4.0)** (`https://creativecommons.org/licenses/by/4.0/`).
- **Modificaciones realizadas sobre el original:**
  - Extracción regional desde los Shapefiles originales (`plates&provinces/plates.shp` y `plates&provinces/boundaries.shp`) al corredor Américas/Pacífico.
  - Conversión de formato Shapefile a GeoJSON: `53` polígonos de placas en `data/plates.geojson` y `118` segmentos de límites en `data/boundaries.geojson`, preservando intactos los nombres de campos y atributos originales (`plate`, `plate_code`, `subplate`, `poly_name`, `plate_type`, `crust_type`, `sea_name`, `domain`, `area`, `plate_ref`, `plate_id`, `id` para placas; `feature_id`, `feature`, `type`, `comment`, `plate1`, `plate2`, `level`, `length` para límites).
- **Verificación de equivalencia y nota de transparencia:**
  El repositorio GitHub de los autores (`https://github.com/dhasterok/global_tectonics`) declara licencia GPL-3.0 para su árbol completo de código y scripts. Sin embargo, la auditoría forense de M2.5-C verificó directamente contra el depósito oficial en **Zenodo `10.5281/zenodo.6586972` (CC BY 4.0)** que:
  - `plates&provinces/plates.dbf` (`210,418` B, SHA-256 `84047837673777fc52ad8af95455f1cb177f784c001ab6e97f304bb0d65ffaef`) y `plates&provinces/plates.shp` (`666,504` B, SHA-256 `36c39d9f3285701f104ec5d5f7ffcd912764fb8cc11d358e52425e95ad176f60`) son idénticos byte a byte entre Zenodo 6586972 y GitHub `main`, y las `53/53` entidades de `data/plates.geojson` coinciden exactamente con registros de `plates.dbf`.
  - `plates&provinces/boundaries.dbf` (`482,214` B, SHA-256 `b3a4d65e1f5b6b0f010700f8d269471cb6b0514a6e5ca63b57c0dccde182ba5c`) es idéntico byte a byte entre Zenodo 6586972 y GitHub `main`, con `118/118` coincidencias exactas de atributos (8/8 campos) en `data/boundaries.geojson`.
  - De los `2,458` vértices de `data/boundaries.geojson`, `2,446` coinciden exactamente con `plates&provinces/boundaries.shp` de Zenodo 6586972 (`0` vértices exclusivos de GitHub; `12` vértices son intersecciones del recorte regional).
- **Exención de garantía:** Las capas derivadas se distribuyen bajo los términos de **CC BY 4.0** sin garantía ni respaldo de los autores originales; si terceros reutilizan estos datos bajo CC BY 4.0 deben conservar la atribución a Hasterok et al. (2022), el enlace a la licencia y la indicación de las modificaciones aquí descritas.

---

## 5. Librerías y herramientas de código abierto

Principales dependencias verificadas en `package.json` y `node_modules`:

| Paquete | Versión | Licencia | Uso en Clúster Sur |
| --- | --- | --- | --- |
| `leaflet` | `1.9.4` | `BSD-2-Clause` | Motor de renderizado cartográfico interactivo |
| `react` / `react-dom` | `19.3.1` | `MIT` | Interfaz de usuario |
| `chart.js` | `4.6.2` | `MIT` | Gráficos del observatorio |
| `vite` | `8.4.0` | `MIT` | Empaquetado y desarrollo |
| `vitest` | `5.1.2` | `MIT` | Pruebas unitarias y de integración |
| `typescript` | `5.9.3` | `Apache-2.0` | Compilación y verificación de tipos |
| `@playwright/test` | `1.65.1` | `Apache-2.0` | Pruebas extremo a extremo en navegador |

*(Las dependencias transitivas conservan sus licencias originales registradas en `package-lock.json`.)*

---

## 6. Cartografía online opcional — OpenStreetMap y CARTO Basemaps

- **Uso estricto bajo demanda:** La aplicación funciona por defecto con la cartografía local verificada Natural Earth 50m. Las teselas externas únicamente se cargan cuando existen credenciales de entorno válidas (`VITE_CARTO_API_KEY` o `VITE_ONLINE_TILE_URL`) y el usuario habilita explícitamente «Mapa online».
- **No redistribución:** Ninguna tesela de OpenStreetMap ni de CARTO se almacena ni redistribuye dentro de este repositorio ni del artefacto estático compilado.
- **Atribución mostrada en el visor cuando está activo:**
  `© OpenStreetMap contributors` (`https://www.openstreetmap.org/copyright`, datos bajo ODbL) y `© CARTO` (`https://carto.com/attributions`).

---

## 7. Referencias históricas y gestión de riesgo (vista «Comprender»)

- **Banco Mundial — Terremoto de Pisco (2007, Perú):** Cifras macroeconómicas ex-post del Cuadro 1 (`S/. 3,186,655,523` / `1%` del PBI en daños directos, `S/. 791,157,063` / `0.24%` del PBI en daños indirectos y `S/. 3,977,812,588` / `1.24%` del PBI en pérdida total estimada respecto al PBI peruano de 2007). Documento oficial: `https://documents.worldbank.org/curated/en/770641470123157437/pdf/107353-WP-PUBLIC-SPANISH.pdf`. Referencia estrictamente contextual; no se extrapola al catálogo 2025–2026.
- **INDECI (Instituto Nacional de Defensa Civil del Perú) e IGP CENSIS (Centro Sismológico Nacional):** Enlaces y recomendaciones de preparación ciudadana (`https://www.gob.pe/1053-instituto-nacional-de-defensa-civil-que-hacer-en-caso-de-sismo` y `https://censis.igp.gob.pe/`). Clúster Sur es una herramienta educativa e histórica independiente, sin afiliación institucional ni emisión de alertas tempranas.

## Imágenes editoriales

- Pisco tras el terremoto de 2007. Shaun Emery, U.S. Air Force, dominio público en EE. UU. Imagen reducida y convertida a WebP. https://commons.wikimedia.org/wiki/File:Pisco_after_the_2007_quake.jpg
- Mochila de emergencia. Cruz Roja / FEMA, dominio público según la ficha de Wikimedia Commons. Imagen reducida y convertida a WebP. https://commons.wikimedia.org/wiki/File:FEMA_-_37174_-_Emergency_Preparedness_%22ready_to_go%22_kit..jpg
- Simulacro Great ShakeOut, 2019. Oregon Department of Transportation, CC BY 2.0. Imagen reducida y convertida a WebP. Fuente: https://commons.wikimedia.org/wiki/File:Drop_cover_and_hold_(48914621658).jpg · Licencia: https://creativecommons.org/licenses/by/2.0/
- Esquema de zona de subducción. USGS, dominio público. Imagen reducida y convertida a WebP. https://www.usgs.gov/media/images/subduction-zone-graphic
