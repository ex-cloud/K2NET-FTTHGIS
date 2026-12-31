import * as React from "react";
import {
  getNativeBarcodeBridge,
  normalizeOntBarcodePayload,
} from "../../lib/field-ops";

interface NativeBarcodeResult {
  rawValue?: string;
}

interface NativeBarcodeDetectorInstance {
  detect(source: HTMLVideoElement): Promise<NativeBarcodeResult[]>;
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetectorInstance;
}

export type BarcodeScannerEngine = "mlkit" | "visionkit" | "native" | "zxing" | null;

export interface UseBarcodeScannerResult {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  isScanning: boolean;
  engine: BarcodeScannerEngine;
  torchSupported: boolean;
  torchEnabled: boolean;
  cameraError: string | null;
  startScanning: () => Promise<void>;
  stopScanning: () => void;
  toggleTorch: () => Promise<void>;
}

const SUPPORTED_NATIVE_FORMATS = [
  "code_128",
  "qr_code",
  "code_39",
  "ean_13",
  "data_matrix",
];

function getNativeBarcodeDetector(): NativeBarcodeDetectorCtor | null {
  if (typeof window === "undefined") return null;
  const candidate = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor })
    .BarcodeDetector;
  return typeof candidate === "function" ? candidate : null;
}

export function useBarcodeScanner(
  onDetected: (rawCode: string) => void
): UseBarcodeScannerResult {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const rafRef = React.useRef<number | null>(null);
  const zxingStopRef = React.useRef<(() => void) | null>(null);
  const onDetectedRef = React.useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [isScanning, setIsScanning] = React.useState(false);
  const [engine, setEngine] = React.useState<BarcodeScannerEngine>(null);
  const [torchSupported, setTorchSupported] = React.useState(false);
  const [torchEnabled, setTorchEnabled] = React.useState(false);
  const [cameraError, setCameraError] = React.useState<string | null>(null);

  const detectTrackTorchSupport = React.useCallback((stream: MediaStream | null) => {
    const track = stream?.getVideoTracks?.()[0];
    if (!track || typeof track.getCapabilities !== "function") {
      setTorchSupported(false);
      return;
    }
    try {
      const caps = track.getCapabilities() as { torch?: boolean };
      setTorchSupported(Boolean(caps?.torch));
    } catch {
      setTorchSupported(false);
    }
  }, []);

  const stopScanning = React.useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (zxingStopRef.current) {
      try {
        zxingStopRef.current();
      } catch {
        // ignore cleanup error
      }
      zxingStopRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsScanning(false);
    setEngine(null);
    setTorchEnabled(false);
    setTorchSupported(false);
  }, []);

  const toggleTorch = React.useCallback(async () => {
    const next = !torchEnabled;
    const nativeBridge = getNativeBarcodeBridge();
    if (nativeBridge?.setTorch && (engine === "mlkit" || engine === "visionkit")) {
      try {
        await nativeBridge.setTorch(next);
        setTorchEnabled(next);
      } catch {
        // ignore unsupported torch toggle
      }
      return;
    }
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track || typeof track.applyConstraints !== "function") return;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchEnabled(next);
    } catch {
      // ignore unsupported constraint error
    }
  }, [engine, torchEnabled]);

  React.useEffect(() => stopScanning, [stopScanning]);

  const startNativeLoop = React.useCallback(
    async (DetectorCtor: NativeBarcodeDetectorCtor, videoEl: HTMLVideoElement) => {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      detectTrackTorchSupport(stream);
      videoEl.srcObject = stream;
      await videoEl.play();

      const detector = new DetectorCtor({ formats: SUPPORTED_NATIVE_FORMATS });
      setEngine("native");
      setIsScanning(true);

      const scanFrame = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          if (videoRef.current.readyState >= 2) {
            const barcodes = await detector.detect(videoRef.current);
            const first = barcodes.find((b) => Boolean(b.rawValue?.trim()));
            if (first?.rawValue) {
              const value = normalizeOntBarcodePayload(first.rawValue);
              stopScanning();
              onDetectedRef.current(value);
              return;
            }
          }
        } catch {
          // frame decode miss — continue scanning
        }
        rafRef.current = requestAnimationFrame(() => {
          void scanFrame();
        });
      };

      rafRef.current = requestAnimationFrame(() => {
        void scanFrame();
      });
    },
    [detectTrackTorchSupport, stopScanning]
  );

  const startZxingFallback = React.useCallback(
    async (videoEl: HTMLVideoElement) => {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader();
      setEngine("zxing");
      setIsScanning(true);

      const controls = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" } }, audio: false },
        videoEl,
        (result) => {
          const text = result?.getText()?.trim();
          if (text) {
            stopScanning();
            onDetectedRef.current(normalizeOntBarcodePayload(text));
          }
        }
      );

      if (videoEl.srcObject instanceof MediaStream) {
        streamRef.current = videoEl.srcObject;
        detectTrackTorchSupport(videoEl.srcObject);
      }

      zxingStopRef.current = () => {
        controls.stop();
      };
    },
    [detectTrackTorchSupport, stopScanning]
  );

  const startScanning = React.useCallback(async () => {
    stopScanning();
    setCameraError(null);

    const nativeBridge = getNativeBarcodeBridge();
    if (nativeBridge) {
      setEngine(nativeBridge.engineName);
      setTorchSupported(nativeBridge.supportsTorch);
      setIsScanning(true);
      try {
        const res = await nativeBridge.scanSingleBarcode({ torchEnabled });
        stopScanning();
        if (res?.normalizedSerial) {
          onDetectedRef.current(res.normalizedSerial);
        }
      } catch (err) {
        stopScanning();
        setCameraError(err instanceof Error ? err.message : "Failed to initialize native scanner.");
      }
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      setCameraError("Camera API unavailable in this browser context.");
      return;
    }

    const videoEl = videoRef.current;
    if (!videoEl) {
      setCameraError("Video preview element is not mounted.");
      return;
    }

    try {
      const NativeDetector = getNativeBarcodeDetector();
      if (NativeDetector) {
        await startNativeLoop(NativeDetector, videoEl);
      } else {
        await startZxingFallback(videoEl);
      }
    } catch (err) {
      stopScanning();
      setCameraError(err instanceof Error ? err.message : "Failed to initialize camera.");
    }
  }, [stopScanning, startNativeLoop, startZxingFallback, torchEnabled]);

  return {
    videoRef,
    isScanning,
    engine,
    torchSupported,
    torchEnabled,
    cameraError,
    startScanning,
    stopScanning,
    toggleTorch,
  };
}
