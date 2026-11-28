# Clúster Sur · MichiDevs

Observatorio sísmico histórico y laboratorio de recuperación de tareas para el Reto 01 de CoAfina 2026. El snapshot contiene 1.901 eventos. La aplicación se está preparando como sitio estático y ejecutará dos Web Workers dedicados.

- [Arquitectura](docs/ARCHITECTURE.md), [contratos](docs/CONTRACTS.md), [decisiones](docs/DECISIONS.md), [pruebas](docs/TEST_PLAN.md) y [auditoría adversarial](docs/audits/NEON_ADVERSARIAL_AUDIT.md).
- [Paquete de Elizabeth Mendoza](Cluster_Sur_Documentacion/README.md), [fuentes originales](Cluster_Sur_Documentacion/docs/data_sources.md) y [manifiesto](data/manifest.json).
- **Leonardo:** coordinación técnica, arquitectura, motor científico e integración.
- **Elizabeth:** dataset, análisis sísmico, procedencia, indicadores y validación científica.
- **Juan Andrés:** interfaz gráfica, integración visual y revisión técnica final.
- La rama estable es main. M1 y M2 se trabajan en feat/m2-worker-recovery, PR #3. La revisión final de Juan queda pendiente antes de fusionar.

## Estado de implementación

- **M0.1:** contratos, seguridad del protocolo y CI, fusionado en main.
- **M1:** motor científico TypeScript, paridad con Python, canonicalización y SHA-256.
- **M2:** dos Workers físicos, checkpoint, terminación real, reasignación, reducción y verificación final.
- **Pendiente:** interfaz del observatorio y laboratorio, revisión final, resolución de licencias de capas tectónicas y publicación autorizada de GitHub Pages.

## Verificaciones

Usar Node 24 y Python 3.13. Ejecutar npm ci, python -m pytest -q tests/test_snapshot.py, npm run typecheck, npm test y npm run test:e2e. El CI ejecuta estas comprobaciones en cada PR hacia main.

El banco M0.1 comprueba el canal y el cierre físico con casos controlados. El banco M2 carga el snapshot de 1.901 eventos, inicia los Workers de producción, detiene A durante un checkpoint real y comprueba la recuperación por B, tanto en raíz como en la subruta /michidevs-cluster-sur/.

## Reutilización y licencias

Para el código propio se propone MIT, pendiente de decisión de sus autores. Para los datos se mantienen las condiciones de cada fuente. USGS solicita crédito por sus productos y distingue el material producido por USGS de las contribuciones de terceros. [Política de USGS](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits).

Las capas incorporan recortes del modelo de Hasterok et al. (2022). El repositorio fuente identifica GPL-3.0. Falta identificar la revisión exacta de los archivos utilizados y los avisos que correspondan a esos derivados. No publicar esas capas hasta cerrar la trazabilidad. [Repositorio de los autores](https://github.com/dhasterok/global_tectonics).
