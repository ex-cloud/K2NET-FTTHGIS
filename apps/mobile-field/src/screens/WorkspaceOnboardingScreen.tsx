import * as React from "react";
import { Building2, Camera, Loader2, QrCode, ShieldAlert, X } from "lucide-react";
import { Button, Card, CardContent, Input } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  getMobileRuntimeConfig,
  parseWorkspaceOnboardingInput,
  verifyWorkspacePublicContext,
  type VerifiedWorkspaceContext,
} from "../native";
import { GateStepIndicator } from "./GateStepIndicator";

export function WorkspaceOnboardingScreen({
  initialValue = "",
  onWorkspaceVerified,
  onBackToDeviceCheck,
}: {
  initialValue?: string;
  onWorkspaceVerified: (workspace: VerifiedWorkspaceContext) => void;
  onBackToDeviceCheck: () => void;
}) {
  const { t } = useTranslation();
  const runtime = getMobileRuntimeConfig();
  const [input, setInput] = React.useState(initialValue);
  const [isVerifying, setIsVerifying] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [isScanningQr, setIsScanningQr] = React.useState(false);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const stopScannerRef = React.useRef<(() => void) | null>(null);

  React.useEffect(() => {
    if (initialValue && initialValue !== input) {
      setInput(initialValue);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialValue]);

  const stopQrCamera = React.useCallback(() => {
    if (stopScannerRef.current) {
      stopScannerRef.current();
      stopScannerRef.current = null;
    }
    setIsScanningQr(false);
  }, []);

  const handleConnect = React.useCallback(
    async (rawOverride?: string) => {
      const raw = (rawOverride ?? input).trim();
      const parsed = parseWorkspaceOnboardingInput(
        raw,
        runtime.baseDomain,
        runtime.deepLinkScheme
      );
      if (!parsed) {
        setErrorMsg(t("fieldOps.native_workspace_invalid_slug"));
        return;
      }

      setErrorMsg(null);
      setIsVerifying(true);
      try {
        const verified = await verifyWorkspacePublicContext(parsed);
        stopQrCamera();
        onWorkspaceVerified(verified);
      } catch {
        setErrorMsg(t("fieldOps.native_workspace_unreachable"));
      } finally {
        setIsVerifying(false);
      }
    },
    [input, onWorkspaceVerified, runtime.baseDomain, runtime.deepLinkScheme, stopQrCamera, t]
  );

  // Start ZXing QR scanner ONLY after the <video> element is mounted in the DOM,
  // explicitly preferring the rear (environment) camera on Android/iOS.
  React.useEffect(() => {
    if (!isScanningQr) return;
    let cancelled = false;
    let activeStop: (() => void) | null = null;

    void (async () => {
      try {
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        if (cancelled || !videoRef.current) return;
        const reader = new BrowserQRCodeReader();
        const controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" } } },
          videoRef.current,
          (res) => {
            if (cancelled) return;
            if (res?.getText()) {
              const scanned = res.getText().trim();
              setInput(scanned);
              controls.stop();
              setIsScanningQr(false);
              void handleConnect(scanned);
            }
          }
        );
        if (cancelled) {
          controls.stop();
          return;
        }
        activeStop = () => controls.stop();
        stopScannerRef.current = activeStop;
      } catch {
        if (!cancelled) {
          setIsScanningQr(false);
          setErrorMsg(t("fieldOps.native_workspace_qr_unsupported"));
        }
      }
    })();

    return () => {
      cancelled = true;
      if (activeStop) activeStop();
      stopScannerRef.current = null;
    };
  }, [handleConnect, isScanningQr, t]);

  const handleStartQrScan = React.useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg(t("fieldOps.native_workspace_qr_unsupported"));
      return;
    }
    setErrorMsg(null);
    setIsScanningQr(true);
  }, [t]);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <GateStepIndicator activeStep={2} />

      <main className="flex-1 w-full max-w-md mx-auto px-4 py-4 flex flex-col justify-between gap-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
              <Building2 className="size-3.5" />
              <span>{runtime.baseDomain}</span>
            </div>
            <h1 className="text-lg font-semibold tracking-tight">
              {t("fieldOps.native_workspace_title")}
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t("fieldOps.native_workspace_desc")}
            </p>
          </div>

          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="workspace-input"
                  className="text-xs font-medium text-foreground block"
                >
                  {t("fieldOps.native_workspace_label")}
                </label>
                <Input
                  id="workspace-input"
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !isVerifying) {
                      void handleConnect();
                    }
                  }}
                  placeholder={t("fieldOps.native_workspace_placeholder")}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={isVerifying}
                  className="h-9 text-xs font-mono"
                />
              </div>

              {isScanningQr && (
                <div className="space-y-2">
                  <div className="relative rounded-md overflow-hidden border border-border bg-muted aspect-video">
                    <video
                      ref={videoRef}
                      className="w-full h-full object-cover"
                      muted
                      playsInline
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {t("fieldOps.native_workspace_qr_hint")}
                  </p>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive flex items-start gap-2">
                  <ShieldAlert className="size-3.5 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                {isScanningQr ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    onClick={stopQrCamera}
                  >
                    <X className="size-3.5 mr-1.5" />
                    {t("fieldOps.native_workspace_stop_qr")}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    disabled={isVerifying}
                    onClick={() => void handleStartQrScan()}
                  >
                    <QrCode className="size-3.5 mr-1.5" />
                    {t("fieldOps.native_workspace_scan_qr")}
                  </Button>
                )}

                <Button
                  type="button"
                  size="sm"
                  className="flex-1"
                  disabled={isVerifying || !input.trim()}
                  onClick={() => void handleConnect()}
                >
                  {isVerifying ? (
                    <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <Camera className="size-3.5 mr-1.5 hidden" />
                  )}
                  {isVerifying
                    ? t("fieldOps.native_workspace_verifying")
                    : t("fieldOps.native_workspace_connect")}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full"
          disabled={isVerifying}
          onClick={onBackToDeviceCheck}
        >
          {t("fieldOps.native_device_recheck")}
        </Button>
      </main>
    </div>
  );
}
