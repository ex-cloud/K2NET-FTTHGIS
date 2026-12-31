import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import pkg from "./package.json";

export default defineConfig({
  define: {
    __MOBILE_APP_VERSION__: JSON.stringify(pkg.version),
    __MOBILE_APP_ID__: JSON.stringify(process.env.MOBILE_APP_ID || "net.kdua.field"),
    __MOBILE_DEEP_LINK_SCHEME__: JSON.stringify(
      process.env.MOBILE_DEEP_LINK_SCHEME || "k2netfield"
    ),
    __MOBILE_BASE_DOMAIN__: JSON.stringify(process.env.MOBILE_PUBLIC_BASE_DOMAIN || "kdua.net"),
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@tenant-field": path.resolve(__dirname, "../studio-tenant/src"),
    },
  },
  server: {
    port: 3003,
    host: "0.0.0.0",
    fs: {
      allow: [path.resolve(__dirname, "../..")],
    },
  },
  build: {
    target: "es2022",
    outDir: "dist",
    chunkSizeWarningLimit: 700,
    reportCompressedSize: false,
    cssMinify: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("maplibre-gl") || id.includes("pmtiles")) return "maplibre";
            if (id.includes("@capacitor")) return "capacitor";
            if (id.includes("@zxing")) return "barcode";
            if (id.includes("lucide-react")) return "icons";
            if (id.includes("react/") || id.includes("react-dom")) return "vendor";
          }
          return undefined;
        },
      },
    },
  },
});
