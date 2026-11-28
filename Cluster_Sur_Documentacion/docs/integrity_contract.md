# Contrato de integridad v1.0 — provisional hasta paridad
Entrada: events.json. Campos protegidos en orden: id, timeUtc, lat, lon, depthKm, mag, magType, place, type. Validar IDs únicos y no vacíos, números finitos y esquema antes de procesar. Ordenar por id ascendente ordinal (IDs ASCII); no usar localeCompare. Cada registro se representa como array en ese orden. Números lat/lon/depthKm/mag se convierten a cadenas de seis decimales con la regla Python format(float(x), '.6f'); -0.000000 pasa a 0.000000. Nulos permanecen null. Serializar array de registros JSON compacto, Unicode sin escapes innecesarios, UTF-8, SHA-256 hexadecimal minúsculo. No normalizar texto ni fechas de nuevo.

Advertencia: seis decimales no protegen cambios inferiores a esa resolución; comprobar precisión original y paridad de redondeo (no asumir equivalencia de toFixed). Si falla, acordar representación exacta o redondeo común, incrementar versión y regenerar referencias, manifiesto y fixtures juntos.

Agregados: objeto totalEvents, monthlyCounts (YYYY-MM UTC, meses observados), magnitudeCounts (4.5-4.9: [4.5,5), 5.0-5.9: [5,6), 6.0-6.9: [6,7), 7.0-7.9: [7,8), 8.0+: >=8), depthCounts (shallow <70, intermediate [70,300), deep >=300). Incluir categorías de magnitud/profundidad con cero. Ordenar claves recursivamente, JSON compacto UTF-8, SHA-256. Estadísticas de promedio a cuatro decimales quedan fuera de este hash.

Hashes de archivos: bytes exactos, no JSON reserializado. Comparar con manifest.files. No prueban autenticidad del proveedor ni protegen frente a sustitución conjunta del manifiesto.

Workers: ASSIGN(chunkId, attemptToken, registros) y RESULT(chunkId, attemptToken, registros y agregados parciales). Aceptar una sola respuesta por lote e intento vigente. Ante terminate(), reencolar lote no confirmado, conservar confirmados y rechazar mensajes tardíos. Verificar IDs faltantes/duplicados, conteos y ambos hashes calculados sobre resultados reales, no sobre la entrada intacta. Si se filtra, calcular referencia independiente para la misma selección. No prometer recuperación de cierre de pestaña o caída del coordinador.

Pruebas: fixtures real y sintético, catálogo completo, permutación, alteración de magnitud, faltante, duplicado, conteo incorrecto, mensajes tardíos y terminación real. Registrar evidencia; paridad TypeScript aún no confirmada.
