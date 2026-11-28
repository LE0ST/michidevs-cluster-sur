# Clúster Sur · arquitectura del MVP

La demostración tiene un criterio observable. Después de terminar uno de dos Web Workers con un lote a medio procesar, el superviviente recalcula ese lote y completa el catálogo. El laboratorio muestra qué lote cambió de dueño, qué resultados se conservaron y si la salida coincide con Python. El observatorio sirve para explorar el catálogo sísmico histórico.

## Punto de partida inspeccionado

La raíz recibida contiene el paquete de Elizabeth. El inventario comprobado el 28 de noviembre de 2026 es el siguiente.

| Ruta | Contenido y uso |
| --- | --- |
| data/events.json | 1.901 eventos con 1.901 IDs ASCII distintos. Entrada del laboratorio. |
| data/usgs_raw.csv | 1.901 filas, 22 columnas. Fuente para auditoría. |
| data/events_enriched.csv | 1.901 filas, 55 columnas. Enriquecimiento opcional del observatorio. Ambos CSV tienen el mismo conjunto de IDs que el JSON. |
| data/plates.geojson y data/boundaries.geojson | Dos FeatureCollection, con 53 geometrías de placas y 118 de límites. Capas de contexto cartográfico; su trazabilidad de licencia aún debe cerrarse. |
| data/manifest.json | Cobertura desde el 01-01-2025 hasta el 27-11-2026 a las 00:00 UTC, extremo superior excluido. Enumera seis archivos con tamaño y SHA-256. |
| data/reference.json | Conteos de 23 meses observados, categorías de magnitud y profundidad, seis estadísticas y dos hashes científicos. |
| scripts/build_reference.py | Oráculo Python independiente. CI reproduce la referencia completa y ambos fixtures. |

## Flujo del banco independiente M2

1. **Carga.** El cargador obtiene el manifiesto y verifica tamaño y SHA-256 de los bytes de cada recurso antes de decodificarlo. El laboratorio necesita events.json y reference.json, además del manifiesto. Los eventos originales permanecen inmutables para las reasignaciones.
2. **Partición.** El coordinador crea un runId nuevo, corta la secuencia del JSON en lotes contiguos de 128 eventos y numera desde 0. En este snapshot son 15 lotes, el último de 109.
3. **Ejecución.** Dos instancias de Worker dedicado (A y B) cargan el mismo módulo en contextos independientes. Cada una recibe por copia estructurada un lote por vez, clasifica eventos y devuelve registros originales más agregados parciales. La opción de demostración pausa el lote elegido después del primer registro.
4. **Consolidación.** El coordinador es el único escritor del registro de lotes. Antes de confirmar, comprueba los nueve campos contra el original de la asignación, verifica el agregado parcial y descarta mensajes con identidad o token obsoleto.
5. **Recuperación.** Al terminar un Worker, el coordinador invalida el intento, conserva lotes confirmados y reencola el lote interrumpido con un token nuevo. El superviviente recibe el lote completo desde el primer registro.
6. **Reducción y verificación.** La reducción combina parciales confirmados y comprueba cobertura, conteos, estadísticas y hashes frente a la referencia Python. Los Workers se cierran antes de la verificación final.
7. **Presentación del banco.** El harness muestra instantáneas del coordinador independiente. Verifica el catálogo completo. La aplicación React y sus filtros se describen en la sección de integración.
8. **Cierre.** La cola, asignaciones y resultados residen en memoria de la pestaña. La recuperación cubre un fallo de Worker mientras vive el coordinador; no cubre cierre de pestaña ni caída del coordinador.

## Organización del código

| Ubicación | Responsabilidad | Estado |
| --- | --- | --- |
| src/domain/catalog.ts | Tipos de evento, agregados y referencia v1 | Implementado |
| src/domain/scientific-engine.ts | Validación, clasificación, agregación, canonicalización, SHA-256 y comparación | M1 implementado; CI verde |
| src/domain/ratio.ts | Conversión exacta de razones a binary64 | Implementado y probado contra Python |
| src/data/resource.ts | Resolución de URL y validación de bytes | Implementado |
| src/workers/protocol.ts, envelope.ts, channel.ts | Contratos y ciclo de vida del canal | M0.1 implementado |
| src/workers/catalog.worker.ts | Procesamiento de lote, checkpoint y RESUME | M2 implementado |
| src/coordinator/ | Estados, transiciones, despacho, commit, recuperación y barrera de verificación | M0.1/M2 implementados |
| src/App.tsx, src/views/ y src/main.tsx | Observatorio y laboratorio visual | Frontend React integrado en main |
| tests/ | Pruebas de dominio, coordinador, snapshot y navegador | M1/M2 implementados; ampliar UX y accesibilidad |

Vite resuelve el módulo del Worker mediante new Worker(new URL('../workers/catalog.worker.ts', import.meta.url), { type: 'module' }). El cargador usa snapshotUrl con import.meta.env.BASE_URL para funcionar en raíz y subruta de GitHub Pages. El banco E2E construye ambos destinos. Python se ejecuta fuera del navegador; el MVP solo necesita un sitio estático.

## Integración de M2.4-A y M2.4-C

- **Motor independiente.** `SeismicCoordinator` ejecuta `catalog.worker.ts` y usa `scientific-engine.ts` (M1). Su banco nativo cubre recuperación por terminación física y consultas diagnósticas.
- **Aplicación React.** `App.tsx` crea solo `createCoordinatorAdapter` para el laboratorio. El runtime dirige `seismic.worker.ts` y gestiona pausa, métricas, bitácora y recuperación. Conserva su camino científico en `canonical.ts`. El catálogo completo usa la referencia Python y los subconjuntos usan el contraste secuencial local. Los dos coordinadores poseen Workers, asignaciones y corridas independientes.
- **Contratos compartidos.** `protocol.ts` y `envelope.ts` definen y validan el transporte. `channel.ts` retira listeners si falla la vinculación y el coordinador que creó la instancia la termina. `verifyCommittedRun` protege la publicación terminal de ambos coordinadores y conserva el uso histórico de tres argumentos.
- **Disponibilidad.** PING/PONG observa la fase reportada cuando el Worker atiende la consulta. Solo `RESULT` confirma un lote. El diagnóstico React es manual, sin timeout ni recuperación por silencio. El Worker React rechaza órdenes repetidas sin destruir su parcial activo.
- **Evidencia.** Playwright cubre el banco independiente y el build de React en raíz y subruta. El cierre físico, la reasignación y la comparación científica se comprueban por separado.

## Garantías y límites

- Entrega de lotes al menos una vez, con deduplicación y commit idempotente por identidad y token.
- Recuperación de un Worker mediante terminación real y reasignación al superviviente.
- SHA-256 verifica consistencia respecto del snapshot y referencia recibidos; no autentica criptográficamente al USGS.
- La comparación exacta de los nueve campos antes del commit detecta cambios inferiores a la precisión de seis decimales del digest.
- No es un clúster físico distribuido, no hay predicción sísmica y no se ofrecen alertas en vivo.

Las reglas de aceptación, canonicalización y redondeo están en [Contratos](CONTRACTS.md). Las decisiones de licencia y publicación están en [Decisiones](DECISIONS.md).
