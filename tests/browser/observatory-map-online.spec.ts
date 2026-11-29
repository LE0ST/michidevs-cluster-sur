import { expect } from "@playwright/test";
import { test } from "./console-audit";
import type { Locator, Page } from "@playwright/test";

// PNG RGBA válido 1x1 (70 bytes) para simular respuestas de teselas CARTO CORS en Playwright.
const VALID_TILE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function assertButtonReceivesPointer(page: Page, button: Locator, name: string) {
  const box = await button.boundingBox();
  expect(box, `boundingBox para ${name}`).not.toBeNull();
  const ok = await page.evaluate(
    ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest("button")),
    { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
  );
  expect(ok, `elementFromPoint debe pertenecer a ${name}`).toBe(true);
}

test.describe("CARTO Basemaps autenticado (simulado) · subruta Pages, errores y recuperación", () => {
  test("usa endpoint oficial CARTO con key, resiste 401/403/429/500/timeout/watermark y recupera base local", async ({
    page,
    baseURL,
  }) => {
    let tileMode: "ok" | "html200" | "err401" | "err403" | "err429" | "err500" | "timeout" = "ok";
    const recordedMeta: Array<{ pathname: string; hasSingleKey: boolean; hasApiKeyParam: boolean }> = [];

    await page.route("https://basemaps.cartocdn.com/**", async (route) => {
      const url = new URL(route.request().url());
      recordedMeta.push({
        pathname: url.pathname,
        hasSingleKey: url.searchParams.getAll("key").length === 1 && url.searchParams.get("key")!.length > 0,
        hasApiKeyParam: url.searchParams.has("api_key"),
      });

      if (tileMode === "timeout") {
        // Superar el timeout interno de 5000 ms de probeOnlineTile para probar AbortController real.
        await new Promise((resolve) => setTimeout(resolve, 5600));
        return route.abort("timedout").catch(() => undefined);
      }
      if (tileMode === "err401") {
        return route.fulfill({
          status: 401,
          headers: { "Access-Control-Allow-Origin": "*" },
          body: "Unauthorized",
        });
      }
      if (tileMode === "err403") {
        return route.fulfill({
          status: 403,
          headers: { "Access-Control-Allow-Origin": "*" },
          body: "Forbidden",
        });
      }
      if (tileMode === "err429") {
        return route.fulfill({
          status: 429,
          headers: { "Access-Control-Allow-Origin": "*" },
          body: "Too Many Requests",
        });
      }
      if (tileMode === "err500") {
        return route.fulfill({
          status: 500,
          headers: { "Access-Control-Allow-Origin": "*" },
          body: "Upstream Error",
        });
      }
      if (tileMode === "html200") {
        return route.fulfill({
          status: 200,
          contentType: "text/html",
          headers: { "Access-Control-Allow-Origin": "*" },
          body: "API KEY REQUIRED",
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "image/png",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: VALID_TILE_PNG,
      });
    });

    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(baseURL!);
    await expect(page.locator(".integrity-pill")).toContainText(/1[.,]?901 sismos verificados/, { timeout: 20000 });
    await expect(page.locator(".map-country-label", { hasText: "Perú" })).toBeVisible();

    const localBtn = page.getByRole("button", { name: "Mapa local" });
    const onlineBtn = page.getByRole("button", { name: "Mapa online" });
    const host = page.locator(".leaflet-host");

    // En modo inicial local no debe disparar solicitudes externas a CARTO.
    expect(recordedMeta).toHaveLength(0);
    await expect(localBtn).toHaveAttribute("aria-pressed", "true");
    await expect(onlineBtn).toHaveAttribute("aria-pressed", "false");
    await expect(onlineBtn).toBeEnabled();

    // 10 conmutaciones consecutivas entre modo local y modo online CARTO.
    for (let cycle = 0; cycle < 5; cycle += 1) {
      await onlineBtn.click();
      await expect(onlineBtn).toHaveAttribute("aria-pressed", "true");
      await expect(localBtn).toHaveAttribute("aria-pressed", "false");

      await localBtn.click();
      await expect(localBtn).toHaveAttribute("aria-pressed", "true");
      await expect(onlineBtn).toHaveAttribute("aria-pressed", "false");
    }

    expect(recordedMeta.length).toBeGreaterThan(0);
    for (const meta of recordedMeta) {
      expect(meta.pathname.startsWith("/rastertiles/light_all/")).toBe(true);
      expect(meta.hasSingleKey).toBe(true);
      expect(meta.hasApiKeyParam).toBe(false);
    }

    // Activar CARTO y comprobar atribución visible y aviso explícito sin verificación visual (marca de agua HTTP 200 PNG).
    await onlineBtn.click();
    await expect(page.locator(".map-base-pill")).toContainText("sin verificación visual", { timeout: 10000 });
    await expect(page.locator(".map-notice")).toContainText("sin verificación visual de contenido");
    await expect(page.locator(".leaflet-control-attribution")).toContainText("OpenStreetMap");
    await expect(page.locator(".leaflet-control-attribution")).toContainText("CARTO");

    // Verificar conservación de Leaflet y controles tras conmutaciones.
    const afterToggles = await page.evaluate(() => {
      const stageEl = document.querySelector(".leaflet-stage")!;
      const stage = stageEl.getBoundingClientRect();
      const toolbar = document.querySelector(".map-toolbar")!.getBoundingClientRect();
      const hostEl = document.querySelector(".leaflet-host")!;
      const hostRect = hostEl.getBoundingClientRect();
      return {
        hasContainerClass: hostEl.classList.contains("leaflet-container"),
        hostOverflow: getComputedStyle(hostEl).overflow,
        stageOverflow: getComputedStyle(stageEl).overflow,
        stageWidth: stage.width,
        stageHeight: stage.height,
        hostWidth: hostRect.width,
        hostHeight: hostRect.height,
        stageTop: stage.top,
        toolbarBottom: toolbar.bottom,
      };
    });

    expect(afterToggles.hasContainerClass).toBe(true);
    expect(afterToggles.hostOverflow).toBe("hidden");
    expect(afterToggles.stageOverflow).toBe("hidden");
    expect(afterToggles.hostWidth).toBeLessThanOrEqual(afterToggles.stageWidth + 2);
    expect(afterToggles.hostHeight).toBeLessThanOrEqual(afterToggles.stageHeight + 2);
    expect(afterToggles.stageTop).toBeGreaterThanOrEqual(afterToggles.toolbarBottom - 1);

    await assertButtonReceivesPointer(page, localBtn, "Mapa local");
    await assertButtonReceivesPointer(page, onlineBtn, "Mapa online");
    await assertButtonReceivesPointer(page, page.getByRole("button", { name: "Magnitud" }), "Magnitud");
    await expect(host).toHaveClass(/leaflet-container/);

    // Regresar al modo offline local desde CARTO y comprobar recuperación intacta de Natural Earth.
    await localBtn.click();
    await expect(localBtn).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".map-country-label", { hasText: "Perú" })).toBeVisible();

    // Probar errores de proveedor: 401, 403, 429, 500 y HTML 200 -> siempre vuelven limpio a Natural Earth 50m.
    for (const [mode, expectedText] of [
      ["err401", "HTTP 401"],
      ["err403", "HTTP 403"],
      ["err429", "HTTP 429"],
      ["err500", "HTTP 500"],
      ["html200", "MIME inesperado"],
    ] as const) {
      tileMode = mode;
      await onlineBtn.click();
      await expect(localBtn).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
      await expect(page.locator(".map-notice")).toContainText(expectedText);
      await expect(page.locator(".map-notice")).toContainText("Natural Earth 50m");
      await expect(page.locator(".leaflet-basemapLand-pane path").first()).toBeVisible();
    }

    // Timeout de sonda (>5 s): vuelve a Mapa local sin exponer clave ni romper controles.
    tileMode = "timeout";
    await onlineBtn.click();
    await expect(localBtn).toHaveAttribute("aria-pressed", "true", { timeout: 12000 });
    await expect(page.locator(".map-notice")).toContainText("Tiempo de espera agotado");
    await expect(page.locator(".map-country-label", { hasText: "Perú" })).toBeVisible();

    // Ninguna clave del entorno de pruebas debe aparecer expuesta en el DOM visible.
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain("mock-playwright-carto-key");

    // Recuperación final con CARTO válido.
    tileMode = "ok";
    await onlineBtn.click();
    await expect(onlineBtn).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
    await expect(page.locator(".map-base-pill")).toContainText("sin verificación visual");
  });
});
