// @ts-nocheck
import { defineConfig, configDefaults } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  define: {
    __MOBILE_APP_VERSION__: JSON.stringify("1.0.0"),
    __MOBILE_APP_ID__: JSON.stringify("net.kdua.field"),
    __MOBILE_DEEP_LINK_SCHEME__: JSON.stringify("k2netfield"),
    __MOBILE_BASE_DOMAIN__: JSON.stringify("kdua.net"),
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    pool: "threads",
    exclude: [...configDefaults.exclude, "**/node_modules/**", "**/dist/**", "**/android/**", "**/ios/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@tenant-field": path.resolve(__dirname, "../studio-tenant/src"),
      "@k2net/ui": path.resolve(__dirname, "../../packages/ui/src/index.ts"),
      "@k2net/auth/client": path.resolve(__dirname, "../../packages/auth/src/client/index.ts"),
      "@k2net/auth": path.resolve(__dirname, "../../packages/auth/src/index.ts"),
      "@k2net/design-system": path.resolve(__dirname, "../../packages/design-system/src/index.ts"),
      "@k2net/i18n": path.resolve(__dirname, "../../packages/i18n/src/index.ts"),
      "@k2net/map": path.resolve(__dirname, "../../packages/map/src/index.ts"),
      "@k2net/types": path.resolve(__dirname, "../../packages/types/src/index.ts"),
    },
  },
});
