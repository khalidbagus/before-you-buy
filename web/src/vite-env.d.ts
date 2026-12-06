/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_INTELLIGENCE_TRANSPORT?: "worker" | "http";
  readonly VITE_ENABLE_TEST_CONTROLS?: "true" | "false";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
