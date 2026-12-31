import {
  parseBleOpmFrame,
  registerBleOpmBridge,
  type BleOpmReading,
} from "@tenant-field/lib/field-ops";

// Standard Nordic UART Service (used by Joinwit, Grandway, Komshine & generic BLE OPM meters)
const NORDIC_UART_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const NORDIC_UART_TX_CHAR_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

interface NativeBleOpmHandle {
  readFrame(): Promise<{ deviceName: string; data: Uint8Array | string }>;
}

interface WebBluetoothCharacteristic {
  value?: DataView | null;
  readValue(): Promise<DataView>;
  startNotifications(): Promise<WebBluetoothCharacteristic>;
  stopNotifications(): Promise<WebBluetoothCharacteristic>;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

interface WebBluetoothService {
  getCharacteristic(uuid: string): Promise<WebBluetoothCharacteristic>;
  getCharacteristics(): Promise<WebBluetoothCharacteristic[]>;
}

interface WebBluetoothGattServer {
  connected: boolean;
  connect(): Promise<WebBluetoothGattServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<WebBluetoothService>;
}

interface WebBluetoothDevice {
  name?: string;
  gatt?: WebBluetoothGattServer;
}

interface WebBluetoothNavigator {
  requestDevice(options: {
    acceptAllDevices?: boolean;
    optionalServices?: string[];
  }): Promise<WebBluetoothDevice>;
}

function getNativeBleHandle(): NativeBleOpmHandle | null {
  if (typeof window === "undefined") return null;
  const handle = (window as unknown as { __K2NET_BLE_OPM__?: NativeBleOpmHandle }).__K2NET_BLE_OPM__;
  return handle && typeof handle.readFrame === "function" ? handle : null;
}

function getWebBluetooth(): WebBluetoothNavigator | null {
  if (typeof navigator === "undefined") return null;
  const bt = (navigator as unknown as { bluetooth?: WebBluetoothNavigator }).bluetooth;
  return bt && typeof bt.requestDevice === "function" ? bt : null;
}

async function readViaWebBluetooth(bt: WebBluetoothNavigator): Promise<BleOpmReading> {
  const device = await bt.requestDevice({
    acceptAllDevices: true,
    optionalServices: [NORDIC_UART_SERVICE_UUID],
  });
  const deviceName = device.name?.trim() || "BLE OPM";
  if (!device.gatt) {
    throw new Error("BLE_GATT_UNAVAILABLE");
  }

  const server = await device.gatt.connect();
  try {
    const service = await server.getPrimaryService(NORDIC_UART_SERVICE_UUID);
    let characteristic: WebBluetoothCharacteristic;
    try {
      characteristic = await service.getCharacteristic(NORDIC_UART_TX_CHAR_UUID);
    } catch {
      const chars = await service.getCharacteristics();
      if (!chars[0]) throw new Error("BLE_CHARACTERISTIC_NOT_FOUND");
      characteristic = chars[0];
    }

    const reading = await new Promise<BleOpmReading>((resolve, reject) => {
      const timeoutId = window.setTimeout(() => {
        cleanup();
        reject(new Error("BLE_OPM_TIMEOUT"));
      }, 10_000);

      const onNotify = () => {
        const dv = characteristic.value;
        if (!dv) return;
        const parsed = parseBleOpmFrame(
          new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength),
          deviceName
        );
        if (parsed) {
          cleanup();
          resolve(parsed);
        }
      };

      const cleanup = () => {
        window.clearTimeout(timeoutId);
        characteristic.removeEventListener("characteristicvaluechanged", onNotify);
        void characteristic.stopNotifications().catch(() => {});
      };

      characteristic.addEventListener("characteristicvaluechanged", onNotify);
      void characteristic
        .startNotifications()
        .then(() => characteristic.readValue().catch(() => null))
        .then((initialView) => {
          if (!initialView) return;
          const parsed = parseBleOpmFrame(
            new Uint8Array(initialView.buffer, initialView.byteOffset, initialView.byteLength),
            deviceName
          );
          if (parsed) {
            cleanup();
            resolve(parsed);
          }
        })
        .catch((err) => {
          cleanup();
          reject(err);
        });
    });

    return reading;
  } finally {
    if (server.connected) {
      server.disconnect();
    }
  }
}

/**
 * Registers the Bluetooth BLE Optical Power Meter (OPM / Mini-OTDR) bridge.
 * Uses native Capacitor BLE handle when present, or Web Bluetooth GATT when available.
 */
export function initializeBleOpmBridge(): void {
  registerBleOpmBridge({
    isAvailable: () => Boolean(getNativeBleHandle() || getWebBluetooth()),
    async readOpticalPower(): Promise<BleOpmReading> {
      const nativeHandle = getNativeBleHandle();
      if (nativeHandle) {
        const frame = await nativeHandle.readFrame();
        const parsed = parseBleOpmFrame(frame.data, frame.deviceName);
        if (!parsed) {
          throw new Error("BLE_OPM_INVALID_FRAME");
        }
        return parsed;
      }

      const webBt = getWebBluetooth();
      if (!webBt) {
        throw new Error("BLE_UNAVAILABLE");
      }
      return readViaWebBluetooth(webBt);
    },
  });
}
