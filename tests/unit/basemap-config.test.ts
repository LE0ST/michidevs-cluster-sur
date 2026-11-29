import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildProbeTileUrl,
  CARTO_LIGHT_ALL_BASE_URL,
  normalizeCartoApiKey,
  probeOnlineTile,
  redactTileSecret,
  resolveOnlineBasemapConfig,
} from "../../src/config/basemapConfig";

describe("Configuración y sonda del mapa online opcional (CARTO y proveedor alternativo)", () => {
  it("permanece deshabilitado por defecto sin VITE_CARTO_API_KEY ni VITE_ONLINE_TILE_URL", () => {
    const cfg = resolveOnlineBasemapConfig({});
    expect(cfg.configured).toBe(false);
    expect(cfg.provider).toBe("none");
  });

  it("normaliza VITE_CARTO_API_KEY cuando contiene token directo o URL de CARTO y rechaza lookalikes, duplicados y placeholders", () => {
    expect(normalizeCartoApiKey("demo-token-direct")).toBe("demo-token-direct");
    expect(normalizeCartoApiKey("YOUR_LOCAL_CARTO_KEY")).toBeNull();
    expect(normalizeCartoApiKey("https://example.org/{z}/{x}/{y}.png?key=abc")).toBeNull();
    expect(normalizeCartoApiKey("https://evil-cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png?key=abc")).toBeNull();
    expect(normalizeCartoApiKey("https://cartocdn.com.evil.org/rastertiles/light_all/{z}/{x}/{y}.png?key=abc")).toBeNull();
    expect(normalizeCartoApiKey("https://notcartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png?key=abc")).toBeNull();
    expect(
      normalizeCartoApiKey("https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png"),
    ).toBeNull();
    expect(
      normalizeCartoApiKey("https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png?key="),
    ).toBeNull();
    expect(
      normalizeCartoApiKey("https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png?key=a&key=b"),
    ).toBeNull();
    expect(
      normalizeCartoApiKey("https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png?key=a&api_key=b"),
    ).toBeNull();
    expect(
      normalizeCartoApiKey("https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png?key=a&apikey=b"),
    ).toBeNull();
    expect(normalizeCartoApiKey("key=a&key=b")).toBeNull();

    const fromUrl = resolveOnlineBasemapConfig({
      VITE_CARTO_API_KEY: "https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=demo-token-456",
    });
    expect(fromUrl.configured).toBe(true);
    if (fromUrl.configured) {
      expect(fromUrl.provider).toBe("carto");
      expect(fromUrl.tileUrlTemplate).toBe(`${CARTO_LIGHT_ALL_BASE_URL}?key=demo-token-456`);
      expect(fromUrl.tileUrlTemplate.match(/[?&]key=/g)).toHaveLength(1);
    }

    const fromPlaceholder = resolveOnlineBasemapConfig({ VITE_CARTO_API_KEY: "YOUR_LOCAL_CARTO_KEY" });
    expect(fromPlaceholder.configured).toBe(false);
  });

  it("construye la URL oficial de CARTO con el parámetro key añadido exactamente una vez", () => {
    const cfg = resolveOnlineBasemapConfig({ VITE_CARTO_API_KEY: "demo-token-123" });
    expect(cfg.configured).toBe(true);
    if (!cfg.configured) return;

    expect(cfg.provider).toBe("carto");
    expect(cfg.subdomains).toBe("");
    expect(cfg.tileUrlTemplate).toBe(`${CARTO_LIGHT_ALL_BASE_URL}?key=demo-token-123`);
    expect(cfg.tileUrlTemplate).toContain("{z}/{x}/{y}.png");
    expect(cfg.tileUrlTemplate.match(/[?&]key=/g)).toHaveLength(1);
    expect(cfg.attribution).toContain("OpenStreetMap");
    expect(cfg.attribution).toContain("CARTO");

    const probeUrl = new URL(buildProbeTileUrl(cfg));
    expect(probeUrl.origin).toBe("https://basemaps.cartocdn.com");
    expect(probeUrl.pathname).toBe("/rastertiles/light_all/3/2/4.png");
    expect(probeUrl.searchParams.getAll("key")).toEqual(["demo-token-123"]);
  });

  it("acepta VITE_ONLINE_TILE_URL válido sin inyectar la clave CARTO ni aceptar CARTO sin key", () => {
    const valid = resolveOnlineBasemapConfig({
      VITE_ONLINE_TILE_URL: "https://tiles.example.org/{z}/{x}/{y}.png",
      VITE_CARTO_API_KEY: "carto-key-unused-here",
    });
    expect(valid.configured).toBe(true);
    if (valid.configured) {
      expect(valid.provider).toBe("custom");
      expect(valid.tileUrlTemplate).not.toContain("carto-key-unused-here");
      expect(valid.subdomains).toBe("");
    }

    const unauthCarto = resolveOnlineBasemapConfig({
      VITE_ONLINE_TILE_URL: "https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png",
    });
    expect(unauthCarto.configured).toBe(false);

    const legacyCartoNoKey = resolveOnlineBasemapConfig({
      VITE_ONLINE_TILE_URL: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png",
    });
    expect(legacyCartoNoKey.configured).toBe(false);

    const dupCartoKey = resolveOnlineBasemapConfig({
      VITE_ONLINE_TILE_URL: "https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png?key=a&key=b",
    });
    expect(dupCartoKey.configured).toBe(false);

    const placeholderCartoKey = resolveOnlineBasemapConfig({
      VITE_ONLINE_TILE_URL:
        "https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png?key=YOUR_CARTO_API_KEY",
    });
    expect(placeholderCartoKey.configured).toBe(false);

    expect(
      resolveOnlineBasemapConfig({ VITE_ONLINE_TILE_URL: "javascript:alert(1)/{z}/{x}/{y}" }).configured,
    ).toBe(false);
    expect(
      resolveOnlineBasemapConfig({ VITE_ONLINE_TILE_URL: "https://tiles.example.org/static.png" }).configured,
    ).toBe(false);
  });

  it("clasifica errores 401/403, 429, 500, MIME inválido, timeout y redacta claves en errores de red", async () => {
    const cfg = resolveOnlineBasemapConfig({ VITE_CARTO_API_KEY: "secret-should-never-leak" });
    if (!cfg.configured) throw new Error("Esperado configured=true");

    const err401 = await probeOnlineTile(cfg, async () => new Response("", { status: 401 }));
    expect(err401).toEqual({
      ok: false,
      contentVerified: false,
      reason: "Autenticación rechazada por el proveedor (HTTP 401)",
    });

    const err403 = await probeOnlineTile(cfg, async () => new Response("", { status: 403 }));
    expect(err403).toEqual({
      ok: false,
      contentVerified: false,
      reason: "Autenticación rechazada por el proveedor (HTTP 403)",
    });

    const err429 = await probeOnlineTile(cfg, async () => new Response("", { status: 429 }));
    expect(err429).toEqual({
      ok: false,
      contentVerified: false,
      reason: "Límite de cuota o solicitudes alcanzado en el proveedor online (HTTP 429)",
    });

    const err500 = await probeOnlineTile(cfg, async () => new Response("", { status: 500 }));
    expect(err500).toEqual({
      ok: false,
      contentVerified: false,
      reason: "Error del servidor de teselas (HTTP 500)",
    });

    const html200 = await probeOnlineTile(
      cfg,
      async () => new Response("<html>error</html>", { status: 200, headers: { "Content-Type": "text/html" } }),
    );
    expect(html200.ok).toBe(false);
    expect(html200.contentVerified).toBe(false);

    const tinyPng = await probeOnlineTile(
      cfg,
      async () => new Response(new Uint8Array(10), { status: 200, headers: { "Content-Type": "image/png" } }),
    );
    expect(tinyPng.ok).toBe(false);
    expect(tinyPng.contentVerified).toBe(false);

    const networkLeak = await probeOnlineTile(cfg, async () => {
      throw new Error(
        "Failed to fetch https://basemaps.cartocdn.com/rastertiles/light_all/3/2/4.png?key=secret-should-never-leak",
      );
    });
    expect(networkLeak.ok).toBe(false);
    if (!networkLeak.ok) {
      expect(networkLeak.reason).not.toContain("secret-should-never-leak");
      expect(networkLeak.reason).toContain("?key=[REDACTED]");
    }

    const abortErr = await probeOnlineTile(
      cfg,
      async (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("The operation was aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
      15,
    );
    expect(abortErr).toEqual({
      ok: false,
      contentVerified: false,
      reason: "Tiempo de espera agotado al consultar el proveedor online",
    });

    expect(redactTileSecret("https://example.test/t.png?api_key=abc&foo=1")).toBe(
      "https://example.test/t.png?api_key=[REDACTED]&foo=1",
    );
    expect(redactTileSecret("https://example.test/t.png?apikey=xyz&foo=1")).toBe(
      "https://example.test/t.png?apikey=[REDACTED]&foo=1",
    );
  });

  it("mantiene contentVerified=false ante HTTP 200 image/png válido (equivalente a marca de agua)", async () => {
    const watermarkPng = Uint8Array.from(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      ),
    );
    const cfg = resolveOnlineBasemapConfig({ VITE_CARTO_API_KEY: "demo-or-watermark-key" });
    if (!cfg.configured) throw new Error("Esperado configured=true");

    const result = await probeOnlineTile(
      cfg,
      async () => new Response(watermarkPng, { status: 200, headers: { "Content-Type": "image/png" } }),
    );
    expect(result).toEqual({ ok: true, contentVerified: false });
  });

  it("no contiene URLs de CARTO ni claves embebidas en SeismicMap", async () => {
    const mapSource = await fs.readFile(path.resolve(process.cwd(), "src/components/SeismicMap.tsx"), "utf-8");
    expect(mapSource).not.toContain("basemaps.cartocdn.com");
  });
});
