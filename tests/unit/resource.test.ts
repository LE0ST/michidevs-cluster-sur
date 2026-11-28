import { afterEach, expect, test, vi } from "vitest";
import { readVerifiedBytes } from "../../src/data/resource";

const url = new URL("https://example.test/data/events.json");
const expected = { sizeBytes: 3, sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" };

afterEach(() => vi.unstubAllGlobals());
test.each([{}, { "Content-Length": "1" }])("comprueba el cuerpo independientemente de las cabeceras", async headers => {
  vi.stubGlobal("fetch", async () => new Response("abc", { headers: new Headers(headers as HeadersInit) }));
  expect(new TextDecoder().decode(await readVerifiedBytes(url, expected))).toBe("abc");
});

test.each([["ab", "Tamaño"], ["abd", "SHA-256"]])("detecta corrupción de bytes %s", async (body, message) => {
  vi.stubGlobal("fetch", async () => new Response(body));
  await expect(readVerifiedBytes(url, expected)).rejects.toThrow(message);
});
