import { expect } from "@playwright/test";
import { test } from "./console-audit";

test.describe("M2.6-E · Ciencia verificable (Laboratorio visual de resiliencia)", () => {
  test("Escenarios A, B, C, D y E: ejecución normal, recuperación tras falla real, repetición limpia, navegación y correspondencia visual", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(baseURL!);
    await expect(page.locator(".integrity-pill")).toContainText(/1[.,]?901 sismos registrados/, { timeout: 20000 });

    await page.getByRole("button", { name: "Ciencia verificable" }).click();
    await expect(page.getByRole("heading", { name: "¿Puede sobrevivir un cálculo a una falla?" })).toBeVisible();

    // E: Antes de iniciar, Nivel 3 verificado no existe y Nivel 4 técnico inicia cerrado.
    await expect(page.getByTestId("lab-verification-result")).toHaveCount(0);
    await expect(page.getByTestId("lab-technical-details")).not.toHaveAttribute("open", "");
    await expect(page.getByTestId("lab-recovery-narrative")).toHaveCount(0);

    // Escenario A: Ejecución sin fallo (desmarcar pausa en B, velocidad 0 ms)
    await page.locator(".lab-field select").first().selectOption("0");
    await page.getByLabel("Pausar Worker B en 1er lote (checkpoint)").uncheck();
    await page.getByRole("button", { name: "Iniciar 2 Workers" }).click();

    await expect(page.locator(".verify-badge.ok")).toContainText("VERIFICADO · 100 % COINCIDENTE", {
      timeout: 30000,
    });
    const resultCardA = page.getByTestId("lab-verification-result");
    await expect(resultCardA).toContainText("1901 / 1901 eventos");
    await expect(resultCardA).toContainText("16 / 16 lotes");
    await expect(page.getByTestId("lab-recovery-narrative")).toHaveCount(0);

    // Escenario B: Nueva corrida con checkpoint -> terminación real de Worker B -> narrativa + recuperación + paridad
    await page.getByLabel("Pausar Worker B en 1er lote (checkpoint)").check();
    await page.getByRole("button", { name: "Ejecutar nueva corrida" }).click();

    await expect(page.locator(".worker-card").nth(1)).toContainText("PAUSADO (CHECKPOINT)");
    await expect(page.getByTestId("lab-verification-result")).toHaveCount(0);

    await page.getByRole("button", { name: "DESCONECTAR WORKER B (terminate)" }).click();
    await expect(page.locator(".verify-badge.ok")).toContainText("VERIFICADO · 100 % COINCIDENTE", {
      timeout: 30000,
    });

    const recoveryCard = page.getByTestId("lab-recovery-narrative");
    await expect(recoveryCard).toBeVisible();
    await expect(recoveryCard).toContainText("Worker B");
    await expect(recoveryCard).toContainText("token #2");

    // Inspeccionar un lote recuperado en Nivel 2
    const recoveredTile = page.locator(".chunk-tile.was-reassigned").first();
    await expect(recoveredTile).toBeVisible();
    await recoveredTile.click();
    await expect(page.getByTestId("chunk-detail-inspector")).toContainText("Recuperado tras falla: Sí");
    await expect(page.getByTestId("chunk-detail-inspector")).toContainText("attemptToken: #2");

    // Nivel 4 detalles técnicos colapsables + E7 acordeón educativo
    await page.getByTestId("lab-technical-details").locator("summary").click();
    await expect(page.getByTestId("lab-technical-details")).toHaveAttribute("open", "");
    await expect(page.locator(".hashes-box")).toContainText(
      "8269a5bd1435b42dadc6f43ecd8bfb4429758ea0a39f1c303b0aa3065690c6be",
    );
    await page.getByText("¿Qué es un Worker?").click();
    await expect(page.locator(".lab-edu-accordion")).toContainText("Web Worker");

    // Escenario D: Navegar a Actividad sísmica y regresar preservando coherencia, luego Escenario C (repetición limpia sin fallo)
    await page.getByRole("button", { name: "Actividad sísmica" }).click();
    await expect(page.locator(".leaflet-host")).toHaveClass(/leaflet-container/);
    await page.getByRole("button", { name: "Ciencia verificable" }).click();
    await expect(page.getByTestId("lab-recovery-narrative")).toBeVisible();

    await page.getByLabel("Pausar Worker B en 1er lote (checkpoint)").uncheck();
    await page.getByRole("button", { name: "Ejecutar nueva corrida" }).click();
    await expect(page.locator(".verify-badge.ok")).toContainText("VERIFICADO · 100 % COINCIDENTE", {
      timeout: 30000,
    });
    await expect(page.getByTestId("lab-recovery-narrative")).toHaveCount(0);

    await page.getByRole("button", { name: "Reiniciar" }).click();
    await expect(page.getByTestId("lab-verification-result")).toHaveCount(0);
    await expect(page.locator(".worker-card").nth(0)).toContainText("DESOCUPADO");

    // F4: Verificar adaptación a dos tamaños de lote distintos (240 -> 8 lotes, 80 -> 24 lotes) y caída de Worker A
    await page.locator(".lab-field select").nth(1).selectOption("240");
    await page.locator(".lab-field select").first().selectOption("0");
    await page.getByLabel("Pausar Worker B en 1er lote (checkpoint)").uncheck();
    await page.getByRole("button", { name: "Iniciar 2 Workers" }).click();
    await expect(page.locator(".verify-badge.ok")).toContainText("VERIFICADO · 100 % COINCIDENTE", {
      timeout: 30000,
    });
    await expect(page.getByTestId("lab-verification-result")).toContainText("8 / 8 lotes");

    await page.locator(".lab-field select").nth(1).selectOption("80");
    await page.locator(".lab-field select").first().selectOption("360");
    await page.getByLabel("Pausar Worker B en 1er lote (checkpoint)").check();
    await page.getByRole("button", { name: "Ejecutar nueva corrida" }).click();
    await expect(page.locator(".worker-card").nth(1)).toContainText("PAUSADO (CHECKPOINT)");
    await page.getByRole("button", { name: "Desconectar A" }).click();
    const resumeBBtn = page.getByRole("button", { name: "Reanudar Worker B" });
    if (await resumeBBtn.isVisible()) {
      await resumeBBtn.click();
    }
    await expect(page.locator(".verify-badge.ok")).toContainText("VERIFICADO · 100 % COINCIDENTE", {
      timeout: 45000,
    });
    await expect(page.getByTestId("lab-verification-result")).toContainText("24 / 24 lotes");
    await expect(page.getByTestId("lab-recovery-narrative")).toContainText("Worker A");
  });

  test("Ciencia verificable es responsiva en 6 viewports (320×568 a 1440×960) sin scroll horizontal", async ({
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
    await page.getByRole("button", { name: "Ciencia verificable" }).click();

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        htmlOverflowX: getComputedStyle(document.documentElement).overflowX,
        bodyOverflowX: getComputedStyle(document.body).overflowX,
      }));
      expect(metrics.htmlOverflowX, `html overflow-x en ${vp.width}x${vp.height}`).not.toBe("hidden");
      expect(metrics.bodyOverflowX, `body overflow-x en ${vp.width}x${vp.height}`).not.toBe("hidden");
      expect(metrics.scrollWidth, `scrollWidth en ${vp.width}x${vp.height}`).toBeLessThanOrEqual(
        metrics.innerWidth + 1,
      );
    }
  });
});
