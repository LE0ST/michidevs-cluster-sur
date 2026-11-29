import { expect } from "@playwright/test";
import { test } from "./console-audit";

test.describe("M2.6-C/D · Datos curiosos interactivos, Prepárate y Mochila ciudadana", () => {
  test("comparador energético, profundidad, placas tectónicas cruzadas, pulso mensual e historia Pisco 2007", async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(baseURL!);
    await expect(page.locator(".integrity-pill")).toContainText(/1[.,]?901 sismos registrados/, { timeout: 20000 });

    // Flujo cruzado Actividad sísmica -> Inspector -> Comparar energía -> Datos curiosos
    await page.getByRole("button", { name: /Mayor sismo/i }).click();
    await page.getByRole("button", { name: /Comparar energía/i }).click();
    await expect(page.locator(".focus-event-banner")).toBeVisible();

    // C2: casos clave del comparador + teclado + inversión + metodología colapsable
    await page.getByRole("button", { name: "Iguales (6.0 vs 6.0)" }).click();
    await expect(page.getByTestId("comparator-energy-ratio")).toContainText("1.00×");
    await expect(page.getByTestId("comparator-amplitude-ratio")).toContainText("1.00×");

    await page.getByRole("button", { name: "+0.1 (6.1 vs 6.0)" }).click();
    await expect(page.getByTestId("comparator-energy-ratio")).toContainText("1.41×");
    await expect(page.getByTestId("comparator-amplitude-ratio")).toContainText("1.26×");

    await page.getByRole("button", { name: "+1.0 (~32× energía)" }).click();
    await expect(page.getByTestId("comparator-energy-ratio")).toContainText("31.6×");
    await expect(page.getByTestId("comparator-amplitude-ratio")).toContainText("10.0×");

    await page.getByRole("button", { name: "+2.0 (~1,000× energía)" }).click();
    await expect(page.getByTestId("comparator-energy-ratio")).toContainText(/1[.,]?000×/);
    await expect(page.getByTestId("comparator-amplitude-ratio")).toContainText("100×");
    await expect(page.locator(".clamp-disclosure")).toBeVisible();

    await page.getByRole("button", { name: "Invertir A ↔ B" }).click();
    await expect(page.getByTestId("comparator-energy-headline")).toContainText("Sismo B");

    const sliderA = page.getByLabel("Magnitud del Sismo A");
    await sliderA.focus();
    await page.keyboard.press("ArrowRight");
    await expect(sliderA).toHaveValue("5.6");

    await page.getByRole("button", { name: "Extremos (4.5 vs 8.5)" }).click();
    await expect(page.getByTestId("comparator-energy-ratio")).toContainText(/1[.,]?000[.,]?000×/);

    const methodDetails = page.locator("#exp-comparador .edu-methodology-details");
    await expect(methodDetails).not.toHaveAttribute("open", "");
    await methodDetails.locator("summary").click();
    await expect(methodDetails).toHaveAttribute("open", "");

    // C3: Explorador visual de profundidad + terremoto más profundo dinámico
    await page.getByRole("button", { name: /Descubre el terremoto más profundo/i }).click();
    await expect(page.locator("#exp-profundidad")).toContainText("648.3 km");
    await expect(page.locator("#exp-profundidad")).toContainText("Profunda (≥ 300 km)");
    await expect(page.locator("#exp-profundidad")).toContainText("Escala vertical no lineal");

    const depthSlider = page.getByLabel("Profundidad focal en kilómetros");
    await depthSlider.fill("25");
    await expect(page.locator("#exp-profundidad")).toContainText("25.0 km");
    await expect(page.locator("#exp-profundidad")).toContainText("Superficial (< 70 km)");

    // C5: Pulso mensual del catálogo + período + clic en barra
    await page.getByRole("button", { name: /Año 2025/i }).click();
    await expect(page.locator("#exp-catalogo")).toContainText("Año oficial completo 2025");
    const firstMonthBar = page.locator("#exp-catalogo .monthly-bar-btn").first();
    await firstMonthBar.click();
    await expect(page.getByTestId("monthly-detail-strip")).toContainText("2025-01");
    await page.getByRole("button", { name: /2025–2026 \(1[.,]?901\)/i }).click();

    // C6: Pisco 2007 Cuadro 1 exacto + cambio de clasificación + metodología
    await expect(page.getByTestId("pisco-total-estimate")).toHaveText("≈ US$ 1.277 millones");
    await expect(page.locator("#exp-pisco")).toContainText("S/ 3.978 millones");
    await page.locator("#exp-pisco summary").click();
    await expect(page.locator("#exp-pisco .edu-methodology-body")).toContainText("3,977,812,588");
    await expect(page.locator("#exp-pisco .edu-methodology-body")).toContainText("S/. 2");
    await expect(page.locator("#exp-pisco .edu-methodology-body")).toContainText("3.114");
    await page.locator(".pisco-sector-cards").getByRole("button", { name: /Infraestructura/i }).click();
    await expect(page.locator(".pisco-selected-detail")).toContainText("S/. 360,996,474");
    await page.getByRole("button", { name: "Directos (80.1%) vs. Indirectos (19.9%)" }).click();
    await expect(page.locator(".pisco-nature-grid")).toContainText("S/. 3,186,655,523");
    await expect(page.locator(".pisco-nature-grid")).toContainText("S/. 791,157,063");

    // C4: ¿Por qué tiembla tanto el Pacífico? -> Ver placas en el mapa de Actividad sísmica
    await expect(page.getByRole("heading", { name: "¿Por qué tiembla tanto el Pacífico?" })).toBeVisible();
    await page.getByRole("button", { name: /Descenso de la placa/i }).click();
    await page.getByRole("button", { name: /Ver placas tectónicas en el mapa/i }).click();
    await expect(page.locator(".leaflet-host")).toHaveClass(/leaflet-container/);
    await expect.poll(() => page.locator(".leaflet-tectonic-pane path").count()).toBeGreaterThan(0);
  });

  test("Prepárate INDECI, checklist interactivo de mochila (0/8 inicial, persistencia, reinicio) y puente a Ciencia verificable", async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(baseURL!);
    await page.evaluate(() => localStorage.clear());

    await page.getByRole("button", { name: "Prepárate" }).click();
    await expect(page.getByRole("heading", { name: /Antes · Durante · Después/i })).toBeVisible();
    await page.getByText("Recursos locales — Perú", { exact: true }).click();
    await expect(page.locator("#prep-guia")).toContainText("Los números de emergencia y protocolos oficiales varían según el país.");
    await expect(page.locator("#prep-guia")).toContainText("IFRC · Terremotos");
    await expect(page.locator("#prep-guia")).toContainText("UNESCO-IOC · Tsunami Ready");
    await expect(page.locator("#prep-guia")).toContainText("USGS · Durante un terremoto");
    await expect(page.locator("#prep-guia")).toContainText("116");
    await expect(page.locator("#prep-guia")).toContainText("no es una autoridad oficial de emergencias");

    // Filtrar entorno Zona costera en Prepárate
    await page.getByRole("button", { name: "Zona costera" }).click();
    await expect(page.locator("#prep-despues")).toContainText("aléjate hacia zonas altas");

    // D2: Mochila inicialmente vacía 0 / 8 -> marcar 2 ítems -> persiste al recargar -> reiniciar a 0 / 8
    await expect(page.getByTestId("kit-progress-counter")).toContainText("0 / 8");
    await page.getByText("Agua embotellada sin gas").click();
    await page.getByText("Linterna con pilas de repuesto").click();
    await expect(page.getByTestId("kit-progress-counter")).toContainText("2 / 8");

    await page.reload();
    await page.getByRole("button", { name: "Prepárate" }).click();
    await expect(page.getByTestId("kit-progress-counter")).toContainText("2 / 8");

    await page.getByRole("button", { name: "Reiniciar lista" }).click();
    await expect(page.getByTestId("kit-progress-counter")).toContainText("0 / 8");

    // Puente a Ciencia verificable
    await page.getByRole("button", { name: /Ir a Ciencia verificable/i }).click();
    await expect(page.getByRole("button", { name: "Iniciar 2 Workers" })).toBeVisible();
  });

  test("Datos curiosos y Prepárate son 100% responsivos en 6 viewports sin scroll horizontal (320×568 a 1440×960)", async ({
    page,
    baseURL,
  }) => {
    const viewports = [
      { width: 320, height: 568 },
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
      { width: 768, height: 1024 },
      { width: 1440, height: 960 },
    ];

    await page.goto(baseURL!);
    await expect(page.locator(".integrity-pill")).toContainText(/1[.,]?901 sismos registrados/, { timeout: 20000 });

    for (const tabName of ["Datos curiosos", "Prepárate"] as const) {
      await page.getByRole("button", { name: tabName }).click();
      for (const vp of viewports) {
        await page.setViewportSize(vp);
        const layout = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          htmlOverflowX: getComputedStyle(document.documentElement).overflowX,
          bodyOverflowX: getComputedStyle(document.body).overflowX,
        }));
        expect(layout.htmlOverflowX, `${tabName} html overflow-x en ${vp.width}x${vp.height}`).not.toBe("hidden");
        expect(layout.bodyOverflowX, `${tabName} body overflow-x en ${vp.width}x${vp.height}`).not.toBe("hidden");
        expect(layout.scrollWidth, `${tabName} scrollWidth en ${vp.width}x${vp.height}`).toBeLessThanOrEqual(
          layout.innerWidth + 1,
        );
      }
    }
  });
});
