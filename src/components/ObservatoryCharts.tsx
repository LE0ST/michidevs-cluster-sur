import { useEffect, useRef } from "react";
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Legend,
  LinearScale,
  Tooltip,
  type ChartConfiguration,
} from "chart.js";
import type { Aggregates } from "../types/app";
import { compareAsciiOrdinal, MAGNITUDE_BINS } from "../domain/canonical";

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend);

interface ObservatoryChartsProps {
  readonly aggregates: Aggregates;
}

function useBarChart(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  labels: readonly string[],
  values: readonly number[],
  colors: string | readonly string[],
  datasetLabel: string,
  horizontal = false,
): void {
  const chartRef = useRef<Chart<"bar", number[], string> | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const config: ChartConfiguration<"bar", number[], string> = {
      type: "bar",
      data: {
        labels: [...labels],
        datasets: [
          {
            label: datasetLabel,
            data: [...values],
            backgroundColor: Array.isArray(colors) ? [...colors] : colors,
            borderRadius: 4,
            maxBarThickness: 38,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: horizontal ? "y" : "x",
        animation: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#0d1b26",
            titleFont: { family: "Inter, sans-serif", weight: "bold" },
            bodyFont: { family: "JetBrains Mono, monospace" },
          },
        },
        scales: {
          x: {
            grid: { display: horizontal, color: "#e6edf2" },
            ticks: { color: "#435766", font: { size: 11 } },
          },
          y: {
            beginAtZero: true,
            grid: { display: !horizontal, color: "#e6edf2" },
            ticks: { color: "#435766", precision: 0, font: { size: 11 } },
          },
        },
      },
    };

    if (chartRef.current) {
      chartRef.current.destroy();
    }
    chartRef.current = new Chart(canvas, config);

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [canvasRef, labels, values, colors, datasetLabel, horizontal]);
}

export default function ObservatoryCharts({ aggregates }: ObservatoryChartsProps) {
  const monthlyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const magCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const depthCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const monthKeys = Object.keys(aggregates.monthlyCounts).sort(compareAsciiOrdinal);
  const monthValues = monthKeys.map((k) => aggregates.monthlyCounts[k] ?? 0);

  const magLabels = MAGNITUDE_BINS.map((b) => `M ${b}`);
  const magValues = MAGNITUDE_BINS.map((b) => aggregates.magnitudeCounts[b]);
  const magColors = ["#0b6e79", "#2a8c82", "#d48a1f", "#c84b31", "#7f1d1d"];

  const depthLabels = ["Superficial (<70 km)", "Intermedia (70–300 km)", "Profunda (≥300 km)"];
  const depthValues = [
    aggregates.depthCounts.shallow,
    aggregates.depthCounts.intermediate,
    aggregates.depthCounts.deep,
  ];
  const depthColors = ["#c84b31", "#d48a1f", "#1e6091"];

  useBarChart(monthlyCanvasRef, monthKeys, monthValues, "#0b6e79", "Eventos por mes (UTC)");
  useBarChart(magCanvasRef, magLabels, magValues, magColors, "Eventos por magnitud");
  useBarChart(depthCanvasRef, depthLabels, depthValues, depthColors, "Eventos por profundidad", true);

  return (
    <div className="charts-grid">
      <article className="panel chart-panel chart-wide">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">¿Cuántos sismos ocurren cada mes?</h3>
            <p className="panel-subtitle">Actividad sísmica durante el periodo seleccionado (UTC). Noviembre de 2026 está incompleto.</p>
          </div>
          <span className="mono chart-badge">{monthKeys.length} meses</span>
        </div>
        <div className="chart-canvas-wrap">
          <canvas ref={monthlyCanvasRef} aria-label="Gráfico de frecuencia sísmica mensual" />
        </div>
      </article>

      <article className="panel chart-panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">¿Qué magnitudes son más frecuentes?</h3>
            <p className="panel-subtitle">Distribución de los sismos por magnitud</p>
          </div>
          <span className="mono chart-badge">{aggregates.totalEvents.toLocaleString("es-ES")} sismos</span>
        </div>
        <div className="chart-canvas-wrap">
          <canvas ref={magCanvasRef} aria-label="Histograma de magnitudes" />
        </div>
      </article>

      <article className="panel chart-panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Distribución por profundidad</h3>
            <p className="panel-subtitle">Umbrales geofísicos estándar (70 km y 300 km)</p>
          </div>
          <span className="mono chart-badge">3 bandas</span>
        </div>
        <div className="chart-canvas-wrap">
          <canvas ref={depthCanvasRef} aria-label="Distribución de eventos por profundidad" />
        </div>
      </article>
    </div>
  );
}