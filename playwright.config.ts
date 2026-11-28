import { defineConfig } from "@playwright/test";

const targets = [
  { name: "root", port: 4175, path: "/" },
  { name: "pages", port: 4176, path: "/michidevs-cluster-sur/" },
];
export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "*.spec.ts",
  workers: 2,
  use: { browserName: "chromium", trace: "retain-on-failure" },
  projects: targets.map(({ name, port, path }) => ({
    name, use: { baseURL: "http://127.0.0.1:" + port + path },
  })),
  webServer: targets.map(({ name, port, path }) => {
    const args = "--config tests/browser/vite.config.ts --mode " + name;
    return {
      command: "npm exec -- vite build " + args + " && npm exec -- vite preview " + args + " --host 127.0.0.1 --strictPort --port " + port,
      url: "http://127.0.0.1:" + port + path,
    };
  }),
});
