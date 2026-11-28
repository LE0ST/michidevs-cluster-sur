# Clúster Sur · MichiDevs

Observatorio sísmico histórico y laboratorio de recuperación de tareas para el Reto 01 de CoAfina 2026. El snapshot incluye 1.901 eventos. La aplicación prevista es estática y ejecutará dos Web Workers dedicados. Este punto de partida contiene los datos, el oráculo Python, los contratos y el plan de pruebas.

- [Arquitectura](docs/ARCHITECTURE.md), [contratos](docs/CONTRACTS.md), [decisiones](docs/DECISIONS.md) y [pruebas reproducibles](docs/TEST_PLAN.md).
- [Paquete de Elizabeth Mendoza](Cluster_Sur_Documentacion/README.md), [fuentes originales](Cluster_Sur_Documentacion/docs/data_sources.md) y [manifiesto](data/manifest.json).
- Integración a cargo de Leonardo Yactayo. Elizabeth Mendoza se ocupa de datos, referencia científica y visualización. Las responsabilidades de Juan Andrés están por confirmar.
- `main` conserva la base estable. Las correcciones se preparan en `fix/neon-contract-remediation` y los módulos posteriores en ramas `feat/`.

## Reutilización

Para el código propio se propone MIT, pendiente de decisión de sus autores. Para los datos se propone mantener las condiciones de cada fuente. USGS solicita crédito por sus productos y distingue el material producido por USGS de las contribuciones de terceros. [Política de USGS](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits)

Las capas incorporan recortes del modelo de Hasterok et al. (2022). El repositorio fuente identifica GPL-3.0. Falta identificar la revisión exacta de los archivos utilizados y los avisos que correspondan a esos derivados. [Repositorio de los autores](https://github.com/dhasterok/global_tectonics)
