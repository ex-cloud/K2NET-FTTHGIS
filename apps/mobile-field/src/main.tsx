import * as React from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import { I18nProvider } from "@k2net/i18n";
import { ThemeProvider } from "@k2net/ui";
import "./index.css";
import {
  initializeBleOpmBridge,
  initializeNativeBarcodeBridge,
  initializeNativeSqliteStorage,
} from "./native";
import { App } from "./App";

async function bootstrap() {
  await initializeNativeSqliteStorage();
  initializeNativeBarcodeBridge();
  initializeBleOpmBridge();
  const rootEl = document.getElementById("root");
  if (!rootEl) return;

  createRoot(rootEl).render(
    <React.StrictMode>
      <ThemeProvider defaultTheme="dark" storageKey="k2net-mobile-field-theme">
        <I18nProvider defaultLocale="id">
          <App />
          <Toaster position="top-center" richColors />
        </I18nProvider>
      </ThemeProvider>
    </React.StrictMode>
  );
}

void bootstrap();
