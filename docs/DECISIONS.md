# Decisiones de arquitectura

## Base del diseño

| Decisión | Razón y consecuencia |
| --- | --- |
| Dos Workers dedicados con el mismo módulo y estado local independiente | El superviviente puede ejecutar cualquier lote con el mismo algoritmo. El coordinador conserva el material para reentrega. |
| Una asignación activa por Worker y un escritor del registro de lotes | Permite auditar dueño, token e intento confirmado. El reintento admite procesamiento repetido con consolidación idempotente. |
| Snapshot local, oráculo Python independiente y comparación sobre resultados confirmados | CI y navegador trabajan con el mismo corte histórico. Un error en la clasificación o en el transporte resulta observable. |
| Separar exploración de verificación | Los filtros del observatorio son interactivos. La insignia de verificación corresponde a una corrida completa e identificada. |
| Estado en memoria y despliegue estático | El escenario cubierto es la caída de uno de dos Workers. Una nueva pestaña inicia una corrida nueva. |

## Propuestas que requieren conformidad del equipo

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
- **Rutas en Pages.** La prueba E2E ya construye y ejecuta la subruta. La publicación pública sigue pendiente de autorización.

## Resolución M0.1–M2

M0.1 está fusionado en main. M1 implementa el motor científico TypeScript y reproduce la referencia Python. M2 implementa dos Workers de producción, checkpoint, terminación real, reasignación, consolidación y verificación final. El PR acumulado #3 está abierto en borrador y CI concluyó correctamente. No se ha fusionado M1/M2 ni se ha habilitado GitHub Pages.

## Próxima tarea

Integrar la interfaz del observatorio y el laboratorio, revisar el contenido con Elizabeth y ejecutar una prueba de comprensión con usuarios no técnicos. Después Juan Andrés hará la revisión final y los ajustes necesarios. Antes de publicar, cerrar licencias y atribuciones de las capas tectónicas y confirmar la licencia del código propio.
