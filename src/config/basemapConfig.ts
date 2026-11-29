export interface OnlineBasemapConfigured {
  readonly configured: true;
  readonly provider: "custom" | "carto";
  readonly tileUrlTemplate: string;
  readonly subdomains: string;
  readonly attribution: string;
  readonly maxZoom: number;
}

export interface OnlineBasemapUnconfigured {
  readonly configured: false;
  readonly provider: "none";
  readonly reason: string;
}

export type OnlineBasemapConfig = OnlineBasemapConfigured | OnlineBasemapUnconfigured;

export const CARTO_LIGHT_ALL_BASE_URL =
  "https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png";

const DEFAULT_CARTO_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';

const DEFAULT_PROBE_TIMEOUT_MS = 5000;

/** Oculta credenciales en querystrings (p. ej. key=..., api_key=... o apikey=...) antes de registrar o mostrar mensajes. */
export function redactTileSecret(value: string): string {
  return value.replace(/([?&](?:key|api_key|apikey)=)[^&\s"'<>]+/gi, "$1[REDACTED]");
}

function parseTileTemplateUrl(template: string): URL | null {
  if (!template.includes("{z}") || !template.includes("{x}") || !template.includes("{y}")) {
    return null;
  }
  const normalized = template
    .replaceAll("{s}", "a")
    .replaceAll("{z}", "3")
    .replaceAll("{x}", "2")
    .replaceAll("{y}", "4")
    .replaceAll("{r}", "");
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isCartoHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "cartocdn.com" || host.endsWith(".cartocdn.com");
}

const PLACEHOLDER_KEYS = new Set([
  "YOUR_LOCAL_CARTO_KEY",
  "YOUR_CARTO_API_KEY",
  "YOUR_API_KEY",
  "YOUR_KEY",
]);

function isPlaceholderKey(candidate: string): boolean {
  const upper = candidate.toUpperCase();
  return PLACEHOLDER_KEYS.has(upper) || upper.startsWith("YOUR_");
}

/**
 * Normaliza VITE_CARTO_API_KEY aceptando tanto el token directo como una URL completa
 * copiada desde el panel de CARTO Basemaps (extrayendo ?key=...) y rechazando placeholders.
 */
export function normalizeCartoApiKey(rawValue: string): string | null {
  const trimmed = rawValue.trim();
  if (!trimmed || isPlaceholderKey(trimmed)) {
    return null;
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith("http://") || lower.startsWith("https://")) {
    const normalized = trimmed
      .replaceAll("{s}", "a")
      .replaceAll("{z}", "3")
      .replaceAll("{x}", "2")
      .replaceAll("{y}", "4")
      .replaceAll("{r}", "");
    try {
      const parsed = new URL(normalized);
      if (!isCartoHost(parsed.hostname)) {
        return null;
      }
      const keyParams = parsed.searchParams.getAll("key");
      if (keyParams.length !== 1 || parsed.searchParams.has("api_key") || parsed.searchParams.has("apikey")) {
        return null;
      }
      const extracted = keyParams[0]?.trim() ?? "";
      if (!extracted || isPlaceholderKey(extracted) || /\s/.test(extracted)) {
        return null;
      }
      return extracted;
    } catch {
      return null;
    }
  }

  if (lower.startsWith("key=")) {
    const rawParam = trimmed.slice(4).trim();
    if (!rawParam || isPlaceholderKey(rawParam) || /[\s&]/.test(rawParam)) {
      return null;
    }
    try {
      return decodeURIComponent(rawParam);
    } catch {
      return rawParam;
    }
  }

  if (/\s/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function buildCartoTileUrl(cartoKey: string): string {
  return `${CARTO_LIGHT_ALL_BASE_URL}?key=${encodeURIComponent(cartoKey)}`;
}

export function resolveOnlineBasemapConfig(
  env: Readonly<Record<string, string | undefined>> = import.meta.env as Readonly<Record<string, string | undefined>>,
): OnlineBasemapConfig {
  const customTemplate = env.VITE_ONLINE_TILE_URL?.trim();
  if (customTemplate) {
    const parsed = parseTileTemplateUrl(customTemplate);
    if (!parsed) {
      return {
        configured: false,
        provider: "none",
        reason: "La URL de teselas online configurada no es válida. Se mantiene la cartografía local Natural Earth 50m.",
      };
    }
    if (isCartoHost(parsed.hostname)) {
      const keyParams = parsed.searchParams.getAll("key");
      const hasCompetingParams = parsed.searchParams.has("api_key") || parsed.searchParams.has("apikey");
      const keyVal = keyParams[0]?.trim() ?? "";
      if (keyParams.length !== 1 || hasCompetingParams || !keyVal || isPlaceholderKey(keyVal) || /\s/.test(keyVal)) {
        return {
          configured: false,
          provider: "none",
          reason:
            "La URL de CARTO requiere autenticación válida con un único parámetro key (o configurar VITE_CARTO_API_KEY). Se mantiene Natural Earth 50m.",
        };
      }
    }
    const subdomains = customTemplate.includes("{s}") ? (env.VITE_ONLINE_TILE_SUBDOMAINS?.trim() || "abc") : "";
    const attribution = env.VITE_ONLINE_TILE_ATTRIBUTION?.trim() || "Proveedor de teselas configurado";
    return {
      configured: true,
      provider: "custom",
      tileUrlTemplate: customTemplate,
      subdomains,
      attribution,
      maxZoom: 18,
    };
  }

  const rawCartoKey = env.VITE_CARTO_API_KEY?.trim();
  if (rawCartoKey) {
    const normalizedKey = normalizeCartoApiKey(rawCartoKey);
    if (!normalizedKey) {
      return {
        configured: false,
        provider: "none",
        reason:
          "VITE_CARTO_API_KEY no contiene una clave CARTO válida (revisa que no sea un placeholder ni una URL sin parámetro key). Se mantiene Natural Earth 50m.",
      };
    }
    return {
      configured: true,
      provider: "carto",
      tileUrlTemplate: buildCartoTileUrl(normalizedKey),
      subdomains: "",
      attribution: DEFAULT_CARTO_ATTRIBUTION,
      maxZoom: 18,
    };
  }

  return {
    configured: false,
    provider: "none",
    reason:
      "Detalle online no configurado (sin proveedor ni API key en entorno). Se utiliza exclusivamente la cartografía local verificada Natural Earth 50m.",
  };
}

export function buildProbeTileUrl(config: OnlineBasemapConfigured): string {
  const subdomain = config.subdomains[0] ?? "a";
  return config.tileUrlTemplate
    .replaceAll("{s}", subdomain)
    .replaceAll("{z}", "3")
    .replaceAll("{x}", "2")
    .replaceAll("{y}", "4")
    .replaceAll("{r}", "");
}

export type OnlineProbeResult =
  | {
      readonly ok: true;
      /**
       * La sonda valida transporte HTTP 2xx, MIME image/*, tamaño mínimo y decodificación de imagen,
       * pero NO realiza OCR ni inspección semántica: un PNG HTTP 200 con aviso visual (p. ej. "API KEY REQUIRED")
       * devuelve ok=true con contentVerified=false.
       */
      readonly contentVerified: false;
    }
  | {
      readonly ok: false;
      readonly contentVerified: false;
      readonly reason: string;
    };

function classifyHttpError(status: number): string {
  if (status === 401 || status === 403) {
    return `Autenticación rechazada por el proveedor (HTTP ${status})`;
  }
  if (status === 429) {
    return "Límite de cuota o solicitudes alcanzado en el proveedor online (HTTP 429)";
  }
  return `Error del servidor de teselas (HTTP ${status})`;
}

export async function probeOnlineTile(
  config: OnlineBasemapConfigured,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = DEFAULT_PROBE_TIMEOUT_MS,
): Promise<OnlineProbeResult> {
  const url = buildProbeTileUrl(config);
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  let timedOut = false;
  const timeout = controller
    ? globalThis.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
    : null;

  try {
    const response = await fetchImpl(url, {
      mode: "cors",
      cache: "no-store",
      signal: controller?.signal,
    });
    if (!response.ok) {
      return { ok: false, contentVerified: false, reason: classifyHttpError(response.status) };
    }
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.startsWith("image/")) {
      return {
        ok: false,
        contentVerified: false,
        reason: `MIME inesperado: ${contentType || "desconocido"}`,
      };
    }
    const blob = await response.blob();
    if (blob.size < 64) {
      return { ok: false, contentVerified: false, reason: "Imagen de tesela vacía" };
    }
    if (typeof globalThis.createImageBitmap === "function") {
      const bitmap = await globalThis.createImageBitmap(blob);
      const validSize = bitmap.width >= 1 && bitmap.height >= 1;
      bitmap.close();
      if (!validSize) {
        return { ok: false, contentVerified: false, reason: "Dimensiones inválidas en tesela" };
      }
    }
    return { ok: true, contentVerified: false };
  } catch (error: unknown) {
    const isAbort =
      timedOut ||
      (error instanceof Error && error.name === "AbortError");
    return {
      ok: false,
      contentVerified: false,
      reason: isAbort
        ? "Tiempo de espera agotado al consultar el proveedor online"
        : redactTileSecret(error instanceof Error ? error.message : "Error de red al verificar tesela"),
    };
  } finally {
    if (timeout !== null) {
      globalThis.clearTimeout(timeout);
    }
  }
}
