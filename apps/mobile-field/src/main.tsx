import * as React from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import "@k2net/i18n";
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
      <App />
      <Toaster position="top-center" richColors />
    </React.StrictMode>
  );
}

void bootstrap();
