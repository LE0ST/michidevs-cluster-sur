# Handoff de interfaz · Juan Andrés

## Objetivo

Construir una interfaz clara para dos tareas: explorar los sismos históricos del snapshot y observar una recuperación real ante la terminación de uno de los dos Workers. La interfaz no debe implementar otra vez las reglas científicas ni modificar el catálogo.

## API disponible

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

## Reglas de producto y ciencia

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
