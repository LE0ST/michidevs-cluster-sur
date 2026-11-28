# Decisiones de arquitectura

## Base del diseño

| Decisión | Razón y consecuencia |
| --- | --- |
| Dos Workers dedicados con el mismo módulo y estado local independiente | El superviviente puede ejecutar cualquier lote con el mismo algoritmo. El coordinador conserva el material para reentrega. |
| Una asignación activa por Worker y un escritor del registro de lotes | Permite auditar dueño, token e intento confirmado. El reintento admite procesamiento repetido con consolidación idempotente. |
| Snapshot local, oráculo Python independiente y comparación sobre resultados confirmados | CI y navegador trabajan con el mismo corte histórico. Un error en la clasificación o en el transporte resulta observable. |
| Separar exploración de verificación | Los filtros del observatorio son interactivos. La insignia de verificación corresponde a una corrida completa e identificada. |
| Estado en memoria y despliegue estático | El escenario cubierto es la caída de uno de dos Workers. Una nueva pestaña inicia una corrida nueva. React, Vite y el navegador cubren las necesidades del MVP. |

## Propuestas que requieren conformidad del equipo

| Quién decide | Qué aprobar | Consecuencia |
| --- | --- | --- |
| Elizabeth y responsable técnico | Ratificar v1.0 con seis decimales una vez superada la paridad TypeScript de fixtures y catálogo. | Un cambio de precisión o redondeo requiere una nueva versión y regeneración coordinada de referencia, fixtures y manifiesto. Los originales se conservan hasta recibir autorización expresa. |
| Equipo de la demo | Adoptar inicialmente 128 eventos por lote, dos asignaciones máximas, sin reemplazar al Worker caído, y pausa explícita tras el primer registro del lote elegido. | Produce una demostración repetible de trabajo parcial perdido y conservado. El equipo puede ajustar tamaño y presentación tras un ensayo en el equipo del jurado. |
| Equipo científico y de publicación | Confirmar licencias, atribuciones, versión de las capas tectónicas y fecha UTC real de descarga. | Permite decidir qué recursos se distribuirán públicamente. El manifiesto registra generación y consulta, mientras la documentación original deja estos datos de procedencia pendientes. |
| Responsable de publicación | Autorizar Pages después de validar el artefacto de la aplicación. | El remoto público es LE0ST/michidevs-cluster-sur, la rama estable es main y la subruta de prueba es /michidevs-cluster-sur/. |

## Riesgos que condicionan la aceptación

- **Redondeo entre lenguajes.** Las coordenadas y magnitudes contienen más de seis decimales. Un empate binario o el cero con signo pueden alterar el digest. Los vectores Python deben fijar bytes y formato antes de integrar la UI.
- **Resultado tardío o doble.** Una reasignación puede coincidir con un callback antiguo. El guardado síncrono por identidad completa y la prueba de ambos órdenes protegen los conteos.
- **Demostración demasiado rápida.** El catálogo cabe en memoria y un Worker puede acabar antes del clic. El checkpoint deja pendiente un lote cuya ejecución parcial ya se observó. El ensayo debe incluir una corrida normal sin pausa.
- **Procedencia y alcance científico.** Un manifiesto distribuido junto a los datos permite verificar consistencia. La atribución y las condiciones de redistribución se resuelven con las fuentes originales. El último mes tiene cobertura parcial y los gráficos deben identificarlo.
- **Rutas en Pages.** Una ruta absoluta al módulo o al JSON puede funcionar en la raíz local y fallar al publicar bajo el nombre del repositorio. CI debe ensayar esa subruta con el build estático.

## Resolución M0.1

Los ocho hallazgos y sus pruebas están en la [auditoría](audits/NEON_ADVERSARIAL_AUDIT.md). Se adopta una política común para eventos del canal, checkpoints de un solo uso, pérdida del Worker libre y verificación con generación. La comparación estricta previa al commit complementa el digest v1.0. El banco E2E identifica la instancia por corrida y nombre y observa su cierre. Un cuelgue silencioso requiere terminación manual, sin heartbeat ni timeout operativo. La licencia del código y las condiciones de las capas se tratan por separado en el [README](../README.md).

## Próxima tarea

Implementar las funciones puras de clasificación, serialización canónica y verificación en TypeScript. El criterio de salida es reproducir las expectativas de los dos fixtures y la referencia completa desde TS y detectar las mutaciones descritas en el [plan de pruebas](TEST_PLAN.md). Después se podrá conectar el mismo dominio al protocolo de Workers.
