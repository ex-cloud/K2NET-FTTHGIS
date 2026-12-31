import {
  normalizeOntBarcodePayload,
  registerNativeBarcodeBridge,
  type NativeBarcodeScanResult,
} from "@tenant-field/lib/field-ops";
import { getMobilePlatformType, isNativeMobilePlatform } from "./platform";

interface NativeMlkitPluginHandle {
  scan(options?: { torchEnabled?: boolean }): Promise<{ rawValue?: string } | null>;
  setTorch?(enabled: boolean): Promise<void>;
}

function getNativeMlkitHandle(): NativeMlkitPluginHandle | null {
  if (typeof window === "undefined") return null;
  const candidate = (
    window as unknown as { __K2NET_MLKIT_BARCODE__?: NativeMlkitPluginHandle }
  ).__K2NET_MLKIT_BARCODE__;
  return candidate && typeof candidate.scan === "function" ? candidate : null;
}

/**
 * Registers the native MLKit (Android) / VisionKit (iOS) barcode scanner bridge
 * when running inside a native shell with the MLKit plugin bound.
 * When absent (browser preview or standard camera WebView), FieldOntScannerTab
 * seamlessly falls back to `useBarcodeScanner` (Native BarcodeDetector + ZXing + Web Torch).
 */
export function initializeNativeBarcodeBridge(): boolean {
  if (!isNativeMobilePlatform()) {
    registerNativeBarcodeBridge(null);
    return false;
  }

  const handle = getNativeMlkitHandle();
  if (!handle) {
    registerNativeBarcodeBridge(null);
    return false;
  }

  const engineName = getMobilePlatformType() === "IOS" ? "visionkit" : "mlkit";
  registerNativeBarcodeBridge({
    engineName,
    supportsTorch: typeof handle.setTorch === "function",
    async scanSingleBarcode(options): Promise<NativeBarcodeScanResult | null> {
      const res = await handle.scan({ torchEnabled: options?.torchEnabled });
      const raw = res?.rawValue?.trim();
      if (!raw) return null;
      return {
        rawValue: raw,
        normalizedSerial: normalizeOntBarcodePayload(raw),
        engine: engineName,
      };
    },
    async setTorch(enabled: boolean): Promise<void> {
      if (handle.setTorch) {
        await handle.setTorch(enabled);
      }
    },
  });
  return true;
}
