# Diccionario de datos

## events.json — contrato principal
| Campo | Tipo | Significado |
|---|---|---|
| id | string | Identificador único USGS; clave de unión |
| timeUtc | string | Fecha del evento UTC, ISO 8601 con milisegundos |
| lat | number | Latitud, grados decimales |
| lon | number | Longitud, grados decimales |
| depthKm | number | Profundidad en km |
| mag | number | Magnitud reportada, adimensional |
| magType | string | Tipo de magnitud (mb, mww, mwr, ml, md, mw) |
| place | string/null | Descripción USGS, no país normalizado |
| type | string | Tipo de evento; earthquake en el snapshot |

## events_enriched.csv — columnas originales y derivadas
| Campo | Significado / unidad |
|---|---|
| time, updated | Fecha UTC del evento y actualización |
| latitude, longitude, depth | Coordenadas en grados; profundidad km |
| mag, magType, id, place, type | Equivalentes a JSON |
| nst, magNst | Número de estaciones de localización y magnitud |
| gap, dmin | Brecha azimutal y distancia angular mínima a estación, grados |
| rms | Residual temporal RMS, segundos |
| horizontalError, depthError | Incertidumbre en km |
| magError | Incertidumbre de magnitud; dos nulos en notebook |
| net, locationSource, magSource | Red y fuentes de localización/magnitud |
| status | Estado de revisión |
| year, month, day, hour, minute, second, quarter, date | Componentes temporales UTC |
| day_of_week | 0 lunes a 6 domingo |
| depth_category | Superficial (<70), Intermediate (70 a <300), Deep (>=300), km |
| distance_km, direction | Distancia y dirección respecto a localidad descrita por USGS; pueden faltar |
| location, locality, region | Texto extraído de place; no geocodificación administrativa |
| location_type | Distance-based o Region-based |
| cluster_50km, cluster_100km, cluster_200km | Etiqueta DBSCAN; -1 sin agrupación; no es peligro |
| plate, plate_code, subplate | Placa principal, código y subplaca del epicentro superficial |
| plate_type | deformation zone, rigid plate, microplate |
| crust_type | continental u oceanic |
| boundary_distance_km | Distancia aproximada al límite modelado más cercano, km |
| nearest_boundary_type | Tipo original de límite cercano |
| boundary_plate1, boundary_plate2 | Placas asociadas a ese límite |
| boundary_type_es | Traducción del tipo de límite |
| boundary_group | Convergente, Divergente, Transformante, No determinado |
| everest_equivalent | Profundidad / 8.84886 km |
| relative_energy | 10^(1.5*(mag-4.5)), estimación relativa |
| football_fields_equivalent | Distancia al límite / 0.105 km |

No confundir `distance_km` (localidad) con `boundary_distance_km`. El perfil andino usa una distancia propia en una copia local, no en el CSV general. Los nulos no equivalen a cero. Unir por id, nunca por posición. Verificar encabezados del CSV final antes de integrar.

## GeoJSON
EPSG:4326; coordenadas GeoJSON [longitud, latitud]. 
Placas: propiedades plate, plate_code, subplate, poly_name, plate_type, crust_type, sea_name, domain, area, plate_ref, plate_id, id. 
Límites: feature_id, feature, type, comment, plate1, plate2, level, length. 
No asumir unidades de area/length sin metadatos originales. Capas recortadas a la región; distancias calculadas con límites globales.
