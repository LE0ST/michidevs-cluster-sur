# Contratos de ejecución y verificación

Los tipos fuente son [catálogo](../src/domain/catalog.ts), [protocolo](../src/workers/protocol.ts) y [estado](../src/coordinator/state.ts). Son declaraciones de diseño. Cada frontera JSON y `message` requiere validación en ejecución. La aplicación debe indicar si un fallo ocurrió al leer archivos, al procesar un lote o al comparar la salida científica.

## Protocolo del laboratorio

Una asignación se identifica por `(runId, chunkId, workerId, attemptToken)`. El canal receptor conoce la instancia física de Worker por el listener que el coordinador le registró. El `workerId` del mensaje debe coincidir con esa instancia. Cada corrida tiene su propio registro de lotes. El contador de cada lote parte de cero y aumenta en uno **antes de cada envío** de `ASSIGN`, incluso si `postMessage` falla. Los tokens son enteros seguros positivos en el cable.

| Dirección | Mensaje | Semántica |
| --- | --- | --- |
| Coordinador → Worker | `ASSIGN` con eventos y `pauseAfterFirst` | Una asignación vigente al Worker libre. Reprocesar el lote desde el primer registro. |
| Worker → coordinador | `CHECKPOINT` con `processed: 1` | Solo en el intento señalado para demostración. Tras incorporar el primer registro y sus contadores locales, el Worker conserva el parcial, cede al bucle de eventos y espera. El coordinador marca `paused`. |
| Coordinador → Worker | `RESUME` | Continuar exclusivamente la asignación pausada con la misma identidad, desde el segundo registro. El superviviente no hereda el parcial. |
| Worker → coordinador | `RESULT` con `records` y `aggregates` | Registros procesados con sus valores originales y conteos parciales del mismo lote. Es el único mensaje que puede confirmar un lote. |
| Worker → coordinador | `ERROR` con detalle | El intento vigente ha fallado durante el procesamiento. Los parciales locales se descartan. |

La orden del botón de caída llega al coordinador y allí se llama a `worker.terminate()` sobre la instancia seleccionada. La recuperación se inicia en ese mismo manejador. Esperar un acuse del hilo terminado dejaría la cola bloqueada. [Especificación de Web Workers](https://html.spec.whatwg.org/multipage/workers.html#dom-worker-terminate-dev)

## Máquina de estados y política de fallos

| Estado del lote | Evento y guarda | Estado y efecto |
| --- | --- | --- |
| `queued(lastToken)` | Hay Worker libre y presupuesto | `assigned(processing)`. Registrar dueño y token siguiente, marcar Worker ocupado y enviar. |
| `assigned(processing)` | Checkpoint solicitado y vigente | `assigned(paused)`. El trabajo parcial queda en el Worker. `RESUME` válido restaura `processing`. |
| `assigned(processing)` | Resultado vigente y válido | `committed`. Guardar el resultado completo y liberar Worker en el mismo turno. |
| `assigned` | Terminación, error del Worker, `messageerror` del canal, error de envío o `ERROR` vigente | Retirar la instancia, invalidar la asignación. Reencolar al frente con su último token si hay superviviente y presupuesto. |
| `queued` o `assigned` | Presupuesto agotado o ningún Worker vivo con trabajo pendiente | `failed` y corrida fallida con motivo e IDs pendientes. |
| `assigned` | Payload vigente ilegible o resultado que viola esquema/cobertura/conteos | `failed` y corrida fallida de integridad. Conservar diagnóstico. |
| `committed` o `failed` | Cualquier mensaje posterior | Mantener el estado terminal y registrar el descarte. |

**Propuesta operativa.** Máximo dos asignaciones por lote, incluida la inicial. A y B arrancan una vez por corrida. Un fallo operativo retira al emisor mediante terminación real si sigue vivo. Solo el superviviente recibe trabajo nuevo. Una caída estando libre conserva todos los lotes. Una segunda caída con trabajo pendiente conduce a fallo explícito. Un error determinista de datos termina la corrida en el primer diagnóstico.

**Orden de decisión.** Primero exigir corrida activa, canal vigente, identidad completa y lote conocido. Un mensaje identificable de otra corrida, token, dueño o lote ya confirmado se descarta con motivo, sin liberar al dueño actual ni consumir reintentos. Una trama ilegible del canal activo, que impide identificar intento, constituye error de protocolo y detiene la corrida. Después validar tipo, fase y payload. Un checkpoint repetido carece de efecto. Un resultado recibido durante la pausa declarada es inválido. Cada callback de error se vincula a la instancia física y a su corrida. Al retirar una instancia, cambiar su estado e invalidar el intento antes de programar otro despacho. Un segundo aviso de la misma caída carece de efecto.

**Commit.** Validar esquema de los registros, conjunto exacto de IDs del lote, ausencia de duplicados y consistencia de todos los contadores con los registros devueltos. Las comparaciones de claves son exactas. Ejecutar guardas y escritura definitiva de forma síncrona en el hilo principal. Cualquier validación diferida exige repetir las guardas justo antes de escribir. La tabla `chunkId → resultado confirmado` constituye la única fuente de la reducción final. Si llega primero el resultado válido, la caída posterior conserva ese commit. Si llega primero la caída, el resultado del intento invalidado queda descartado.

**Alcance.** La entrega es al menos una vez para los lotes de una corrida completada. Un evento puede procesarse en dos intentos. La consolidación es idempotente. El MVP detecta terminaciones ordenadas y errores observables del canal. Un Worker silencioso sin evento de error requiere intervención mediante el control de terminación. La pausa manual tiene duración abierta. El cierre de la pestaña o la pérdida del coordinador finalizan la corrida.

## Canonicalización v1.0 de los registros

Fuente ejecutable de paridad: [build_reference.py](../scripts/build_reference.py). La referencia recibe números JSON finitos. El contrato del evento exige cuatro números, un ID ASCII único y no vacío, fecha UTC válida en formato del snapshot con milisegundos, cadenas en `magType` y `type`, y `place` de tipo cadena o nulo. El catálogo debe contener al menos un evento y todas las magnitudes deben ser ≥ 4,5. Comparar las cadenas por valor, conservando espacios, acentos y forma Unicode. Rechazar texto con sustitutos Unicode aislados al decodificar o validar.

1. Reunir **los registros devueltos y confirmados**. Ordenar por `id` ASCII ascendente mediante orden ordinal. Formar para cada evento un array en este orden fijo: `id, timeUtc, lat, lon, depthKm, mag, magType, place, type`.
2. Para los cuatro números reproducir `format(float(x), ".6f")` sobre el valor binario64 leído del JSON. Implementación propuesta sin dependencias: extraer los bits con `DataView`. Para exponente almacenado `E` entre 1 y 2046 y fracción `F`, el valor absoluto es `(2^52 + F) × 2^(E − 1075)`. Para `E = 0` es `F × 2^(−1074)`. Expresarlo como fracción exacta `N/D` con `BigInt` y multiplicar **el numerador** por un millón.
3. Dividir el numerador escalado por `D` con cociente y resto enteros `q, r`. Incrementar `q` si `2r > D` o si `2r = D` y `q` es impar. Escribir `q` en base diez, separar seis cifras fraccionarias, rellenar con ceros y aplicar el signo solo cuando `q > 0`. Ambos ceros se escriben `"0.000000"`. Evitar `Math.round(x * 1e6)` y `toFixed(6)` como sustitutos de esta regla.
4. Conservar el nulo JSON de `place`. Serializar el array de arrays como JSON compacto, sin espacios, BOM ni salto final. Usar el escape JSON de comillas, barra inversa y controles, Unicode literal en UTF-8, sin normalización. Para este dominio, `JSON.stringify` recibe únicamente arrays, cadenas y nulos. Calcular SHA-256 de esos bytes y codificar hexadecimal minúsculo. Este es `recordsHash`.

## Agregados, estadísticas y comparación

Los Workers clasifican con los **valores numéricos originales**. `monthlyCounts` agrupa por los siete primeros caracteres de `timeUtc` e incluye solo meses observados. Los límites inferiores de magnitud son 4,5 / 5 / 6 / 7 / 8. Se incluye cada extremo inferior y la última categoría queda abierta por arriba. Las profundidades se dividen en `<70`, `[70,300)` y `≥300` km. Inicializar todas las categorías fijas, incluidas las de valor cero. Cada familia suma `totalEvents`. Todos los conteos deben ser enteros seguros no negativos.

1. Exigir todos los lotes confirmados. Comparar el conjunto y la multiplicidad de los IDs de la salida con el plan inicial. Reportar IDs ausentes, inesperados o duplicados. Concatenar registros confirmados para `recordsHash`.
2. Sumar los **parciales confirmados** por clave y total. Comparar por estructura y valor `totalEvents`, `monthlyCounts`, `magnitudeCounts` y `depthCounts` con la referencia. Esos cuatro campos forman el objeto de `aggregatesHash`. Serializar ordenando claves ASCII recursivamente, con enteros decimales, JSON compacto UTF-8 y SHA-256 hexadecimal minúsculo. Por ejemplo, las claves raíz en orden son `depthCounts`, `magnitudeCounts`, `monthlyCounts`, `totalEvents`. Los digests parciales no se concatenan ni se suman.
3. Desde los registros confirmados calcular los cuatro extremos y las dos medias para cotejar `statistics` fuera de ambos hashes. Para igualar `round(statistics.mean(valores), 4)` en este dominio, sumar las fracciones exactas de los binarios64, dividir por el número de eventos, convertir esa media exacta al binario64 más cercano con empate al par y redondear ese binario64 a cuatro decimales al par. Comparar los valores numéricos finales, sin promediar medias de lotes. En particular, las sumas deben conservar precisión antes de dividir. [Regla de round en Python](https://docs.python.org/3/library/functions.html#round)
4. Exigir versiones `1.0`, algoritmo `SHA-256`, cobertura completa, igualdad de conteos, estadísticas y ambos hashes antes de marcar `verified`. Cualquier discrepancia produce `failed` con campo y valores esperado/obtenido. La vista puede seguir mostrando los lotes ya confirmados para diagnóstico. El esquema no define referencias para subconjuntos filtrados.

Los hashes del manifiesto cubren bytes del archivo. El hash de registros cubre los nueve campos a la resolución pactada de seis decimales. El hash de agregados cubre conteos. Los tres controles miden integridad respecto del paquete recibido. Una sustitución conjunta del manifiesto, los datos y la referencia requiere evidencia externa de procedencia para ser detectada.
