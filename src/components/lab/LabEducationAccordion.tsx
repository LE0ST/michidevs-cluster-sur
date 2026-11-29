export default function LabEducationAccordion() {
  return (
    <section className="panel lab-edu-accordion" aria-labelledby="lab-edu-heading">
      <div className="panel-header">
        <div>
          <span className="topology-eyebrow mono">EXPERIENCIA EDUCATIVA · AULA Y DIVULGACIÓN</span>
          <h3 id="lab-edu-heading" className="panel-title">
            Comprende en cuatro preguntas qué ocurre bajo el capó
          </h3>
          <p className="panel-subtitle">
            Recurso didáctico para clases de programación, computación paralela, ciencia de datos, ingeniería y
            visualización científica.
          </p>
        </div>
      </div>

      <div className="lab-edu-grid">
        <details className="lab-edu-item">
          <summary>¿Qué es un Worker?</summary>
          <p>
            Es un hilo de ejecución real del navegador (<span className="mono">Web Worker</span>) separado de la
            pantalla. Trabaja en segundo plano para que los cálculos pesados no congelen los mapas ni los botones.
          </p>
        </details>

        <details className="lab-edu-item">
          <summary>¿Por qué dividir el trabajo en lotes?</summary>
          <p>
            Repartir el catálogo en lotes independientes permite procesar varias partes en paralelo y, si algo falla a
            mitad de camino, reintentar solo el lote pendiente sin perder lo que ya estaba confirmado.
          </p>
        </details>

        <details className="lab-edu-item">
          <summary>¿Qué ocurre si uno falla?</summary>
          <p>
            Al desconectar Worker B, el coordinador devuelve su lote inconcluso a la cola, conserva intactos los lotes ya
            confirmados y lo reasigna a Worker A con un nuevo número de intento (<span className="mono">attemptToken</span>).
          </p>
        </details>

        <details className="lab-edu-item">
          <summary>¿Cómo sabemos que el resultado sigue siendo correcto?</summary>
          <p>
            Verificamos cero registros perdidos, cero duplicados y paridad matemática exacta + huella{" "}
            <span className="mono">SHA-256</span> frente a la referencia calculada en Python.
          </p>
        </details>
      </div>
    </section>
  );
}
