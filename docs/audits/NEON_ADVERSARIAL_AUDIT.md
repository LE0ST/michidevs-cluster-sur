# Auditoría adversarial Neon · M0.1

Fuente disponible: encargo «GitHub Bootstrap + Adversarial Remediation», apartados 4 y 5. Esta tabla conserva los ocho hallazgos y sus pruebas propuestas. El adjunto disponible contiene ese resumen y no identifica una revisión independiente del informe original.

| Hallazgo | Corrección del contrato | Prueba de aceptación |
| --- | --- | --- |
| H-01 · Deserialización | `messageerror` retira al Worker del listener físico. Un `message` vigente malformado falla por protocolo. | Canal ocupado, libre, última instancia y trama inválida. Comprobar reencolado, presupuesto y estado terminal. |
| H-02 · Checkpoint repetido | Conservar la petición y el consumo del checkpoint durante todo el intento. | CHECKPOINT → RESUME → CHECKPOINT repetido → RESULT. Probar checkpoint espontáneo, resultado prematuro y lote unitario. |
| H-03 · Verificación antigua | Entrar en `verifying` y retirar listeners y Workers antes del primer `await`. Validar corrida y generación inmediatamente antes de publicar el desenlace. | Diferir el hash, reiniciar y después resolver o rechazar la promesa anterior. |
| H-04 · Caída en reposo | Marcar `terminated` aun si la instancia está libre. Mantener commits. Fallar al perder el último Worker si queda trabajo. | B libre cae y A completa. B cae y después A. Ambos caen con trabajo pendiente. Caída tras el último commit. |
| H-05 · Redondeo de la media | Convertir el cociente exacto BigInt a binary64 con empate al par, incluidos subnormales. | Comparación bit a bit con Python para sumas mayores que 53 bits, empates, frontera normal/subnormal y razones enormes. |
| H-06 · Resolución del digest | v1.0 conserva seis decimales. Validar nueve propiedades exactas, calendario UTC y correspondencia exacta con el original de la asignación. | Añadir atributo, quitar campo, alterar un número por debajo de 1e-6 y usar una fecha imposible. |
| H-07 · Transporte estático | Validar bytes recibidos con `arrayBuffer.byteLength` y SHA-256. Resolver la base con URL, preservar bytes en Git y empaquetar Worker ES. | Servir build en raíz y subruta, variar u omitir Content-Length y detectar corrupción de longitud o digest. |
| H-08 · Evidencia física | Vincular A/B a instancias del navegador por corrida y nombre. Observar cierre real y superviviente. | Terminar durante cómputo activo y desde checkpoint, y provocar excepción no capturada. En integración repetir sobre lotes reales y comparar con Python. |

## Discrepancias de partida registradas antes de la corrección

- GitHub ya contenía el repositorio público vacío de LE0ST. El bootstrap reutiliza el remoto indicado y conserva el commit base en `main`.
- El inventario carecía de cargador, coordinador funcional, Playwright y app Vite. M0.1 incorpora reglas ejecutables, un cargador de bytes y un banco de navegador acotado. El E2E del catálogo queda para la integración del motor.
- La matriz anterior proponía observar un `recordsHash` distinto tras alterar `place` en el Worker. Con H-06 el commit rechaza primero el registro alterado. La sensibilidad del hash se prueba por separado en el dominio científico.
- El lote unitario con pausa permanece pendiente tras procesar el registro hasta `RESUME`. El alcance de Web Crypto es localhost o HTTPS. Un Worker silencioso requiere intervención manual en el MVP.
