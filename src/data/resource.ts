export interface FileDigest {
  readonly sizeBytes: number;
  readonly sha256: string;
}

export function snapshotUrl(file: string, base = import.meta.env.BASE_URL): URL {
  return new URL("data/" + encodeURIComponent(file), new URL(base, document.baseURI));
}

export async function readVerifiedBytes(url: URL, expected: FileDigest): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("HTTP " + response.status + " · " + url.pathname);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== expected.sizeBytes) throw new Error("Tamaño incorrecto · " + url.pathname);
  if (!globalThis.crypto?.subtle) throw new Error("Web Crypto requiere localhost o HTTPS");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  if (hex !== expected.sha256) throw new Error("SHA-256 incorrecto · " + url.pathname);
  return bytes;
}
