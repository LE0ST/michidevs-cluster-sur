# Clúster Sur — paquete de datos
MichiDevs · CoAfina 2026 · Reto 01

Observatorio sísmico verificable y laboratorio de resiliencia. Explorar, comprender y verificar eventos históricos; no predice terremotos ni estima riesgo.

## Integración
Extraer `Cluster_Sur_Data.zip` y copiar esta documentación a su raíz. `data/events.json` es la entrada de los workers; `data/events_enriched.csv` se une por `id` para visualizaciones adicionales; `plates.geojson` y `boundaries.geojson` son capas de mapa. `reference.json` contiene resultados esperados; `manifest.json` contiene metadatos y hashes de archivos. No descargar de nuevo el catálogo durante el despliegue.

Desde la raíz, ejecutar `python scripts/build_reference.py` (biblioteca estándar). Comparar `data/reference_rebuilt.json` con `data/reference.json` como objetos JSON. No publicar el archivo reconstruido como sustituto sin actualizar el manifiesto.

1. Workers: Implementar contrato y ejecutar ambos fixtures en `tests/`, luego probar el catálogo completo y la interrupción real de un worker. 

2. Interfaz: Usar el diccionario y los hallazgos para mapa, filtros y gráficos; no presentar datos sintéticos como sismos reales.

## Estado
Análisis de datos con 1901 eventos. La reproducción Python fue confirmada por Elizabeth; comprobar la paridad TypeScript. 

Licencias y fecha original de descarga pendientes de confirmar antes de publicar. Consultar `docs/`.
