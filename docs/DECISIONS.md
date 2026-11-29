# Decisiones de arquitectura

## Base del diseño

| Decisión | Razón y consecuencia |
| --- | --- |
| Dos Workers dedicados con el mismo módulo y estado local independiente | El superviviente puede ejecutar cualquier lote con el mismo algoritmo. El coordinador conserva el material para reentrega. |
| Una asignación activa por Worker y un escritor del registro de lotes | Permite auditar dueño, token e intento confirmado. El reintento admite procesamiento repetido con consolidación idempotente. |
| Snapshot local, oráculo Python independiente y comparación sobre resultados confirmados | CI y navegador trabajan con el mismo corte histórico. Un error en la clasificación o en el transporte resulta observable. |
| Separar exploración de verificación | Los filtros del observatorio son interactivos. La insignia de verificación corresponde a una corrida completa e identificada. |
| Estado en memoria y despliegue estático | El escenario cubierto es la caída de uno de dos Workers. Una nueva pestaña inicia una corrida nueva. |

## Propuestas originales y responsables

| Quién decide | Qué aprobar | Consecuencia |
| --- | --- | --- |
| Elizabeth y responsable técnico | Ratificar v1.0 con seis decimales y las reglas de redondeo ya verificadas. | Un cambio de precisión o redondeo requiere una nueva versión y regeneración coordinada de referencia, fixtures y manifiesto. Los originales se conservan. |
| Equipo de la demo | Adoptar inicialmente 128 eventos por lote, dos asignaciones máximas, sin reemplazar al Worker caído, y pausa explícita tras el primer registro del lote elegido. | Produce una demostración repetible de trabajo parcial perdido y conservado. El equipo puede ajustar tamaño y presentación tras un ensayo en el equipo del jurado. |
| Equipo científico y de publicación | Confirmar licencias, atribuciones, versión de las capas tectónicas y fecha UTC real de descarga. | Permite decidir qué recursos se distribuirán públicamente. No publicar capas cuya trazabilidad no esté cerrada. |
| Responsable de publicación | Autorizar Pages después de validar el artefacto de la aplicación. | El remoto público es LE0ST/michidevs-cluster-sur, la rama estable es main y la subruta es /michidevs-cluster-sur/. |

## Riesgos que condicionan la aceptación

- **Redondeo entre lenguajes.** Resuelto en M1 mediante canonicalización decimal exacta y paridad de fixtures y catálogo.
- **Resultado tardío o doble.** Resuelto en M2 mediante identidad completa, token por intento, comparación exacta previa al commit y descarte de mensajes obsoletos.
- **Demostración demasiado rápida.** El checkpoint real deja pendiente un lote cuya ejecución parcial ya se observó. El ensayo debe incluir también una corrida normal sin pausa.
- **Procedencia y alcance científico.** Los hashes verifican consistencia respecto del paquete recibido; no son una firma del USGS. La atribución y las condiciones de redistribución se resuelven con las fuentes originales. El último mes tiene cobertura parcial y los gráficos deben identificarlo.
- **Rutas en Pages.** La prueba E2E ya construye y ejecuta la subruta. El workflow de Pages está en main. Las condiciones de redistribución de las capas se revisan por separado.

## Registro histórico M0.1–M2

M0.1 se fusionó en `main` con los contratos de recuperación. M1 incorporó el motor científico TypeScript que reproduce el oráculo Python. M2 añadió ejecución con dos Workers, checkpoint, terminación física, reasignación, consolidación y verificación. El PR #3 reunió estas entregas como borrador y pasó CI. Eso describe el recorrido de integración de M1 y M2.

## Estado tras M2.4-D

El frontend React ya está en `main`, con el observatorio, el módulo educativo, el laboratorio y la configuración de Pages. El árbol local M2.4-D integra y prueba los motores y el diagnóstico manual PING/PONG. El código propio se distribuye bajo [MIT](../LICENSE). Las condiciones de las capas tectónicas se gestionan por separado y requieren cerrar procedencia, licencia y avisos.

| Motor | Responsabilidad y lotes | Órdenes de control |
| --- | --- | --- |
| `engine.ts` + `catalog.worker.ts` | Banco independiente M2.4-A. Verifica el catálogo completo contra Python. Su configuración de 128 eventos produce 15 lotes. | Devuelve `ERROR` ante `ASSIGN` superpuesto o `RESUME` incompatible. Hace explícita una violación del contrato de despacho del banco. |
| `runtime.ts` + `seismic.worker.ts` | Adaptador de React. Gestiona pausa, métricas y bitácora. Con 120 eventos por lote, el catálogo completo produce 16 lotes. Las selecciones filtradas tienen contraste secuencial. | Descarta las órdenes superpuestas, repetidas o inválidas que podrían interrumpir el intento activo. Un `ERROR` con su identidad provocaría la retirada del Worker sano en React. |

La diferencia de manejo de órdenes es deliberada: el banco puede exponer el fallo de protocolo y React preserva el trabajo válido ante reenvíos, como comprueba su E2E. Ambos Workers ignoran el `PING` inválido u obsoleto. Comparten la identidad de asignación, el contrato PING/PONG, los validadores del sobre, el canal físico y `verifyCommittedRun`. Solo `RESULT` confirma un lote. El diagnóstico es puntual, sin recuperación automática por silencio.

## Cierre cartográfico y de licencias (M2.5-B – M2.5-C)

- **Cartografía base local verificada:** `public/basemap/*` (Natural Earth 50m, Dominio Público) generada por `scripts/build_basemap.py` y verificada por SHA-256 en `public/basemap/basemap-manifest.json`; la capa online (CARTO Positron / proveedor compatible) es estrictamente opcional bajo clave en entorno (`VITE_CARTO_API_KEY` / `VITE_ONLINE_TILE_URL`).
- **Cierre de trazabilidad de capas tectónicas (Camino A — Zenodo CC BY 4.0):** se acreditó la equivalencia directa entre `data/plates.geojson` (`53` placas) y `data/boundaries.geojson` (`118` segmentos) respecto al depósito oficial de Hasterok et al. (2022) en Zenodo (`https://doi.org/10.5281/zenodo.6586972`, **CC BY 4.0**), sin modificar los archivos científicos `data/*` ni la licencia MIT del código propio. El detalle completo de licencias, citas, modificaciones y exenciones consta en [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) y en el artefacto publicado.
