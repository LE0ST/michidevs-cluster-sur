# Clúster Sur · MichiDevs — *La Tierra cuenta historias. Descúbrelas.*


**[Abrir Clúster Sur en el navegador](https://le0st.github.io/michidevs-cluster-sur/)** · Funciona sin instalación.

**Vídeo de demostración:** enlace de YouTube pendiente de publicación.

![Mapa sísmico interactivo de Clúster Sur](public/editorial/mapa.webp)

### Explora en unos minutos

1. Selecciona un país en el mapa y explora sus sismos.
2. En **Datos curiosos**, compara la energía de dos magnitudes.
3. En **Prepárate**, consulta qué hacer antes, durante y después y prepara tu mochila.
4. En **Ciencia verificable**, inicia el experimento y desconecta un Worker con el control disponible. Observa cómo se reasigna y verifica el trabajo.

**Atlas sísmico interactivo de América Latina**, plataforma de divulgación científica y laboratorio visual de recuperación ante fallas para el **Reto 01 (Clúster Sur — INAIT)** de **CoAfina 2026**. El snapshot auditable contiene **1.901 eventos** históricos (`M ≥ 4.5`) provenientes de USGS ComCat, compilado como aplicación estática React 19 + TypeScript sin backend propio.

- [Arquitectura](docs/ARCHITECTURE.md), [contratos](docs/CONTRACTS.md), [decisiones](docs/DECISIONS.md), [plan de pruebas](docs/TEST_PLAN.md) y [auditoría adversarial](docs/audits/NEON_ADVERSARIAL_AUDIT.md).
- [Documentación base de datos y fuentes](Cluster_Sur_Documentacion/README.md), [procedencia original](Cluster_Sur_Documentacion/docs/data_sources.md) y [manifiesto científico](data/manifest.json).
- **Equipo MichiDevs:** **Leonardo** (coordinación técnica, arquitectura, motor científico e integración), **Elizabeth** (dataset, análisis sísmico, procedencia, indicadores y validación científica) y **Juan Andrés** (interfaz gráfica, integración visual y revisión técnica final).

---

## Identidad visual y cuatro experiencias

Con la dirección editorial cálida **B+** combinada con **Azul Profundo (`#101B2D`)** y acento accesible (`#B9114A`), la aplicación adopta una navegación **Map First** dividida en cuatro secciones con revelación progresiva de información:

1. **Actividad sísmica (`ObservatoryView`):** mapa protagonista centrado en las Américas sobre cartografía base offline **Natural Earth 50m Vector**, capa online opcional **CARTO Basemaps** autenticada, capas tectónicas separadas, barra superior compacta con conteos vivos, cajón de filtros, explorador paginado, gráficos comparativos e inspector contextual en dos niveles (*Lectura clara* + *Detalles técnicos USGS*).
2. **Datos curiosos (`UnderstandView`):** comparador dinámico de magnitud que separa energía radiada (`10^(1.5 × ΔM)`) de amplitud de onda (`10^ΔM`) mediante círculos proporcionales por área y la analogía **Pasta Quake** (IRIS/USGS), explorador vertical de profundidad (*Everest* y *Fosa de las Marianas* frente a `700 km`), esquema interactivo de subducción Nazca–Sudamérica, histograma mensual real (`2025–2026` / `2025` / `2026`) y caso económico histórico del terremoto de Pisco 2007 (Banco Mundial / MEF Perú).
3. **Prepárate (`UnderstandView`):** guía ciudadana **Antes · Durante · Después** filtrable por entorno (*Interiores*, *Exteriores*, *Zona costera*) basada en IFRC, UNESCO-IOC y USGS, con referencias locales de **INDECI**, **IGP** y **DHN**, teléfonos de emergencia claramente identificados para **Perú** (`Bomberos 116`, `SAMU 106`, `Policía Nacional 105`, `Mensajería de voz 119`, `Cruz Roja (01) 2660481`) y checklist interactivo de **Mochila de Emergencia** (0/8 inicial, persistencia segura en `localStorage` y modo en memoria si el almacenamiento no está disponible).
4. **Ciencia verificable (`ResilienceLabView`):** laboratorio visual en **4 niveles progresivos** conectado directamente al coordinador y a dos **Web Workers reales** (`seismic.worker.ts`), con diagrama en vivo **Coordinador ↔ Worker A / Worker B**, checkpoint, diagnóstico manual `PING`/`PONG`, terminación física controlada (`worker.terminate()`), narrativa persistente de recuperación con incremento de `attemptToken`, cola interactiva de lotes, paridad criptográfica **SHA-256** frente a `reference.json` (Python), simulación de alteración `+0.00001 M` y exportación JSON de bitácora.

---

## Guía breve de demostración

Abre [Clúster Sur](https://le0st.github.io/michidevs-cluster-sur/). En **Actividad sísmica**, selecciona un país en el mapa o en el selector y abre los filtros para ajustar fechas, magnitud y profundidad. Selecciona un sismo para consultar su ficha. En **Datos curiosos**, elige dos eventos en el comparador y explora el histograma y la profundidad. En **Prepárate**, filtra las recomendaciones por entorno y abre los recursos locales de Perú; consulta las autoridades de tu país.

En **Ciencia verificable**, inicia el experimento con el catálogo completo. Cuando el Worker pausado llegue al checkpoint, usa el botón para desconectarlo. La bitácora muestra su terminación física, la reasignación al Worker superviviente y el siguiente intento. Espera la verificación y revisa el resultado, los hashes y los detalles técnicos. El resultado se compara con `data/reference.json`, calculado de forma independiente por `scripts/build_reference.py`. Para reproducir la referencia en local, ejecuta `python -m pytest -q tests/test_snapshot.py`.

Fuentes educativas internacionales: [IFRC](https://www.ifrc.org/es/document/terremotos-mensajes-clave), [UNESCO-IOC Tsunami Ready](https://tsunami.ioc.unesco.org/en/tsunami-ready) y [USGS](https://www.usgs.gov/faqs/what-should-i-do-during-earthquake). En Perú, consulta [INDECI](https://www.gob.pe/1053-instituto-nacional-de-defensa-civil-que-hacer-en-caso-de-sismo), [IGP](https://censis.igp.gob.pe/) y [DHN](https://www.dhn.mil.pe/). Los números y protocolos de emergencia dependen del país.

---

## Períodos disponibles y selección geográfica

### Períodos del catálogo (`data/events.json`)

- **Catálogo completo auditado (`2025–2026`):** `1,901` eventos (`2025-01-01` a `2026-11-26 UTC`).
- **Año oficial 2025:** `899` eventos (`2025-01-01` a `2025-12-31 UTC`), identificable directamente tanto en filtros del observatorio como en el histograma de *Datos curiosos*.
- **Año 2026 parcial:** `1,002` eventos (`2026-01-01` hasta `2026-11-26 UTC`), etiquetado explícitamente como corte parcial.

### Selección geográfica (`src/domain/geoFilter.ts`)

- Permite seleccionar cualquier país directamente haciendo clic sobre el mapa o mediante el selector geográfico, con conteos dinámicos sobre la ventana temporal y filtros activos.
- Clasifica cada evento en tres bandas mutuamente excluyentes respecto a los polígonos terrestres **Natural Earth 50m** (`public/basemap/americas-countries.geojson`):
  1. **Territorio terrestre (`inland`):** punto dentro de polígonos o islas (`MultiPolygon`), excluyendo huecos interiores. En fronteras exactas desempata determinísticamente por `adm0`.
  2. **Proximidad costera (`≤ 200 km`):** punto fuera de tierra firme situado a `≤ 200 km` del límite poligonal del país más cercano.
  3. **Océano / exterior (`> 200 km`):** eventos más allá de `200 km` de los polígonos nacionales incluidos.
- **Limitación espacial:** es un criterio puramente geométrico respecto al límite de los polígonos nacionales de Natural Earth 50m; **no representa jurisdicción marítima (mar territorial/ZEE), nivel de amenaza sísmica ni pertenencia tectónica**.

---

## Instalación, configuración y pruebas

### Requisitos y desarrollo local

Usar **Node 24** y **Python 3.13**.

```bash
npm ci
npm run dev
```

### Cartografía online opcional (CARTO Basemaps)

La aplicación funciona íntegramente sin conexión usando **Natural Earth 50m Vector** empaquetado localmente. Para habilitar teselas externas de CARTO bajo demanda:

1. Copia `.env.example` a `.env.local` (ignorado por Git).
2. Define `VITE_CARTO_API_KEY=<tu-clave>` (o `VITE_ONLINE_TILE_URL`).
3. Nota técnica: las variables `VITE_*` se incorporan al bundle cliente en compilación; usar GitHub Secrets evita su exposición en código fuente, commits o logs de CI, pero cualquier credencial cliente sigue siendo visible para el navegador al cargar las teselas.

### Verificaciones y compilación

```bash
python -m pytest -q tests/test_snapshot.py
npm run typecheck
npm test
VITE_BASE_PATH="/" npm run build
VITE_BASE_PATH="/michidevs-cluster-sur/" npm run build
npm run test:e2e
```

El flujo de CI en GitHub Actions (`.github/workflows/ci.yml`) ejecuta estas comprobaciones sobre Ubuntu Linux en cada `pull_request` hacia `main`.

---

## Fuentes, licencias y limitaciones

El código fuente propio se distribuye bajo la [licencia MIT](LICENSE). Los datos científicos, la cartografía y las librerías de terceros conservan sus respectivas licencias, documentadas íntegramente en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) y su copia pública [public/THIRD_PARTY_NOTICES.md](public/THIRD_PARTY_NOTICES.md):

- **Catálogo sísmico:** USGS ComCat (dominio público EE. UU.), con crédito a USGS y redes contribuyentes ([Política de USGS](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits)).
- **Cartografía base local:** Natural Earth 50m Vector (`public/basemap/*`), dominio público ([Términos de Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/)).
- **Capas tectónicas (`data/plates.geojson` y `data/boundaries.geojson`):** Hasterok et al. (2022), acreditadas bajo **CC BY 4.0** mediante equivalencia verificada frente al depósito oficial [Zenodo `10.5281/zenodo.6586972`](https://doi.org/10.5281/zenodo.6586972).
- **Cartografía online opcional:** CARTO / `© OpenStreetMap contributors`, activada únicamente bajo demanda por el visitante y sin redistribución en el repositorio.

### Limitaciones declaradas

- **Solo datos históricos:** Clúster Sur es un observatorio histórico y herramienta educativa; **no predice terremotos, no emite alertas tempranas ni sustituye a autoridades oficiales** como INDECI o IGP.
- **Alcance del laboratorio:** la recuperación distribuida se demuestra en navegador mediante **dos Web Workers reales** y terminación explícita (`worker.terminate()`), sin heartbeat automático multinodo.
- **Referencia SHA-256:** la coincidencia de `recordsHash` y `aggregatesHash` demuestra integridad interna frente al snapshot independiente `reference.json` generado en Python (`build_reference.py`), pero no constituye firma criptográfica externa emitida por el USGS.

- Vídeo: https://youtu.be/xhe3w4JDECM 
