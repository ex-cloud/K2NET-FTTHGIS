import type { FieldMeasurementSource } from "./types";

// ── 1. ONT Barcode Normalization & Native MLKit Bridge ──────────────────────

export interface NativeBarcodeScanResult {
  rawValue: string;
  normalizedSerial: string;
  engine: "mlkit" | "visionkit" | "native" | "zxing";
}

export interface NativeBarcodeScannerBridge {
  readonly engineName: "mlkit" | "visionkit";
  readonly supportsTorch: boolean;
  scanSingleBarcode(options?: { torchEnabled?: boolean }): Promise<NativeBarcodeScanResult | null>;
  setTorch?(enabled: boolean): Promise<void>;
}

let activeNativeBarcodeBridge: NativeBarcodeScannerBridge | null = null;

export function registerNativeBarcodeBridge(bridge: NativeBarcodeScannerBridge | null): void {
  activeNativeBarcodeBridge = bridge;
}

export function getNativeBarcodeBridge(): NativeBarcodeScannerBridge | null {
  return activeNativeBarcodeBridge;
}

/**
 * Extracts a clean ONT serial number from raw 1D/2D barcode or QR label payloads
 * (e.g. `SN:HWTC12345678;MAC:AA:BB:...`, `S/N=ZTEGC1A2B3C4`, or plain `FHTT99887766`).
 */
export function normalizeOntBarcodePayload(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";

  const kvMatch = trimmed.match(/(?:^|[;,\s|])(?:S\/?N|SERIAL|GPON[_\s-]?SN)\s*[:=]\s*([A-Za-z0-9_-]{4,64})/i);
  if (kvMatch?.[1]) {
    return kvMatch[1].trim().toUpperCase();
  }

  // Strip control characters and collapse surrounding whitespace
  const clean = trimmed.replace(/[\r\n\t]+/g, " ").trim();
  if (!clean.includes(" ")) {
    return clean.toUpperCase();
  }

  const token = clean
    .split(/\s+/)
    .find((part) => /^(?:HWTC|ZTEG|FHTT|ALCL|GPON|NBEL|PTIN|CDTC)[A-Za-z0-9]{4,}$/i.test(part));
  return (token || clean.split(/\s+/)[0] || clean).toUpperCase();
}

// ── 2. Bluetooth BLE Optical Power Meter (OPM / Mini-OTDR) Registry ─────────

export const OPM_MIN_DBM = -50.0;
export const OPM_MAX_DBM = 10.0;

export interface BleOpmReading {
  opticalRxDbm: number;
  wavelengthNm: number | null;
  measurementSource: FieldMeasurementSource;
  deviceName: string;
  rawFrame?: string;
}

export interface BleOpmBridge {
  readonly isAvailable: () => boolean;
  readOpticalPower(): Promise<BleOpmReading>;
}

let activeBleOpmBridge: BleOpmBridge | null = null;

export function registerBleOpmBridge(bridge: BleOpmBridge | null): void {
  activeBleOpmBridge = bridge;
}

export function getBleOpmBridge(): BleOpmBridge | null {
  return activeBleOpmBridge;
}

export function isValidGponDbmRange(value: number): boolean {
  return Number.isFinite(value) && value >= OPM_MIN_DBM && value <= OPM_MAX_DBM;
}

function roundDbm(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * Multi-vendor pure-function BLE GATT frame parser for FTTH Optical Power Meters.
 * Supports:
 * 1. ASCII Nordic UART / Joinwit / Grandway / Komshine frames (`RX:-19.42dBm`, `-18.65 dBm 1490nm`, `PWR=-21.3;WL=1310`)
 * 2. Signed 16-bit centi-dBm binary frames (e.g. `-1942` -> `-19.42 dBm`)
 * 3. IEEE-754 32-bit float little-endian frames
 */
export function parseBleOpmFrame(
  rawData: Uint8Array | ArrayBuffer | string,
  deviceName = "BLE OPM"
): BleOpmReading | null {
  const cleanName = deviceName.trim() || "BLE OPM";
  const source: FieldMeasurementSource = /OTDR/i.test(cleanName) ? "BLE_OTDR" : "BLE_OPM";

  const text =
    typeof rawData === "string"
      ? rawData
      : new TextDecoder("utf-8", { fatal: false }).decode(
          rawData instanceof Uint8Array ? rawData : new Uint8Array(rawData)
        );

  // 1. ASCII frame match (preferred when readable text is present)
  const dbmMatch = text.match(/([+-]?\d{1,2}(?:\.\d{1,3})?)\s*dBm/i)
    ?? text.match(/(?:RX|PWR|POWER|OPM)\s*[:=]\s*([+-]?\d{1,2}(?:\.\d{1,3})?)/i)
    ?? (/^\s*[+-]?\d{1,2}(?:\.\d{1,3})?\s*$/.test(text) ? text.match(/([+-]?\d{1,2}(?:\.\d{1,3})?)/) : null);

  if (dbmMatch?.[1]) {
    const parsed = Number.parseFloat(dbmMatch[1]);
    if (isValidGponDbmRange(parsed)) {
      const wlMatch = text.match(/(1310|1490|1550|1625|1650)\s*nm/i)
        ?? text.match(/WL\s*[:=]\s*(1310|1490|1550|1625|1650)/i);
      return {
        opticalRxDbm: roundDbm(parsed),
        wavelengthNm: wlMatch?.[1] ? Number.parseInt(wlMatch[1], 10) : null,
        measurementSource: source,
        deviceName: cleanName,
        rawFrame: text.trim().slice(0, 80),
      };
    }
  }

  // 2. Binary GATT payload fallback (signed int16 centi-dBm or float32 LE)
  if (typeof rawData !== "string") {
    const bytes = rawData instanceof Uint8Array ? rawData : new Uint8Array(rawData);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.byteLength === 2) {
      const centi = view.getInt16(0, true) / 100;
      if (isValidGponDbmRange(centi)) {
        return {
          opticalRxDbm: roundDbm(centi),
          wavelengthNm: null,
          measurementSource: source,
          deviceName: cleanName,
        };
      }
    }
    if (bytes.byteLength >= 4) {
      const f32 = view.getFloat32(0, true);
      if (isValidGponDbmRange(f32)) {
        return {
          opticalRxDbm: roundDbm(f32),
          wavelengthNm: null,
          measurementSource: source,
          deviceName: cleanName,
        };
      }
      const centi = view.getInt16(0, true) / 100;
      if (isValidGponDbmRange(centi)) {
        return {
          opticalRxDbm: roundDbm(centi),
          wavelengthNm: null,
          measurementSource: source,
          deviceName: cleanName,
        };
      }
    }
  }

  return null;
}

// ── 3. Offline PMTiles Map Bundle Provider Registry ─────────────────────────

export interface OfflinePmtilesArchiveEntry {
  bundleId: string;
  projectId: string;
  name: string;
  pmtilesUrl: string;
  maxZoom: number;
  sizeBytes: number;
}

export interface OfflinePmtilesProvider {
  resolveOfflineArchiveForProject(projectId?: string | null): Promise<OfflinePmtilesArchiveEntry | null>;
  openBundlesManager?: () => void;
}

let activeOfflinePmtilesProvider: OfflinePmtilesProvider | null = null;

export function registerOfflinePmtilesProvider(provider: OfflinePmtilesProvider | null): void {
  activeOfflinePmtilesProvider = provider;
}

export function getOfflinePmtilesProvider(): OfflinePmtilesProvider | null {
  return activeOfflinePmtilesProvider;
}
