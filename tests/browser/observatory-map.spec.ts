import fs from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import { test } from "./console-audit";
import type { Locator, Page } from "@playwright/test";

const CAPTURE_DIR = process.env.CAPTURE_M25B_SCREENSHOTS || "";

async function maybeShot(
  page: Page,
  projectName: string,
  filename: string,
  scrollTargetSelector?: string,
) {
  if (!CAPTURE_DIR || projectName !== "app-root") return;
  fs.mkdirSync(CAPTURE_DIR, { recursive: true });
  if (scrollTargetSelector) {
    await page.locator(scrollTargetSelector).first().evaluate((el) => {
      el.scrollIntoView({ block: "center", inline: "nearest" });
    });
  }
  await page.screenshot({ path: path.join(CAPTURE_DIR, filename), fullPage: false });
}

async function assertHitTargetOwnedByButton(page: Page, locator: Locator, label: string) {
  await locator.evaluate((el) => {
    el.scrollIntoView({ block: "center", inline: "nearest" });
  });
  const box = await locator.boundingBox();
  expect(box, `boundingBox para ${label}`).not.toBeNull();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  const hitOk = await page.evaluate(
    ({ x, y }) => {
      const target = document.elementFromPoint(x, y);
      if (!target) return false;
      const btn = target.closest("button");
      return Boolean(btn);
    },
    { x: cx, y: cy },
  );
  expect(hitOk, `elementFromPoint debe pertenecer al botón "${label}"`).toBe(true);
}

test.describe("Observatorio · Cartografía local Natural Earth, Leaflet estable y UX", () => {
  test("carga offline-ready con Natural Earth, separa tectónica y mantiene botones/canvas aislados (1440×960)", async ({
    page,
    baseURL,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 960 });

    const externalRequests: string[] = [];
    const dataRequests: string[] = [];

    await page.route("**/*", (route) => {
      const url = route.request().url();
      const parsed = new URL(url);
      if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
        externalRequests.push(url);
        return route.abort();
      }
      if (parsed.pathname.includes("/data/") || parsed.pathname.includes("/basemap/")) {
        dataRequests.push(parsed.pathname);
      }
      return route.continue();
    });

    await page.goto(baseURL!);
    await expect(page.locator(".integrity-pill")).toContainText(/1[.,]?901 sismos registrados/, { timeout: 20000 });
    await page.locator(".integrity-pill").click();
    await expect(page.locator(".integrity-popover")).toContainText("SHA-256 OK");
    await page.locator(".integrity-pill").click();

    const host = page.locator(".leaflet-host");
    await expect(host).toHaveClass(/leaflet-container/);
    await expect(page.locator(".inspector-drawer")).toHaveCount(0);
    await expect(page.locator(".map-country-label.is-peru")).toHaveCount(0);
    await expect(page.locator(".map-country-label", { hasText: "Perú" })).toBeVisible({ timeout: 10000 });
    await expect(page.locator(".map-country-label", { hasText: "Brasil" })).toBeVisible();
    await expect(page.locator(".map-country-label", { hasText: "Ecuador" })).toBeVisible();
    await expect(page.locator(".map-country-label", { hasText: "Colombia" })).toBeVisible();
    await expect(page.locator(".map-country-label", { hasText: "Bolivia" })).toBeVisible();
    await expect(page.locator(".map-country-label", { hasText: "Chile" })).toBeVisible();

    // Ninguna solicitud externa (incluyendo CARTO) debe dispararse cuando online no está configurado.
    expect(externalRequests).toEqual([]);
    expect(dataRequests.some((p) => p.endsWith("/basemap/americas-countries.geojson"))).toBe(true);
    expect(dataRequests.some((p) => p.endsWith("/basemap/americas-coastline.geojson"))).toBe(true);
    expect(dataRequests.some((p) => p.endsWith("/basemap/americas-borders.geojson"))).toBe(true);
    // H3: boundaries.geojson y plates.geojson no se cargan hasta activar tectónica.
    expect(dataRequests.some((p) => p.endsWith("/data/boundaries.geojson"))).toBe(false);
    expect(dataRequests.some((p) => p.endsWith("/data/plates.geojson"))).toBe(false);

    await maybeShot(page, testInfo.project.name, "01-mapa-local-inicial.png", ".map-card");

    // Verificar dimensiones, clipping CSS y aislamiento entre stage/host/toolbar/barra superior.
    const layoutMetrics = await page.evaluate(() => {
      const header = document.querySelector(".app-header")!.getBoundingClientRect();
      const toolbar = document.querySelector(".map-toolbar")!.getBoundingClientRect();
      const mapCard = document.querySelector(".map-card")!.getBoundingClientRect();
      const stageEl = document.querySelector(".leaflet-stage")!;
      const stage = stageEl.getBoundingClientRect();
      const hostEl = document.querySelector(".leaflet-host")!;
      const hostRect = hostEl.getBoundingClientRect();
      const canvas = hostEl.querySelector("canvas")!.getBoundingClientRect();
      return {
        headerBottom: header.bottom,
        toolbarBottom: toolbar.bottom,
        cardHeight: mapCard.height,
        stageTop: stage.top,
        stageBottom: stage.bottom,
        stageWidth: stage.width,
        stageHeight: stage.height,
        hostWidth: hostRect.width,
        hostHeight: hostRect.height,
        hostOverflow: getComputedStyle(hostEl).overflow,
        stageOverflow: getComputedStyle(stageEl).overflow,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        hasLeafletContainer: hostEl.classList.contains("leaflet-container"),
      };
    });

    expect(layoutMetrics.hasLeafletContainer).toBe(true);
    expect(layoutMetrics.cardHeight / 960).toBeGreaterThanOrEqual(0.75);
    expect(layoutMetrics.stageHeight / 960).toBeGreaterThanOrEqual(0.70);
    expect(layoutMetrics.hostOverflow).toBe("hidden");
    expect(layoutMetrics.stageOverflow).toBe("hidden");
    expect(layoutMetrics.stageTop).toBeGreaterThanOrEqual(layoutMetrics.headerBottom - 1);
    expect(layoutMetrics.stageTop).toBeGreaterThanOrEqual(layoutMetrics.toolbarBottom - 1);
    expect(layoutMetrics.hostWidth).toBeLessThanOrEqual(layoutMetrics.stageWidth + 2);
    expect(layoutMetrics.hostHeight).toBeLessThanOrEqual(layoutMetrics.stageHeight + 2);
    expect(layoutMetrics.canvasWidth).toBeGreaterThan(200);
    expect(layoutMetrics.canvasHeight).toBeGreaterThan(200);

    // elementFromPoint en botones clave del toolbar y navegación superior.
    const depthBtn = page.getByRole("button", { name: "Profundidad" });
    const magBtn = page.getByRole("button", { name: "Magnitud" });
    const tectonicBtn = page.getByRole("button", { name: "Placas y límites tectónicos" });
    const localBtn = page.getByRole("button", { name: "Mapa local" });
    const resetViewBtn = page.getByRole("button", { name: "Volver a Sudamérica" });

    await assertHitTargetOwnedByButton(page, depthBtn, "Profundidad");
    await assertHitTargetOwnedByButton(page, magBtn, "Magnitud");
    await assertHitTargetOwnedByButton(page, tectonicBtn, "Placas y límites tectónicos");
    await assertHitTargetOwnedByButton(page, localBtn, "Mapa local");
    await assertHitTargetOwnedByButton(page, resetViewBtn, "Volver a Sudamérica");
    await assertHitTargetOwnedByButton(page, page.getByRole("button", { name: "Datos curiosos" }), "Datos curiosos");
    await assertHitTargetOwnedByButton(page, page.getByRole("button", { name: "Prepárate" }), "Prepárate");
    await assertHitTargetOwnedByButton(page, page.getByRole("button", { name: "Ciencia verificable" }), "Ciencia verificable");

    await maybeShot(page, testInfo.project.name, "02-mapa-con-terremotos.png", ".map-card");

    // Activar placas y límites tectónicos (H3).
    await tectonicBtn.click();
    await expect(page.getByRole("button", { name: "Ocultar placas y límites" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => dataRequests.some((p) => p.endsWith("/data/boundaries.geojson"))).toBe(true);
    await expect.poll(() => dataRequests.some((p) => p.endsWith("/data/plates.geojson"))).toBe(true);
    await expect.poll(() => page.locator(".leaflet-tectonic-pane path").count()).toBeGreaterThan(0);
    await expect(page.locator(".map-legend")).toContainText("Hasterok et al.");

    await maybeShot(page, testInfo.project.name, "03-mapa-con-placas.png", ".map-card");

    // Ocultar placas tectónicas por teclado y verificar que Natural Earth sigue intacto.
    const hideTectonicBtn = page.getByRole("button", { name: "Ocultar placas y límites" });
    await hideTectonicBtn.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Placas y límites tectónicos" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect.poll(() => page.locator(".leaflet-tectonic-pane path").count()).toBe(0);
    expect(await page.locator(".leaflet-basemapLand-pane path").count()).toBeGreaterThan(10);

    await maybeShot(page, testInfo.project.name, "04-mapa-sin-placas.png", ".map-card");

    // Cambiar color a Magnitud con ratón y verificar leyenda y clases Leaflet preservadas.
    await magBtn.click();
    await expect(magBtn).toHaveAttribute("aria-pressed", "true");
    await expect(depthBtn).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".map-legend")).toContainText("M 4.5–4.9");
    await expect(host).toHaveClass(/leaflet-container/);

    await maybeShot(page, testInfo.project.name, "05-selector-magnitud.png", ".map-card");

    // Probar lista accesible por teclado, selector de evento, inspector en 2 niveles, cierre con Escape y navegación a Datos curiosos / Prepárate.
    await page.getByRole("button", { name: /Explorar \(1[.,]?901\)/ }).click();
    await page.getByRole("button", { name: /Todos \(1[.,]?901\)/ }).click();
    const searchInput = page.getByLabel(/Buscar por lugar o ID USGS/i);
    await searchInput.fill("Peru");
    const firstBrowseItem = page.locator(".explorer-scroll .top-event-btn").first();
    await expect(firstBrowseItem).toBeVisible();
    await firstBrowseItem.focus();
    await page.keyboard.press("Enter");
    await expect(firstBrowseItem).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".inspector-drawer")).toBeVisible();
    await expect(page.locator(".depth-bar-svg")).toBeVisible();
    await expect(page.locator(".inspector-caveat")).toContainText("no bastan por sí solas");
    const techDetails = page.locator(".inspector-tech-details");
    await expect(techDetails).not.toHaveAttribute("open", "");
    await techDetails.locator("summary").click();
    await expect(techDetails).toHaveAttribute("open", "");

    await maybeShot(page, testInfo.project.name, "06-inspector-eventos.png", ".inspector-panel");

    // Cerrar inspector con Escape y volver a abrir desde botón de evento mayor.
    await page.keyboard.press("Escape");
    await expect(page.locator(".inspector-drawer")).toHaveCount(0);
    await page.getByRole("button", { name: /Mayor sismo/i }).click();
    await expect(page.locator(".inspector-drawer")).toBeVisible();

    // Zoom in/out y Volver a Sudamérica.
    await page.getByRole("button", { name: "Zoom in" }).click();
    await resetViewBtn.click();
    await expect(host).toHaveClass(/leaflet-container/);

    // Pasar el evento seleccionado a Datos curiosos y luego comprobar Prepárate (INDECI).
    await page.getByRole("button", { name: /Comparar energía/i }).click();
    await expect(page.locator(".focus-event-banner")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Cuando la Tierra transforma una ciudad/i })).toBeVisible();
    await expect(page.locator("body")).toContainText("S/. 3,186.7 M");
    await expect(page.locator("body")).toContainText("S/. 791.2 M");

    await page.getByRole("button", { name: "Prepárate" }).click();
    await expect(page.getByRole("heading", { name: /Antes · Durante · Después/i })).toBeVisible();
    await expect(page.locator("body")).toContainText("Bomberos 116");
    await expect(page.locator("body")).toContainText("SAMU 106");

    await maybeShot(page, testInfo.project.name, "08-vista-comprender-pisco-indeci.png", "text=Antes · Durante · Después");
  });

  test("compatibilidad responsiva en 6 viewports sin scroll horizontal ni overflow-x hidden (320×568 a 1440×960)", async ({
    page,
    baseURL,
  }, testInfo) => {
    const viewports = [
      { width: 320, height: 568 },
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
      { width: 768, height: 1024 },
      { width: 1440, height: 960 },
    ];

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(baseURL!);
    await expect(page.locator(".integrity-pill")).toContainText(/1[.,]?901 sismos registrados/, { timeout: 20000 });
    await expect(page.locator(".leaflet-host")).toHaveClass(/leaflet-container/);

    const assertAllViewports = async (phase: "inicial" | "paneles-abiertos", allowStageAbove = false) => {
      for (let rep = 1; rep <= 3; rep += 1) {
        for (const vp of viewports) {
          await page.setViewportSize(vp);
          const metrics = await page.evaluate(() => {
            const htmlStyle = getComputedStyle(document.documentElement);
            const bodyStyle = getComputedStyle(document.body);
            const header = document.querySelector(".app-header")!.getBoundingClientRect();
            const toolbar = document.querySelector(".map-toolbar")!.getBoundingClientRect();
            const stageEl = document.querySelector(".leaflet-stage")!;
            const stage = stageEl.getBoundingClientRect();
            const hostEl = document.querySelector(".leaflet-host")!;
            const hostRect = hostEl.getBoundingClientRect();
            return {
              scrollWidth: document.documentElement.scrollWidth,
              innerWidth: window.innerWidth,
              htmlOverflowX: htmlStyle.overflowX,
              bodyOverflowX: bodyStyle.overflowX,
              headerBottom: header.bottom,
              toolbarBottom: toolbar.bottom,
              stageTop: stage.top,
              stageRight: stage.right,
              hostRight: hostRect.right,
              hostOverflow: getComputedStyle(hostEl).overflow,
              stageOverflow: getComputedStyle(stageEl).overflow,
            };
          });

          expect(metrics.htmlOverflowX, `html overflow-x (${phase} r${rep}) en ${vp.width}x${vp.height}`).not.toBe("hidden");
          expect(metrics.bodyOverflowX, `body overflow-x (${phase} r${rep}) en ${vp.width}x${vp.height}`).not.toBe("hidden");
          expect(
            metrics.scrollWidth,
            `scrollWidth <= innerWidth+1 (${phase} r${rep}) en ${vp.width}x${vp.height}`,
          ).toBeLessThanOrEqual(metrics.innerWidth + 1);
          expect(metrics.hostOverflow).toBe("hidden");
          expect(metrics.stageOverflow).toBe("hidden");
          if (!allowStageAbove) {
            expect(metrics.stageTop).toBeGreaterThanOrEqual(metrics.headerBottom - 1);
            expect(metrics.stageTop).toBeGreaterThanOrEqual(metrics.toolbarBottom - 1);
          }
          expect(metrics.stageRight).toBeLessThanOrEqual(metrics.innerWidth + 1);
          expect(metrics.hostRight).toBeLessThanOrEqual(metrics.innerWidth + 1);
        }
      }
    };

    await assertAllViewports("inicial", false);

    // Abrir paneles progresivos (Filtros + Explorar + Inspector) y repetir 3 veces en los 6 viewports.
    await page.getByRole("button", { name: /^Filtros/ }).click();
    await page.getByRole("button", { name: /^Explorar/ }).click();
    await page.getByRole("button", { name: /^Mayor sismo/ }).click();
    await expect(page.locator("#obs-filters-drawer")).toBeVisible();
    await expect(page.locator(".inspector-drawer")).toBeVisible();
    await assertAllViewports("paneles-abiertos", true);

    await page.getByRole("button", { name: "Cerrar inspector de sismo" }).click();
    await page.getByRole("button", { name: /^Explorar/ }).click();
    await page.getByRole("button", { name: /^Filtros/ }).click();

    await page.setViewportSize({ width: 390, height: 844 });
    await assertHitTargetOwnedByButton(page, page.getByRole("button", { name: "Profundidad" }), "Profundidad móvil");
    await maybeShot(page, testInfo.project.name, "07-vista-movil-390x844.png", ".map-card");
  });

  test("filtro geográfico real por país, proximidad costera 200 km, océano y etiquetas uniformes", async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(baseURL!);
    await expect(page.locator(".integrity-pill")).toContainText(/1[.,]?901 sismos registrados/, { timeout: 20000 });

    const countrySelect = page.locator("#country-filter-select");
    await expect(countrySelect.locator('option[value="PER"]')).toHaveCount(1, { timeout: 10000 });

    // Perú: 194 (territorio + <= 200 km); 126 (solo terrestre)
    await countrySelect.selectOption("PER");
    await expect(page.getByTestId("obs-live-count")).toContainText("194 sismos");
    await expect(page.locator(".map-country-label.is-selected")).toHaveText("Perú");

    await page.getByRole("button", { name: /^Filtros/i }).click();
    await page.getByRole("button", { name: "Solo territorio terrestre" }).click();
    await expect(page.getByTestId("obs-live-count")).toContainText("126 sismos");

    // México: 53 solo terrestre; 204 con proximidad costera <= 200 km
    await countrySelect.selectOption("MEX");
    await expect(page.getByTestId("obs-live-count")).toContainText("53 sismos");
    await page.getByRole("button", { name: "Territorio y proximidad costera (≤ 200 km)" }).click();
    await expect(page.getByTestId("obs-live-count")).toContainText("204 sismos");
    await expect(page.locator(".map-country-label.is-selected")).toHaveText("México");

    // Chile: 288 con proximidad costera; 180 solo terrestre
    await countrySelect.selectOption("CHL");
    await expect(page.getByTestId("obs-live-count")).toContainText("288 sismos");
    await page.getByRole("button", { name: "Solo territorio terrestre" }).click();
    await expect(page.getByTestId("obs-live-count")).toContainText("180 sismos");

    // Fuera de franja costera > 200 km: 408
    await countrySelect.selectOption("outside_200km");
    await expect(page.getByTestId("obs-live-count")).toContainText("408 sismos");

    await page.getByRole("button", { name: "Restablecer todo" }).click();
    await expect(page.getByTestId("obs-live-count")).toContainText(/1[.,]?901 sismos/);
  });

  test("filtros con cero resultados conservan Leaflet montado, zoom, base y tectónica y recuperan marcadores", async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 });

    let basemapLoads = 0;
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
        return route.abort();
      }
      if (url.pathname.includes("/basemap/americas-countries.geojson")) {
        basemapLoads += 1;
      }
      return route.continue();
    });

    await page.goto(baseURL!);
    await expect(page.locator(".integrity-pill")).toContainText(/1[.,]?901 sismos registrados/, { timeout: 20000 });
    await expect(page.locator(".leaflet-basemapLand-pane path").first()).toBeVisible();
    const loadsBeforeFilter = basemapLoads;
    expect(loadsBeforeFilter).toBe(1);

    // Activar tectónica y hacer Zoom in x2 para fijar estado distinto al inicial.
    await page.getByRole("button", { name: "Placas y límites tectónicos" }).click();
    await expect.poll(() => page.locator(".leaflet-tectonic-pane path").count()).toBeGreaterThan(0);

    const zoomInBtn = page.getByRole("button", { name: "Zoom in" });
    const scaleLine = page.locator(".leaflet-control-scale-line").first();
    const initialScale = await scaleLine.innerText();
    await zoomInBtn.click();
    await expect.poll(() => scaleLine.innerText()).not.toBe(initialScale);
    const midScale = await scaleLine.innerText();
    await zoomInBtn.click();
    await expect.poll(() => scaleLine.innerText()).not.toBe(midScale);
    const zoomedScale = await scaleLine.innerText();

    // Abrir drawer de filtros y desmarcar las 3 bandas de profundidad => 0 resultados.
    await page.getByRole("button", { name: /^Filtros/i }).click();
    await page.getByLabel("Superficial (< 70 km)").uncheck();
    await page.getByLabel("Intermedia (70–300 km)").uncheck();
    await page.getByLabel("Profunda (≥ 300 km)").uncheck();

    await expect(page.locator(".empty-state-banner")).toContainText("Sin eventos sísmicos con los filtros actuales");
    await expect(page.getByTestId("obs-live-count")).toContainText("0 sismos");

    // El mapa, la base Natural Earth, las placas tectónicas y el zoom deben permanecer intactos sin remontar.
    await expect(page.locator(".leaflet-host")).toHaveClass(/leaflet-container/);
    expect(await page.locator(".leaflet-basemapLand-pane path").count()).toBeGreaterThan(10);
    expect(await page.locator(".leaflet-tectonic-pane path").count()).toBeGreaterThan(0);
    await expect(page.getByRole("button", { name: "Ocultar placas y límites" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await page.locator(".leaflet-control-scale-line").first().innerText()).toBe(zoomedScale);
    expect(basemapLoads).toBe(loadsBeforeFilter);

    // Restablecer filtros => recupera los 1,901 eventos sobre la misma instancia de mapa.
    await page.locator(".empty-state-banner").getByRole("button", { name: "Restablecer filtros" }).click();
    await expect(page.locator(".empty-state-banner")).toHaveCount(0);
    await expect(page.getByTestId("obs-live-count")).toContainText(/1[.,]?901 sismos/);
    await expect(page.locator(".obs-kpis")).toContainText(/1[.,]?901/);
    expect(await page.locator(".leaflet-tectonic-pane path").count()).toBeGreaterThan(0);
    expect(await page.locator(".leaflet-control-scale-line").first().innerText()).toBe(zoomedScale);
    expect(basemapLoads).toBe(loadsBeforeFilter);
  });
});
