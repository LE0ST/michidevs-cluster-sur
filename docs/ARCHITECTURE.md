# Clúster Sur · arquitectura del MVP

La demostración tiene un criterio observable. Después de terminar uno de dos Web Workers con un lote a medio procesar, el superviviente recalcula ese lote y completa el catálogo. El laboratorio muestra qué lote cambió de dueño, qué resultados se conservaron y si la salida coincide con Python. El observatorio sirve para explorar el catálogo sísmico histórico.

## Punto de partida inspeccionado

La raíz recibida contiene el paquete de Elizabeth. Al iniciar esta etapa carecía de metadatos Git, configuración de aplicación y workflows. El inventario comprobado localmente el 28 de noviembre de 2026 es el siguiente.

| Ruta original | Contenido y uso |
| --- | --- |
| `data/events.json` | 1.901 eventos con 1.901 IDs ASCII distintos. Entrada del laboratorio. |
| `data/usgs_raw.csv` | 1.901 filas, 22 columnas. Fuente para auditoría. |
| `data/events_enriched.csv` | 1.901 filas, 55 columnas. Enriquecimiento opcional del observatorio. Ambos CSV tienen el mismo conjunto de IDs que el JSON. |
| `data/plates.geojson` y `data/boundaries.geojson` | Dos FeatureCollection, con 53 geometrías de placas y 118 de límites. Capas de contexto cartográfico. |
| `data/manifest.json` | Cobertura desde el 01-01-2025 hasta el 27-11-2026 a las 00:00 UTC, extremo superior excluido. Enumera seis archivos con tamaño y SHA-256. Los seis coinciden con los bytes locales. |
| `data/reference.json` | Conteos de 23 meses observados, categorías de magnitud y profundidad, seis estadísticas y dos hashes científicos. |
| `scripts/build_reference.py` | Único script entregado. Se invocó `build_reference` en memoria y se obtuvo igualdad de objetos con la referencia completa y ambos resultados esperados. |
| `tests/parity_fixture.json` y `tests/edge_cases_fixture.json` | Diez registros del catálogo y cuatro casos sintéticos, respectivamente. Cada fixture trae su propio `expected`. |
| `Cluster_Sur_Documentacion/` | README y cinco documentos sobre fuentes, metodología, diccionario, hallazgos y contrato de integridad provisional. |

## Flujo y responsabilidades

1. **Carga.** El cargador obtiene el manifiesto y verifica tamaño y SHA-256 de los bytes de cada recurso que va a usar, antes de decodificarlo. Usa `const bytes = await response.arrayBuffer()` y compara `bytes.byteLength` con el manifiesto, independiente de Content-Length y de la compresión HTTP. El laboratorio solo necesita `events.json` y `reference.json` además del manifiesto. Valida versiones, esquema y unicidad. Conserva los eventos como fuente inmutable para las reasignaciones. CI verifica los seis archivos.
2. **Partición.** El coordinador crea un `runId` nuevo, corta la secuencia del JSON en lotes contiguos de 128 eventos y numera desde 0. En este snapshot son 15 lotes, el último de 109. Fija el conjunto de IDs de cada lote. El tamaño es configurable en pruebas.
3. **Ejecución.** Dos instancias de Worker dedicado (A y B) cargan el mismo módulo en contextos independientes. Cada una recibe por copia estructurada un lote por vez. Clasifica cada evento, incrementa sus contadores y añade el registro procesado a su salida local. Envía ambos productos al terminar. Los Workers solo conocen su asignación.
4. **Consolidación.** El coordinador es el único escritor del registro de lotes. Antes de confirmar, comprueba los nueve campos contra el original de la asignación. Un resultado válido ocupa una entrada definitiva. La reducción recorre esas entradas una vez. El verificador calcula cobertura, conteos y digests sobre la salida de los Workers y la compara con la referencia Python.
5. **Presentación.** React consume instantáneas del coordinador y envía órdenes de iniciar, continuar o terminar. La vista de laboratorio presenta A/B, lote, intento, historial de reasignación, diagnóstico y valores esperados/obtenidos. La vista del observatorio usa el mismo catálogo, filtros locales y uniones por `id`. La referencia completa se aplica al catálogo completo. Los datos sintéticos se reservan para pruebas.
6. **Cierre.** Al entrar en verifying se retiran listeners y se cierran los Workers antes de esperar los hashes. La escritura final exige la misma generación y corrida. También se cierran los canales al fallar o abandonar. Reiniciar crea otra corrida. La cola, asignaciones y resultados residen en memoria de la pestaña. La recuperación cubre un fallo de Worker mientras vive el coordinador.

## Organización de código

| Ubicación | Responsabilidad | Etapa |
| --- | --- | --- |
| `src/domain/catalog.ts` | Evento, agregados y forma de la referencia v1 | Tipos creados |
| `src/workers/protocol.ts` | Envolvente de asignación y mensajes bidireccionales | Tipos creados |
| `src/coordinator/state.ts` | Estados de lote, Worker y corrida | Tipos creados |
| `src/domain/` | Clasificación, canonicalización y comparación de integridad, funciones puras | Implementación posterior |
| `src/data/` | Resolución de URL y validación de bytes recibidos | Cargador de bytes M0.1 |
| `src/workers/catalog.worker.ts` | Entrada del Worker y procesamiento de un lote | Propuesto |
| `src/coordinator/` | Transiciones y barrera de verificación en M0.1. Cola y despacho completo en una etapa posterior | Parcial |
| `src/ui/` y `src/main.tsx` | Observatorio, laboratorio y montaje React | Propuesto |
| `tests/` | Conservar fixtures en su ubicación. Añadir pruebas de dominio, coordinador y navegador | Ampliación propuesta |
| `.github/workflows/` | Comprobaciones en PR y posterior publicación autorizada del build | Propuesto |

Vite resolverá el módulo del Worker mediante `new Worker(new URL('../workers/catalog.worker.ts', import.meta.url), { type: 'module' })` desde el adaptador. El build copiará los recursos seleccionados desde `data/` a `dist/data/` conservando los bytes. El cargador usa `new URL("data/" + nombre, new URL(import.meta.env.BASE_URL, document.baseURI))` con el nombre codificado para alojar el sitio bajo la subruta de GitHub Pages. El banco de pruebas Vite fija `worker.format = "es"`, compila para raíz y subruta y usa Web Crypto en localhost. El sitio público requerirá HTTPS. La publicación de Pages queda pendiente. Python se ejecuta fuera del navegador. El MVP solo necesita un sitio estático.

## Lectura para implementación

Las reglas de aceptación de mensajes, el orden de redondeo y el criterio de verificación se especifican en [Contratos](CONTRACTS.md). Las decisiones pendientes y el guion para comprobarlas se encuentran en [Decisiones](DECISIONS.md) y [Plan de pruebas](TEST_PLAN.md).
