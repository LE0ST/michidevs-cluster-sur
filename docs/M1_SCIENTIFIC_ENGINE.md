# M1 · motor científico TypeScript

## Objetivo

Reproducir en TypeScript la referencia independiente que genera scripts/build_reference.py. El motor no descarga datos ni modifica el snapshot. Recibe el catálogo ya validado y produce conteos, estadísticas y los dos digests definidos por la canonicalización 1.0.

## Alcance de esta entrega

- Validación de los nueve campos del evento, fecha UTC, números finitos, magnitud mínima, texto Unicode y unicidad de IDs.
- Clasificación de magnitudes y profundidades con los límites documentados en docs/CONTRACTS.md.
- Conteos mensuales y combinación determinista de parciales de lotes.
- Canonicalización de los nueve campos protegidos, ordenados por ID ASCII.
- Redondeo decimal exacto al más cercano con empate al par, usando la representación binary64 y BigInt.
- Medias calculadas a partir de la suma racional exacta de los binary64 y convertidas una sola vez a binary64.
- SHA-256 de registros y agregados mediante Web Crypto.
- Comparación de referencia con rutas de los campos que difieren.

## Garantías y límites

El hash de registros cubre los nueve campos protegidos a seis decimales, de acuerdo con la versión 1.0. La aceptación de resultados de Workers debe seguir usando la comparación exacta de los nueve campos originales antes del commit: esa comparación detecta cambios inferiores a la precisión del digest.

Los hashes permiten comprobar consistencia respecto del snapshot y la referencia recibidos. No autentican criptográficamente que el origen sea USGS ni sustituyen una firma digital.

Las medias no se calculan promediando medias parciales. La suma exacta se realiza sobre los valores binary64 originales y se convierte una sola vez, para conservar la paridad con statistics.mean de Python.

## Pruebas

tests/unit/scientific-engine.test.ts cubre los dos fixtures, el catálogo completo de 1.901 eventos, los límites de redondeo, cambios en campos protegidos, diferencias de referencia y combinación de lotes de 1, 128 y más de 1.901 elementos.

La aceptación de esta etapa exige que CI ejecute npm run typecheck y npm test. Hasta que el workflow termine correctamente, el código se considera implementado pero no validado.
