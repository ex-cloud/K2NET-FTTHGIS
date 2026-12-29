import * as React from "react";

interface NativeBarcodeResult {
  rawValue?: string;
}

interface NativeBarcodeDetectorInstance {
  detect(source: HTMLVideoElement): Promise<NativeBarcodeResult[]>;
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetectorInstance;
}

export type BarcodeScannerEngine = "native" | "zxing" | null;

export interface UseBarcodeScannerResult {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  isScanning: boolean;
  engine: BarcodeScannerEngine;
  cameraError: string | null;
  startScanning: () => Promise<void>;
  stopScanning: () => void;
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
  const [cameraError, setCameraError] = React.useState<string | null>(null);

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
  }, []);

  React.useEffect(() => stopScanning, [stopScanning]);

  const startNativeLoop = React.useCallback(
    async (DetectorCtor: NativeBarcodeDetectorCtor, videoEl: HTMLVideoElement) => {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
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
              const value = first.rawValue.trim();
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
    [stopScanning]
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
            onDetectedRef.current(text);
          }
        }
      );

      zxingStopRef.current = () => {
        controls.stop();
      };
    },
    [stopScanning]
  );

  const startScanning = React.useCallback(async () => {
    stopScanning();
    setCameraError(null);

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
  }, [stopScanning, startNativeLoop, startZxingFallback]);

  return {
    videoRef,
    isScanning,
    engine,
    cameraError,
    startScanning,
    stopScanning,
  };
}
