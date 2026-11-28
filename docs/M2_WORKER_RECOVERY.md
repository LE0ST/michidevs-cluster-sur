# M2 · ejecución y recuperación con Web Workers

## Propósito

Conectar el contrato de M0.1 y el motor científico M1 para procesar el catálogo real mediante dos Web Workers dedicados, cada uno con estado de ejecución independiente. El coordinador de la pestaña conserva los eventos originales, la cola, los intentos y los resultados confirmados.

## Flujo

1. Validar el catálogo y dividirlo en lotes contiguos configurables (128 por defecto).
2. Crear A y B y asignar un lote a cada Worker libre.
3. Procesar eventos dentro del Worker y devolver registros originales más agregados parciales.
4. Validar identidad, intento, nueve campos, cobertura y agregados antes de confirmar un lote.
5. Ante terminación o error de un Worker, retirar el canal, conservar commits y reasignar el lote incompleto al superviviente con un token nuevo.
6. Reducir los resultados confirmados, recombinar los agregados y verificar contra la referencia Python.
7. Cerrar ambos Workers antes de calcular el digest final.

## Demostración

La opción pauseOn solicita un checkpoint real después del primer evento del lote seleccionado. La interfaz puede mostrar el checkpoint y permitir terminar el Worker. El superviviente recibe el lote completo con un attemptToken nuevo; no hereda el parcial del Worker terminado.

El escenario no simula una caída de máquina ni del coordinador. Si se cierra la pestaña, la corrida en memoria termina. La garantía demostrada es recuperación de tareas ante la terminación de uno de los dos Workers mientras vive el coordinador.

## Pruebas y evidencia

- tests/unit/coordinator-engine.test.ts cubre checkpoint, reasignación, entrega al menos una vez, mensajes tardíos, integridad de registros y verificación final.
- tests/browser/production.spec.ts ejecuta el Worker de producción en Chromium con el snapshot real de 1.901 eventos.
- La prueba provoca la terminación física de A después del checkpoint, observa que B recibe el lote 0 con attemptToken 2 y espera la verificación completa.
- La prueba se ejecuta tanto en raíz como bajo la subruta /michidevs-cluster-sur/.
- GitHub Actions, ejecución 46163307963, concluyó correctamente el 28-11-2026. Incluye snapshot Python, TypeScript estricto, Vitest, Playwright y Chromium.

M2 queda implementado y validado en CI. La revisión final del equipo y la integración de la interfaz de usuario siguen pendientes.
