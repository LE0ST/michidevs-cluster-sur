import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const REPO_BASE = "/michidevs-cluster-sur/";

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".json": "application/json; charset=utf-8",
  ".geojson": "application/geo+json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
};

function clusterSurDataPlugin(basePath: string): Plugin {
  const dataRoot = path.resolve(process.cwd(), "data");
  const normalizedBase = basePath.endsWith("/") ? basePath : `${basePath}/`;
  const dataPrefix = `${normalizedBase}data/`;
  let outDir = path.resolve(process.cwd(), "dist");

  const attachStaticDataMiddleware = (
    middlewares: {
      use: (
        fn: (
          req: { url?: string; method?: string },
          res: {
            statusCode: number;
            setHeader: (name: string, value: string) => void;
            end: (body?: Buffer | string) => void;
          },
          next: () => void,
        ) => void,
      ) => void;
    },
  ) => {
    middlewares.use((req, res, next) => {
      if (!req.url || (req.method !== "GET" && req.method !== "HEAD")) {
        next();
        return;
      }
      const pathname = req.url.split("?")[0] ?? "";
      let rawFile: string | null = null;
      if (pathname.startsWith(dataPrefix)) {
        rawFile = pathname.slice(dataPrefix.length);
      } else if (pathname.startsWith("/data/")) {
        rawFile = pathname.slice("/data/".length);
      }
      if (!rawFile) {
        next();
        return;
      }

      let decoded: string;
      try {
        decoded = decodeURIComponent(rawFile);
      } catch {
        res.statusCode = 400;
        res.end("Invalid data path");
        return;
      }

      if (path.basename(decoded) !== decoded) {
        res.statusCode = 403;
        res.end("Forbidden");
        return;
      }

      const filePath = path.join(dataRoot, decoded);
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        next();
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      res.statusCode = 200;
      res.setHeader("Content-Type", MIME_BY_EXT[ext] ?? "application/octet-stream");
      res.setHeader("Cache-Control", "no-cache");
      const bytes = fs.readFileSync(filePath);
      res.end(req.method === "HEAD" ? undefined : bytes);
    });
  };

  return {
    name: "cluster-sur-data-assets",
    configResolved(resolved) {
      outDir = path.resolve(resolved.root, resolved.build.outDir);
    },
    configureServer(server) {
      attachStaticDataMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachStaticDataMiddleware(server.middlewares);
    },
    writeBundle() {
      const targetDir = path.join(outDir, "data");
      fs.mkdirSync(targetDir, { recursive: true });
      for (const entry of fs.readdirSync(dataRoot)) {
        const src = path.join(dataRoot, entry);
        if (fs.statSync(src).isFile()) {
          fs.copyFileSync(src, path.join(targetDir, entry));
        }
      }
    },
  };
}

export default defineConfig(({ command, isPreview }) => {
  const base = process.env.VITE_BASE_PATH ?? (command === "build" || isPreview ? REPO_BASE : "/");
  return {
    base,
    plugins: [react(), clusterSurDataPlugin(base)],
    worker: {
      format: "es",
    },
    build: {
      target: "es2022",
      sourcemap: false,
    },
  };
});