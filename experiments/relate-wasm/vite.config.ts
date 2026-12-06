import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

function copyRelateWasmAssetsPlugin(): Plugin {
  return {
    name: "copy-relate-wasm-assets",
    closeBundle() {
      if (process.env.INCLUDE_RAW_WASM_DEBUG !== "true") {
        return;
      }
      const pkgDir = path.resolve(
        import.meta.dirname,
        "../../node_modules/@relate/relate-wasm"
      );
      const outDir = path.resolve(import.meta.dirname, "dist/relate-wasm-raw");
      fs.mkdirSync(outDir, { recursive: true });
      for (const file of ["relate.js", "relate_bg.wasm", "opfs.js", "trap.js"]) {
        fs.copyFileSync(path.join(pkgDir, file), path.join(outDir, file));
      }
      const snippetsSrc = path.join(pkgDir, "snippets");
      if (fs.existsSync(snippetsSrc)) {
        fs.cpSync(snippetsSrc, path.join(outDir, "snippets"), { recursive: true });
      }
    },
  };
}

export default defineConfig({
  root: path.resolve(import.meta.dirname),
  plugins: [copyRelateWasmAssetsPlugin()],
  worker: {
    format: "es",
  },
  server: {
    host: "127.0.0.1",
    port: 4174,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
  },
  build: {
    outDir: path.resolve(import.meta.dirname, "dist"),
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, "index.html"),
        runtime: path.resolve(import.meta.dirname, "runtime.html"),
      },
    },
  },
});
