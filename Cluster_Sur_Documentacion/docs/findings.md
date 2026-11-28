# Hallazgos para frontend
Resultados guardados del notebook ampliado; validar contra ZIP final antes de publicar.

| Indicador | Resultado |
|---|---:|
| Eventos | 1901 |
| Enero–octubre 2025 | 757 |
| Enero–octubre 2026 | 932 |
| Diferencia relativa | +23.1% |
| Magnitud media en esos periodos | 4.83 / 4.81 |
| Magnitud máxima en esos periodos | 7.6 / 7.7 |
| Distancia mediana a límite modelado | 56.82 km |
| Epicentros en zonas de deformación | 1331 (70.0%) |

Placas de epicentro: Sudamericana 857, Caribe 397, Norteamericana 246, Nazca 148, Pacífico 86, Antártica 62, Cocos 51, Africana 50, Scotia 4. Límite cercano: convergente 961, divergente 424, transformante 289, no determinado 227. No atribuir causalidad.

DBSCAN: 50 km: 74 grupos, 1242 agrupados, 659 sin grupo; 100 km: 56 grupos, 1646 agrupados, 255 sin grupo; 200 km: 24 grupos, 1828 agrupados, 73 sin grupo. No interpretar ruido como peligro. Etiquetas dependen del snapshot.

## Visualizaciones recomendadas
- Mapa: lat/lon, tamaño por magnitud, color y leyenda por profundidad; tooltip con fecha UTC, place, magType, profundidad e ID. Enlace https://earthquake.usgs.gov/earthquakes/eventpage/{id}/overview.
- Comparación mensual por año: noviembre 2026 parcial, diciembre 2026 sin cobertura; comparación anual enero–octubre. No confundir ausencia de cobertura con cero eventos.
- Histogramas de magnitud y profundidad: reglas del contrato. Gráfico por placa y distribución de distancia a límites como contexto, no riesgo.
- Comparador educativo: dos magnitudes separadas por una unidad representan aproximadamente 32 veces la energía estimada; no 32 veces el daño. Mostrar tipos de magnitud y advertencia.
- Laboratorio: estados de workers, lotes conservados y reasignados, hashes esperados/obtenidos, faltantes/duplicados, tiempo medido. Etiquetar cualquier retardo artificial de demostración.
