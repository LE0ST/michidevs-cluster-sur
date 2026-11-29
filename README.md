# Clúster Sur · MichiDevs

Observatorio sísmico histórico y laboratorio de recuperación de tareas para el Reto 01 de CoAfina 2026. El snapshot contiene 1.901 eventos. La aplicación React se compila como sitio estático. Incluye observatorio, módulo educativo y laboratorio con dos Web Workers dedicados.

- [Arquitectura](docs/ARCHITECTURE.md), [contratos](docs/CONTRACTS.md), [decisiones](docs/DECISIONS.md), [pruebas](docs/TEST_PLAN.md) y [auditoría adversarial](docs/audits/NEON_ADVERSARIAL_AUDIT.md).
- [Paquete de Elizabeth Mendoza](Cluster_Sur_Documentacion/README.md), [fuentes originales](Cluster_Sur_Documentacion/docs/data_sources.md) y [manifiesto](data/manifest.json).
- **Leonardo:** coordinación técnica, arquitectura, motor científico e integración.
- **Elizabeth:** dataset, análisis sísmico, procedencia, indicadores y validación científica.
- **Juan Andrés:** interfaz gráfica, integración visual y revisión técnica final.
- `main` contiene el frontend React y la configuración de Pages. M1, M2 y el protocolo de disponibilidad están implementados y validados en el árbol de integración local M2.4-D. La revisión del equipo precede al cierre de esa integración.

## Estado de implementación

- **M0.1:** contratos, seguridad del protocolo y CI, fusionado en main.
- **M1:** motor científico TypeScript, paridad con Python, canonicalización y SHA-256.
- **M2:** dos Workers físicos, checkpoint, terminación real, reasignación, reducción y verificación final.
- **React:** exploración del catálogo, cartografía base local verificada Natural Earth 50m (con capa online opcional CARTO bajo clave en entorno), laboratorio de recuperación y diagnóstico manual PING/PONG. La corrida del catálogo completo coteja la referencia Python. Las selecciones filtradas tienen una referencia secuencial propia.
- **Licencias y avisos:** procedencia y licencia de las capas tectónicas cerradas mediante equivalencia verificada con el depósito oficial Zenodo `10.5281/zenodo.6586972` (CC BY 4.0), documentada en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

El laboratorio React usa `createCoordinatorAdapter` con `seismic.worker.ts`. El banco independiente usa `SeismicCoordinator` con `catalog.worker.ts`. Comparten protocolo, validación de mensajes, canal y guarda de verificación. Cada corrida tiene un único coordinador. [Arquitectura](docs/ARCHITECTURE.md) · [Decisiones de integración](docs/DECISIONS.md)

## Verificaciones

Usar Node 24 y Python 3.13. Ejecutar npm ci, python -m pytest -q tests/test_snapshot.py, npm run typecheck, npm run build, npm test y npm run test:e2e. El CI ejecuta estas comprobaciones en cada PR hacia main.

El banco M0.1 comprueba el canal y el cierre físico con casos controlados. El banco M2 carga el snapshot de 1.901 eventos, inicia los Workers de producción, detiene A durante un checkpoint real y comprueba la recuperación por B, tanto en raíz como en la subruta /michidevs-cluster-sur/. Playwright cubre también el frontend React en ambas rutas, con terminación real, reasignación y PONG durante la pausa y el procesamiento.

## Reutilización y licencias

El código propio se distribuye bajo la [licencia MIT](LICENSE). Los conjuntos de datos, cartografía y dependencias conservan las condiciones de sus respectivas fuentes (detalle completo en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)):

- **Catálogo sísmico:** USGS ComCat (dominio público en EE. UU.), con crédito a USGS y a las redes contribuyentes ([Política de USGS](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits)).
- **Cartografía base local:** Natural Earth 50m Vector (`public/basemap/*`), dominio público ([Términos de Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/)).
- **Capas tectónicas derivadas (`data/plates.geojson` y `data/boundaries.geojson`):** Hasterok et al. (2022), acreditadas bajo **CC BY 4.0** mediante equivalencia verificada byte a byte y por vértices frente al depósito oficial en [Zenodo `10.5281/zenodo.6586972`](https://doi.org/10.5281/zenodo.6586972) (recorte regional Américas/Pacífico conservando atributos originales).
- **Cartografía online opcional:** teselas CARTO / `© OpenStreetMap contributors`, activables únicamente bajo demanda con `VITE_CARTO_API_KEY` o `VITE_ONLINE_TILE_URL` y sin redistribución en el repositorio.
