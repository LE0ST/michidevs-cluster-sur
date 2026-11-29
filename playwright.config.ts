import { defineConfig } from "@playwright/test";

const engineTargets = [
  { name: "root", port: 4175, path: "/" },
  { name: "pages", port: 4176, path: "/michidevs-cluster-sur/" },
];

const appTargets = [
  { name: "app-root", port: 4177, path: "/" },
  { name: "app-pages", port: 4178, path: "/michidevs-cluster-sur/" },
];

export default defineConfig({
  testDir: "./tests/browser",
  workers: 2,
  use: { browserName: "chromium", trace: "retain-on-failure" },
  projects: [
    ...engineTargets.map(({ name, port, path }) => ({
      name,
      testMatch: /(?:channel|production)\.spec\.ts$/,
      use: { baseURL: "http://127.0.0.1:" + port + path },
    })),
    ...appTargets.map(({ name, port, path }) => ({
      name,
      testMatch: /(?:react-lab-liveness|observatory-map|education-preparedness|visual-resilience-lab)\.spec\.ts$/,
      use: { baseURL: "http://127.0.0.1:" + port + path },
    })),
    {
      name: "app-online",
      testMatch: /observatory-map-online\.spec\.ts$/,
      use: { baseURL: "http://127.0.0.1:4179/michidevs-cluster-sur/" },
    },
  ],
  webServer: [
    ...engineTargets.map(({ name, port, path }) => {
      const args = "--config tests/browser/vite.config.ts --mode " + name;
      return {
        command:
          "npm exec -- vite build " +
          args +
          " && npm exec -- vite preview " +
          args +
          " --host 127.0.0.1 --strictPort --port " +
          port,
        url: "http://127.0.0.1:" + port + path,
      };
    }),
    ...appTargets.map(({ name, port, path }) => ({
      command:
        "npm exec -- vite build --outDir dist/" +
        name +
        " --base " +
        path +
        " && npm exec -- vite preview --outDir dist/" +
        name +
        " --base " +
        path +
        " --host 127.0.0.1 --strictPort --port " +
        port +
        " --bypass-lock",
      url: "http://127.0.0.1:" + port + path,
      env: { VITE_BASE_PATH: path },
    })),
    {
      command:
        "npm exec -- vite build --outDir dist/app-online --base /michidevs-cluster-sur/ && npm exec -- vite preview --outDir dist/app-online --base /michidevs-cluster-sur/ --host 127.0.0.1 --strictPort --port 4179 --bypass-lock",
      url: "http://127.0.0.1:4179/michidevs-cluster-sur/",
      env: {
        VITE_BASE_PATH: "/michidevs-cluster-sur/",
        VITE_CARTO_API_KEY: "mock-playwright-carto-key",
      },
    },
  ],
});
