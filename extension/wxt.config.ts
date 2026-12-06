import { defineConfig } from "wxt";

const isHttpMode = process.env.VITE_EXTENSION_TRANSPORT === "http";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifestVersion: 3,
  outDir: isHttpMode ? ".output-http" : ".output",
  vite: () => ({
    worker: {
      format: "es",
    },
    optimizeDeps: {
      exclude: ["@relate/relate-wasm"],
    },
    assetsInclude: ["**/*.wasm"],
    build: {
      sourcemap: false,
    },
  }),
  manifest: {
    name: "BeforeYouBuy — Ownership & Compatibility Companion",
    short_name: "BeforeYouBuy",
    version: "0.1.0",
    description:
      "Know what you're really buying: multi-hop ownership cost, required hardware, and compatibility backed by Relate by Neo4j.",
    permissions: ["activeTab", "scripting", "sidePanel", "storage"],
    ...(isHttpMode ? { host_permissions: ["http://127.0.0.1:3000/*"] } : {}),
    ...(!isHttpMode
      ? {
          content_security_policy: {
            extension_pages:
              "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';",
          },
        }
      : {}),
    action: {
      default_title: "BeforeYouBuy — Analyze this product",
      default_icon: {
        "16": "icons/icon-16.png",
        "48": "icons/icon-48.png",
        "128": "icons/icon-128.png",
      },
    },
    icons: {
      "16": "icons/icon-16.png",
      "48": "icons/icon-48.png",
      "128": "icons/icon-128.png",
    },
  },
});
