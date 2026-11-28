# Handoff de interfaz · Juan Andrés

## Objetivo

Construir una interfaz clara para dos tareas: explorar los sismos históricos del snapshot y observar una recuperación real ante la terminación de uno de los dos Workers. La interfaz no debe implementar otra vez las reglas científicas ni modificar el catálogo.

## API original del banco independiente M2

Importar desde src/coordinator/engine.ts:

- browserWorkerFactory
- SeismicCoordinator
- CoordinatorSnapshot

Crear el coordinador:

    const coordinator = new SeismicCoordinator(browserWorkerFactory, (snapshot) => {
      // actualizar la vista a partir de la instantánea
    });

Cargar los datos con src/data/resource.ts:

1. Obtener data/manifest.json.
2. Resolver snapshotUrl("events.json") y snapshotUrl("reference.json").
3. Pasar cada archivo por readVerifiedBytes usando sizeBytes y sha256 del manifiesto.
4. Decodificar UTF-8 y parsear JSON.
5. No modificar los eventos originales.

Iniciar una demostración:

    coordinator.start(events, reference, {
      chunkSize: 128,
      pauseOn: { workerId: "A", chunkId: 0 }
    });

Acciones disponibles:

- getSnapshot(): CoordinatorSnapshot | null
- terminateWorker("A" | "B")
- resumeWorker("A" | "B")
- dispose()

La pausa ocurre después de procesar el primer registro del lote 0 en A. El usuario puede terminar A; B recibirá el lote completo con token 2. No presentar una animación ficticia: el Worker es físico y la prueba E2E ya observa su cierre.

## Secciones recomendadas

### 1. Observatorio

- Resumen superior: 1.901 eventos, periodo cubierto, magnitud mínima/media/máxima y profundidad.
- Filtros sencillos: periodo, magnitud, profundidad y búsqueda por lugar.
- Mapa con puntos por evento; tamaño y color deben tener leyenda y explicación.
- Gráfico mensual, distribución de magnitudes y bandas de profundidad.
- Tabla de eventos con fecha UTC, magnitud, profundidad, lugar e ID.
- Mostrar procedencia del catálogo y enlace a USGS cuando el identificador permita construirlo con seguridad.

### 2. Laboratorio de resiliencia

- Estado general: esperando, procesando, verificando, verificado o fallido.
- Dos tarjetas A/B: activo, ocupado, pausado o terminado.
- Progreso de lotes y eventos confirmados.
- Historial legible: lote asignado, checkpoint, pérdida, reasignación, commit y verificación.
- Botón de demostración, botón para terminar A y botón para reanudar cuando corresponda.
- Resultado final: total esperado/obtenido, dos hashes y estado de verificación.
- Mensaje visible: el sistema recupera tareas ante la terminación de un Worker mientras el coordinador sigue activo; no tolera el cierre de la pestaña ni predice terremotos.

## Reglas de producto y ciencia del handoff original

- Los filtros afectan solo la exploración. La verificación científica se ejecuta sobre los 1.901 eventos completos, no sobre el subconjunto filtrado.
- No confundir magnitud con intensidad, riesgo o daños.
- No usar palabras como predicción, alerta temprana o tiempo real.
- Identificar que el catálogo es histórico y que el último periodo puede estar incompleto.
- No mostrar capas tectónicas hasta cerrar la versión exacta, licencia y atribución de los archivos derivados.
- No afirmar que SHA-256 autentica al USGS. Explicar que comprueba integridad y reproducibilidad frente al snapshot fijado.

## Accesibilidad y presentación

- Priorizar móvil y escritorio; una sola columna en pantallas estrechas.
- Etiquetas en español, unidades visibles y textos cortos.
- No depender solo del color para diferenciar magnitudes o estados.
- Contraste suficiente, foco de teclado visible, controles con nombres accesibles y tablas legibles.
- En mapa, incluir leyenda, escala o explicación y una alternativa tabular.
- Evitar paneles con demasiados números técnicos; mostrar detalles avanzados bajo demanda.

## Criterio de aceptación visual

Una persona sin formación en datos debe poder responder:
1. ¿Qué zona y periodo estoy viendo?
2. ¿Qué significa la magnitud de un evento?
3. ¿Qué ocurrió cuando terminó A?
4. ¿Cómo sabemos que B completó el trabajo sin duplicar ni perder registros?

El flujo de recuperación debe poder demostrarse en menos de un minuto y la vista del observatorio debe seguir siendo útil aunque no se active el laboratorio.

## Contrato de integración Frontend · Laboratorio de Resiliencia (M2.4-C)

### Adaptador público (`src/coordinator/runtime.ts` y `src/types/app.ts`)

`createCoordinatorAdapter(workerFactory = createBrowserSeismicWorker)` expone el contrato `CoordinatorAdapter` consumido por `App.tsx` y `ResilienceLabView.tsx`:

- `getSnapshot(): LabRunSnapshot` — instantánea estable para `useSyncExternalStore`.
- `subscribe(listener): () => void` — suscripción con aislamiento de excepciones por oyente (`emit()`).
- `start(config: LabRunConfig): void` — inicia nueva generación con Workers físicos `seismic.worker.ts` nombrados `${runId}/${workerId}`.
- `requestWorkerProbe(workerId: WorkerId): number | null` — envía una consulta manual puntual `PING` al Worker ocupado, registrando antes el `probeId` en el ledger de consultas pendientes. Devuelve `null` si la corrida no está en curso, el Worker no está `busy`, ya hay una consulta pendiente para ese Worker o falla el envío.
- `resumePausedWorker(workerId: WorkerId): void` — reanuda la asignación pausada en checkpoint.
- `terminateWorker(workerId: WorkerId): void` — invoca `worker.terminate()` sobre la instancia física y dispara la recuperación del lote en curso.
- `reset(): void` y `dispose(): void` — cierran Workers activos, limpian temporizadores y consultas pendientes e incrementan generación.

### Semántica diagnóstica en `ResilienceLabView`

- Cada tarjeta de Worker (`A` y `B`) ofrece un botón manual `Diagnosticar A/B (PING)` deshabilitado cuando el Worker no está `busy` o ya existe una consulta `pending`.
- El estado diagnóstico (`worker.probe`) muestra `idle`, `pending`, `answered` (`procesando` o `en pausa`) o `send_failed`, y distingue explícitamente disponibilidad del event loop frente a progreso, checkpoint o commit científico.
- Las entradas `probe_sent`, `probe_answered`, `probe_rejected` y `probe_send_failed` quedan registradas en la bitácora cronológica y en el JSON exportable sin alterar el ledger científico ni programar sondeos periódicos.

Las respuestas obsoletas de un canal ya retirado o cuando la corrida dejó de estar activa se ignoran sin aumentar el contador. Un estado ANSWERED conservado después de un commit o una retirada describe la última respuesta de la corrida y no certifica que el Worker siga vivo. Revisar con Juan la legibilidad de ese carácter histórico, el foco de teclado, los anuncios de estados y el diseño a ancho móvil.

El catálogo completo se contrasta con `reference.json` de Python. Cuando el observatorio envía una selección filtrada, el laboratorio usa esa selección y distingue su referencia secuencial local. El banco independiente sigue ejerciendo el catálogo completo. `App.tsx` crea únicamente `createCoordinatorAdapter` para la corrida de React.
