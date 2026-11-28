# Plan de pruebas y evidencia para el jurado

## Línea base reproducida en esta etapa

Desde la raíz, estas comprobaciones se pueden repetir en PowerShell con Python estándar. Invocar la función en memoria evita escribir una referencia junto al original.

```powershell
@'
import hashlib
import json
import runpy
from pathlib import Path

def load(path):
    return json.loads(Path(path).read_bytes())

manifest = load("data/manifest.json")
for name, entry in manifest["files"].items():
    payload = (Path("data") / name).read_bytes()
    assert len(payload) == entry["sizeBytes"], name
    assert hashlib.sha256(payload).hexdigest() == entry["sha256"], name

build = runpy.run_path("scripts/build_reference.py")["build_reference"]
assert build(load("data/events.json")) == load("data/reference.json")
for name in ("parity_fixture", "edge_cases_fixture"):
    fixture = load(f"tests/{name}.json")
    assert build(fixture["events"]) == fixture["expected"], name
print("OK: seis archivos, catálogo completo y dos fixtures")
'@ | python -B -
```

Resultado local del 28-11-2026: seis archivos íntegros, igualdad del objeto Python completo para los tres conjuntos. Los tres módulos TypeScript pasan `tsc --strict --target ES2022 --module ESNext --moduleResolution bundler --noEmit` con TypeScript 5.9.3. La matriz describe la aceptación del motor completo. Las comprobaciones ejecutables de M0.1 se detallan al final.

## Matriz de aceptación

| Nivel | Caso | Evidencia exigida |
| --- | --- | --- |
| Entrada | Cambiar un byte, incluso solo espacio en JSON. Alterar tamaño, digest o versión. | Fallo antes de despachar. Identificar archivo, versión o digest esperado y obtenido. |
| Dominio | Ejecutar cada fixture original con TS y comparar con `expected` y con Python. | Igualdad de los cuatro campos agregados, seis estadísticas y ambos hashes. Unicode, nulo, cero negativo, magnitud 5/6 y profundidad 70/300 cubiertos. |
| Canonicalización | Añadir vectores independientes para empates exactos ±0.0078125 y ±0.0234375, vecinos binarios, magnitud con más de seis cifras, caracteres de control, comillas y texto compuesto/descompuesto. | Comparar cadenas y bytes intermedios con Python. Para los empates positivos se esperan `"0.007812"` y `"0.023438"`. Invertir orden de eventos y de claves conserva los hashes. |
| Agregación | Casos justo antes y en 4,5 / 5 / 6 / 7 / 8 y 70 / 300. Mes observado tras un hueco. Comparar lotes de tamaños 1, 128 y uno mayor que el catálogo. | Umbral inferior incluido. Rechazo por debajo de 4,5. Categorías vacías presentes, mes ausente omitido y resultado invariante al particionado. |
| Validación | Catálogo vacío, ID vacío o duplicado, campo ausente, número no finito o nulo numérico, fecha inválida. | Diagnóstico de esquema sin iniciar procesamiento. Inyectar `NaN` como objeto en memoria. |
| Coordinador | Duplicar `RESULT` antes y después de otra asignación. Enviar un token antiguo, dueño incorrecto, canal distinto o `runId` anterior, incluso reutilizando `chunkId`. | Un commit por lote. Ningún mensaje rechazado libera al Worker ocupado. El contador y el resultado final permanecen correctos. |
| Carreras | Entregar un resultado y la caída en los dos órdenes. Repetir avisos de caída. Terminar un Worker libre y terminar ambos con trabajo pendiente. Fallar `postMessage`. | Gana la primera transición válida. Los intentos consumidos conservan su token. No se pierde un commit, no hay tercer despacho y el agotamiento queda visible. |
| Salida corrupta | Alterar `place` en un resultado válido, quitar un ID, sustituirlo por otro, duplicarlo o adulterar parciales conservando el total. | El cotejo con el original rechaza el cambio de texto antes del commit. En una prueba independiente del hash, ese mismo cambio debe alterar el digest. La cobertura detecta los IDs. Conteos incompatibles fallan antes del commit. En prueba aislada del verificador, una redistribución de conteos cambia `aggregatesHash`. |
| Reducción | Alterar solo una media esperada en una copia de la referencia en memoria. Probar una media en frontera de redondeo y hacer llegar los lotes en orden inverso. | Error de estadísticas aun con hashes iguales. Igualdad con Python para los casos válidos en cualquier orden. |
| Navegador | Ejecutar catálogo completo en dos Workers nativos, primero sin fallo y luego con terminación, bajo la URL base del build de Pages. | Los dos módulos cargan, ambos procesan lotes, cada corrida iguala la misma referencia y el caso con fallo aporta la traza siguiente. |

## Demostración reproducible de caída real

1. Servir el build estático localmente bajo una subruta. Abrir una página nueva con instrumentación de navegador (p. ej. Playwright/Chromium). Observar creación y cierre de Workers nativos. Registrar en memoria secuencia, tiempo monotónico, corrida, Worker, lote, token, transición y motivo. En CI guardar traza y resultado de la corrida.
2. Ejecutar una línea base con los 15 lotes. Verificar 15 commits y **1.901 IDs únicos**. Los hashes completos esperados son `8269a5bd1435b42dadc6f43ecd8bfb4429758ea0a39f1c303b0aa3065690c6be` para registros y `40d5dcc605758374278e28d3050195ee59d6c36d614a98d2c7b53a8608e6786e` para agregados.
3. Iniciar otra corrida con `pauseAfterFirst` solo para el primer intento de A en el lote 0. Esperar el mensaje real `CHECKPOINT(processed=1)` de A y al menos un commit de B. El punto de pausa es explícito en pantalla. El test sincroniza por eventos. Una espera fija en milisegundos haría la prueba dependiente del equipo.
4. Guardar IDs y tokens ya confirmados. Pulsar **Terminar A**. El camino de producción invoca `worker.terminate()` sobre A. Instrumentar la llamada delegando al método nativo y observar el cierre de esa instancia desde el navegador. La evidencia debe vincular la instancia al lote pausado. Debe haber exactamente dos instancias creadas en esta corrida.
5. Observar la revocación de `(A, 0, 1)` y una nueva asignación `(B, 0, 2)` con el lote completo y pausa desactivada. Exigir que B confirme el lote 0 y que ningún lote previamente confirmado vuelva a despacharse. A puede morir sin enviar un último mensaje.
6. Verificar 15 commits únicos, ningún ID perdido o duplicado, paridad de todos los campos y ambos hashes. Mostrar en pantalla el intento interrumpido, el commit de recuperación y los resultados de la comparación. Repetir con B como víctima intercambiando los roles y el lote objetivo.

El descarte tardío se prueba de manera determinista entregando una copia del viejo mensaje al manejador del coordinador después de la reasignación. Esta prueba de protocolo es independiente de la evidencia de terminación nativa.

## Pruebas ejecutables de M0.1

Desde la raíz, con Node 24, npm, Python y Pytest disponibles:

```sh
npm ci
python -m pip install -r requirements-dev.txt
python -m pytest -q tests/test_snapshot.py
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
```

Vitest ejercita el intento con checkpoint duplicado, la pérdida física y los dos órdenes de caída, la conservación de commits, las promesas de verificación diferidas, los nueve campos, la precisión inferior a 1e-6, calendario y transporte. La prueba de BigInt invoca al intérprete Python y compara los bits binary64. El [registro de auditoría](audits/NEON_ADVERSARIAL_AUDIT.md) relaciona cada problema con su prueba de aceptación.

Playwright compila el banco aislado en raíz y subruta, valida los bytes reales de events.json y ejecuta tres fallos sobre lotes sintéticos. Cada target revela su nombre `runId/A` o `runId/B`. El test observa el cierre físico del target seleccionado, comprueba que el superviviente sigue registrado y que el segundo intento devuelve el total esperado. El caso activo requiere señal después del primer cálculo y comprueba que el bucle no alcanzó su fin. El límite temporal de ese bucle pertenece exclusivamente al banco de pruebas. El caso de excepción lanza un error no capturado dentro del Worker. Los resultados científicos de los 15 lotes pertenecen a la futura prueba integrada del motor.

## Orden propuesto para CI

En GitHub Actions: verificar bytes y referencia Python → comprobar tipos y paridad TS con fixtures y catálogo → probar transiciones y salidas alteradas → compilar Vite y ejecutar las dos corridas en navegador → guardar traza y comparación esperado/obtenido. El banco versiona sus dependencias y su lockfile. La publicación del artefacto en Pages queda pendiente de la decisión de publicación.

## Protocolo de disponibilidad (M2.4-A)

- Vitest ejecuta el módulo del Worker con una cesión controlada y verifica PONG durante procesamiento y pausa, la identidad exacta y el descarte de PING sin asignación o con campos inválidos. El resultado del lote debe conservar registros y agregados.
- Vitest comprueba correlación por canal, identidad y probeId, una consulta pendiente por Worker, duplicados, respuestas tardías, limpieza por RESULT, retirada, cierre y reemplazo de corrida con el mismo runId. Simula el error de envío de PING y compara lotes, commits, contadores y referencia científica antes y después de consultar.
- Playwright ejecuta Workers nativos en Chromium en raíz y subruta. Consulta al Worker A en el checkpoint real y lo reanuda. Retiene una cesión del procesamiento desde el banco de pruebas para observar PONG antes de RESULT. Libera la cesión y exige 15 commits únicos, 1.901 eventos confirmados e igualdad con toda la referencia. La barrera pertenece a la prueba y no es un timeout ni una señal de avance.
