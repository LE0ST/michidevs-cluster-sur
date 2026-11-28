# Contratos de ejecución y verificación

Los tipos fuente son [catálogo](../src/domain/catalog.ts), [protocolo](../src/workers/protocol.ts) y [estado](../src/coordinator/state.ts). Los tipos describen el protocolo. M0.1 ejercita las reglas de transición y el canal físico en aislamiento. Cada frontera JSON y `message` requiere validación en ejecución. La aplicación debe indicar si un fallo ocurrió al leer archivos, al procesar un lote o al comparar la salida científica.

## Protocolo del laboratorio

Una asignación se identifica por `(runId, chunkId, workerId, attemptToken)`. El canal receptor conoce la instancia física de Worker por el listener que el coordinador le registró. El `workerId` del mensaje debe coincidir con esa instancia. Cada corrida tiene su propio registro de lotes. El contador de cada lote parte de cero y aumenta en uno **antes de cada envío** de `ASSIGN`, incluso si `postMessage` falla. Los tokens son enteros seguros positivos en el cable.

| Dirección | Mensaje | Semántica |
| --- | --- | --- |
| Coordinador → Worker | `ASSIGN` con eventos y `pauseAfterFirst` | Una asignación vigente al Worker libre. Reprocesar el lote desde el primer registro. |
| Coordinador → Worker | `PING` con `probeId` | Consulta puntual sobre la asignación vigente. |
| Worker → coordinador | `PONG` con `probeId` y `phase: "processing" o "paused"` | Responde con la identidad de la asignación y su fase observada. |
| Worker → coordinador | `CHECKPOINT` con `processed: 1` | Solo en el intento señalado para demostración. Tras incorporar el primer registro y sus contadores locales, el Worker conserva el parcial, cede al bucle de eventos y espera. El coordinador marca `paused`. |
| Coordinador → Worker | `RESUME` | Continuar exclusivamente la asignación pausada con la misma identidad, desde el segundo registro. Un lote de un solo evento también espera: tras RESUME puede emitir RESULT inmediatamente. El superviviente no hereda el parcial. |
| Worker → coordinador | `RESULT` con `records` y `aggregates` | Registros procesados con sus valores originales y conteos parciales del mismo lote. Es el único mensaje que puede confirmar un lote. |
| Worker → coordinador | `ERROR` con detalle | El intento vigente ha fallado durante el procesamiento. Los parciales locales se descartan. |

La orden del botón de caída llega al coordinador y allí se llama a `worker.terminate()` sobre la instancia seleccionada. La recuperación se inicia en ese mismo manejador. Esperar un acuse del hilo terminado dejaría la cola bloqueada. [Especificación de Web Workers](https://html.spec.whatwg.org/multipage/workers.html#dom-worker-terminate-dev)

### Disponibilidad del Worker (M2.4-A)

Cada `PING` y `PONG` incluye los cuatro campos de identidad de la asignación. El `probeId` es un entero seguro positivo, aumenta por corrida y permite una sola consulta pendiente por Worker. El coordinador registra la consulta antes de enviar. El Worker ignora consultas mal formadas o ajenas a su asignación activa. Durante el procesamiento puede responder cuando cede al bucle de eventos. Durante un checkpoint también responde, con `phase: "paused"`, sin reanudar ni tocar el parcial.

El coordinador acepta una sola respuesta del canal físico vigente, si coincide la corrida, el lote, el dueño, el token y el identificador pendiente. Una respuesta inesperada, duplicada, inválida u obsoleta del canal vigente queda registrada como `probe_rejected`. Los canales retirados y los de generaciones anteriores quedan desconectados de la corrida actual. `RESULT`, la retirada del Worker y el cierre invalidan las consultas correspondientes. Si falla el envío de `PING`, se elimina la consulta y se registra `probe_send_failed`, sin tratarlo como fallo del lote.

Recibir `PONG` confirma que el Worker atendió la consulta. La fase reportada es diagnóstica y no representa avance, commit ni transición del coordinador. M2.4-A no programa consultas periódicas ni aplica timeout o acciones automáticas ante el silencio.

### Disponibilidad del Worker en el frontend (M2.4-C)

`CoordinatorAdapter.requestWorkerProbe(workerId)` solicita una consulta diagnóstica manual (`PING`) cuando existe una corrida `running` y una asignación activa para `workerId`, con un máximo de una consulta pendiente por Worker y sin sondeos periódicos. El `probeId` es un entero seguro positivo creciente por corrida. El runtime registra la consulta (con `probeId`, identidad completa de asignación, `runId`, `generation`, instancia física y canal) **antes** de enviar `PING`.

El Worker (`seismic.worker.ts`) procesa los eventos en tandas de `16` registros cediendo realmente al bucle de eventos (`setTimeout(..., 0)`) tanto en `ASSIGN` como tras `RESUME`, mantiene una única asignación activa e ignora asignaciones superpuestas, intentos ya aceptados en esa instancia y `RESUME` inválidos, y responde `PONG` con `phase: "processing" | "paused"` si el esquema e identidad de `PING` coinciden. Un `PING` inválido u obsoleto se ignora. Los rechazos de control sobre trabajo activo tampoco emiten `ERROR`, porque el runtime interpretaría ese mensaje como fallo de la asignación.

En `runtime.ts`, los mensajes `PONG` se procesan por una ruta diagnóstica separada antes de la validación científica que puede fallar la corrida. Mientras la corrida sigue activa, un `PONG` recibido por un listener vigente se registra como `probe_rejected` e incrementa `rejectedCount` si su esquema, canal, identidad o correlación no coinciden. Esto incluye un `runId` viejo declarado por un canal vigente y una respuesta a un lote ya confirmado si la corrida sigue `running`. Los callbacks de una generación anterior o fuera de `running` se ignoran sin registro. El canal cerrado también descarta entregas pendientes sin notificar al runtime. Ninguno de estos descartes modifica el ledger científico, sus conteos ni la instancia. Si `postMessage` falla al enviar `PING`, se limpia la consulta pendiente y se registra `probe_send_failed` sin terminar el Worker ni alterar el lote. Las consultas pendientes se invalidan al recibir `RESULT`, al retirar un Worker y en `start()`, `reset()` o `dispose()`.

### Barrera H-03 y aislamiento de suscriptores en React

El cierre hacia `verifying` mantiene la barrera `(runId, generation, status)` de `verifyCommittedRun`. El runtime captura los insumos y mantiene el informe local hasta el callback de publicación de `verifyCommittedRun`, donde confirma estado, informe y bitácora antes de emitir el snapshot. La firma histórica de tres argumentos sigue disponible. `emit()` aísla excepciones y rechazos de suscriptores mediante `console.error`. Si una llamada reentrante publica un snapshot nuevo, la emisión anterior deja de notificar oyentes.

## Máquina de estados y política de fallos

| Estado del lote | Evento y guarda | Estado y efecto |
| --- | --- | --- |
| `queued(lastToken)` | Hay Worker libre y presupuesto | `assigned(awaiting_checkpoint)` si se pidió pausa, o `assigned(processing)` en caso contrario. Registrar dueño y token siguiente, marcar Worker ocupado y enviar. |
| `assigned(awaiting_checkpoint)` | Primer checkpoint solicitado y vigente | `assigned(paused)`. El trabajo parcial queda en el Worker. `RESUME` válido restaura `processing`. |
| `assigned(processing)` | Resultado vigente y válido | `committed`. Guardar el resultado completo y liberar Worker en el mismo turno. |
| `assigned` | Terminación, error del Worker, `messageerror` del canal, error de envío o `ERROR` vigente | Retirar la instancia, invalidar la asignación. Reencolar al frente con su último token si hay superviviente y presupuesto. |
| `queued` o `assigned` | Presupuesto agotado o ningún Worker vivo con trabajo pendiente | `failed` y corrida fallida con motivo e IDs pendientes. |
| `assigned` | Mensaje recibido con esquema o fase inválidos | Fallar por protocolo. Si el esquema es válido pero el resultado altera registros, cobertura o conteos, fallar por integridad. Conservar diagnóstico. |
| `committed` o `failed` | Cualquier mensaje posterior | Mantener el estado terminal y registrar el descarte. |

**Propuesta operativa.** Máximo dos asignaciones por lote, incluida la inicial. A y B arrancan una vez por corrida. Un fallo operativo retira al emisor mediante terminación real si sigue vivo. Solo el superviviente recibe trabajo nuevo. La retirada por terminación, error o `messageerror` marca la instancia `terminated` incluso estando libre. Conserva los commits. Si todo está confirmado, continúa la verificación. Una segunda caída con trabajo pendiente conduce a fallo explícito. Un error determinista de datos termina la corrida en el primer diagnóstico.

**Orden de decisión.** Primero exigir corrida activa, canal vigente, identidad completa y lote conocido. Un mensaje identificable de otra corrida, token, dueño o lote ya confirmado se descarta con motivo, sin liberar al dueño actual ni consumir reintentos. Un evento nativo `messageerror` identifica al Worker por su listener físico. Retirar y terminar la instancia, invalidar y reencolar su intento si procede. En cambio, un evento `message` recibido con trama ilegible en el canal activo falla por protocolo. Después validar tipo, fase y payload. Persistir `pauseRequested` y `checkpointConsumed` durante todo el intento. Rechazar por protocolo un checkpoint no solicitado. Consumir el primero solicitado, ignorar sus duplicados incluso después de RESUME. RESULT antes del checkpoint requerido o mientras está pausado falla por protocolo. Cada callback de error se vincula a la instancia física y a su corrida. Al retirar una instancia, cambiar su estado e invalidar el intento antes de programar otro despacho. Un segundo aviso de la misma caída carece de efecto.

**Commit.** Exigir exactamente las nueve propiedades propias del esquema, rechazar propiedades adicionales y validar la fecha. Comparar por ID los nueve valores de cada registro devuelto contra su original inmutable en el lote. Usar igualdad exacta de cadenas y nulos y `Object.is` para números finitos (incluye el signo de cero). Una variación menor que 1e-6 falla antes del commit aunque conserve recordsHash. Validar el conjunto exacto de IDs del lote, ausencia de duplicados y consistencia de todos los contadores con los registros devueltos. Las comparaciones de claves son exactas. Ejecutar guardas y escritura definitiva de forma síncrona en el hilo principal. Cualquier validación diferida exige repetir las guardas justo antes de escribir. La tabla `chunkId → resultado confirmado` constituye la única fuente de la reducción final. Si llega primero el resultado válido, la caída posterior conserva ese commit. Si llega primero la caída, el resultado del intento invalidado queda descartado.

**Alcance.** La entrega es al menos una vez para los lotes de una corrida completada. Un evento puede procesarse en dos intentos. La consolidación es idempotente. El MVP detecta terminaciones ordenadas y errores observables del canal. Un Worker silencioso sin evento de error requiere intervención mediante el control de terminación. La pausa manual tiene duración abierta. El cierre de la pestaña o la pérdida del coordinador finalizan la corrida.

**Barrera de verificación.** Tras el último commit, el coordinador entra sincrónicamente en `verifying`, retira listeners y termina ambos Workers antes de iniciar el hash asíncrono. Un reinicio avanza la generación y crea otro runId. Tanto la resolución como el rechazo de la promesa solo pueden escribir en el mismo turno si runId, generación y estado verifying aún coinciden. Una corrida antigua descarta su desenlace. Esta retirada de cierre no reencola lotes.

## Canonicalización v1.0 de los registros

Fuente ejecutable de paridad: [build_reference.py](../scripts/build_reference.py). La referencia recibe números JSON finitos. El contrato del evento exige cuatro números, un ID ASCII único y no vacío, fecha UTC de gramática exacta `YYYY-MM-DDTHH:mm:ss.sssZ` (dígitos ASCII), calendario gregoriano y hora válidos; comprobar ida y vuelta con `toISOString()` para rechazar normalizaciones como el 30 de febrero o las 24 horas, cadenas en `magType` y `type`, y `place` de tipo cadena o nulo. El catálogo debe contener al menos un evento y todas las magnitudes deben ser ≥ 4,5. Comparar las cadenas por valor, conservando espacios, acentos y forma Unicode. Rechazar texto con sustitutos Unicode aislados al decodificar o validar.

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

Los hashes del manifiesto cubren bytes del archivo. La comparación con el lote original cubre los valores binarios recibidos por el proceso. El hash de registros cubre los nueve campos a la resolución pactada de seis decimales. El hash de agregados cubre conteos. Los tres controles miden integridad respecto del paquete recibido. Una sustitución conjunta del manifiesto, los datos y la referencia requiere evidencia externa de procedencia para ser detectada.

## Conversión exacta de una razón a binary64 (H-05)

La función `bigintRatioToFloat64(num, den)` recibe enteros, con denominador positivo. Para numerador cero devuelve +0. Guardar el signo y trabajar con el valor absoluto N.

1. Restar las longitudes en bits de N y den para aproximar el exponente e. Comparar N/den con 2^e por desplazamiento entero y decrementar e si la razón es menor. Así e es el piso de su logaritmo en base dos.
2. Usar el paso 2^s con s = max(e − 52, −1074). Para e > 1023 hay desbordamiento. Escalar N o den con un desplazamiento exacto para dividir la razón por el paso.
3. Obtener cociente y resto enteros. Redondear al vecino más cercano, incrementando en empate únicamente si el cociente es impar. El acarreo hasta 2^53 es exacto. En la frontera subnormal el mismo procedimiento da el mínimo normal o cero.
4. Convertir únicamente ese entero redondeado a Number, multiplicar por la potencia de dos exacta y aplicar el signo. Puede producir −0 por subdesbordamiento e infinito por desbordamiento. Una media de entradas finitas está entre sus extremos. Convertir num y den por separado a Number perdería bits antes de la división.

La prueba de la primitiva compara los ocho bytes de cada resultado con Python Fraction y struct. La paridad del conjunto de estadísticas se comprobará en M1.
