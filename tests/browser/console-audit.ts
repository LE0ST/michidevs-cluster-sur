import { expect, test as base } from "@playwright/test";

/** Audita las dos entradas que ejecutan el catálogo, sin interceptar mensajes del Worker. */
export const test = base.extend<{ browserDiagnostics: void }>({
  browserDiagnostics: [async ({ page, baseURL }, use, testInfo) => {
    const errors: string[] = [];
    const messages: { type: string; text: string; url: string }[] = [];
    const origin = new URL(baseURL!).origin;
    page.on("pageerror", error => { errors.push(error.message); });
    page.on("console", message => {
      const type = message.type();
      if (type !== "error" && type !== "warning") return;
      messages.push({ type, text: message.text(), url: message.location().url });
    });

    await use();

    await testInfo.attach("consola-navegador", {
      contentType: "application/json",
      body: JSON.stringify({ errors, messages }),
    });
    expect(errors, "excepciones de página").toEqual([]);
    expect(messages.filter(message =>
      message.type === "error" && (!message.url || new URL(message.url, origin).origin === origin),
    ), "errores de consola de la aplicación").toEqual([]);
  }, { auto: true }],
});
