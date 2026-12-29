import * as React from "react";
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  QrCode,
  Search,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@k2net/ui";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import {
  lookupFieldOntBySerial,
  type FieldOfflineOntItem,
  type FieldOntLookupDto,
} from "../../lib/field-ops";
import type { FieldOpsSessionState } from "./useFieldOpsSession";
import { useBarcodeScanner } from "./useBarcodeScanner";

interface FieldOntScannerTabProps {
  session: FieldOpsSessionState;
}

export function FieldOntScannerTab({ session }: FieldOntScannerTabProps) {
  const { t } = useTranslation();
  const [serialInput, setSerialInput] = React.useState("");
  const [lookupResult, setLookupResult] = React.useState<FieldOntLookupDto | null>(null);
  const [isLookingUp, setIsLookingUp] = React.useState(false);
  const [ontTargetStatus, setOntTargetStatus] = React.useState("INSTALLED_SUBSCRIBER");
  const [linkedTaskId, setLinkedTaskId] = React.useState<string>("__none__");
  const [opticalRxInput, setOpticalRxInput] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const cachedOnts = React.useMemo(
    () => session.offlinePack?.onts ?? [],
    [session.offlinePack]
  );

  const resolveOfflineOnt = React.useCallback(
    (serial: string): FieldOntLookupDto | null => {
      const clean = serial.trim().toLowerCase();
      if (!clean) return null;
      const match = cachedOnts.find((o) => o.serialNumber.toLowerCase() === clean);
      if (!match) return null;
      return {
        found: true,
        id: match.id,
        serialNumber: match.serialNumber,
        macAddress: match.macAddress,
        vendor: match.vendor,
        model: match.model,
        status: match.status,
        assignedTechnician: match.assignedTechnician,
        projectId: match.projectId,
        customerId: null,
        subscriptionId: null,
        warehouseLocation: match.warehouseLocation,
        notes: null,
      };
    },
    [cachedOnts]
  );

  const handleLookup = React.useCallback(
    async (rawSerial: string) => {
      const serial = rawSerial.trim();
      if (!serial) return;
      setIsLookingUp(true);
      try {
        if (session.isOnline) {
          const live = await lookupFieldOntBySerial(serial);
          setLookupResult(live);
        } else {
          const cached = resolveOfflineOnt(serial);
          setLookupResult(
            cached ?? {
              found: false,
              id: null,
              serialNumber: serial,
              macAddress: null,
              vendor: null,
              model: null,
              status: null,
              assignedTechnician: null,
              projectId: null,
              customerId: null,
              subscriptionId: null,
              warehouseLocation: null,
              notes: null,
            }
          );
        }
      } catch {
        const cached = resolveOfflineOnt(serial);
        setLookupResult(cached);
      } finally {
        setIsLookingUp(false);
      }
    },
    [session.isOnline, resolveOfflineOnt]
  );

  const scanner = useBarcodeScanner((detectedCode) => {
    setSerialInput(detectedCode);
    toast.success(t("fieldOps.toast_barcode_detected", { code: detectedCode }));
    void handleLookup(detectedCode);
  });

  const activeProjectId =
    session.selectedProjectId ||
    lookupResult?.projectId ||
    session.offlinePack?.projects[0]?.id ||
    "";

  const projectTasks = React.useMemo(() => {
    const list = session.offlinePack?.tasks ?? [];
    if (!activeProjectId) return list;
    return list.filter((task) => task.projectId === activeProjectId);
  }, [session.offlinePack, activeProjectId]);

  const matchingCachedOnts = React.useMemo(() => {
    const q = serialInput.trim().toLowerCase();
    if (!q) return cachedOnts.slice(0, 8);
    return cachedOnts
      .filter(
        (o) =>
          o.serialNumber.toLowerCase().includes(q) ||
          (o.model ?? "").toLowerCase().includes(q) ||
          (o.vendor ?? "").toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [cachedOnts, serialInput]);

  const handleSelectCachedOnt = (ont: FieldOfflineOntItem) => {
    setSerialInput(ont.serialNumber);
    void handleLookup(ont.serialNumber);
  };

  const handleSubmitOnt = async () => {
    const serial = serialInput.trim();
    if (!serial || !activeProjectId) return;
    setIsSubmitting(true);
    try {
      const gps = session.currentGps ?? (await session.captureCurrentGps());
      const parsedDbm = opticalRxInput.trim() ? Number(opticalRxInput) : null;
      await session.enqueueMutation({
        mutation: {
          projectId: activeProjectId,
          taskId: linkedTaskId !== "__none__" ? linkedTaskId : null,
          actionType: "ONT_SCAN_INSTALL",
          ontSerialNumber: serial,
          ontTargetStatus,
          subscriptionId: lookupResult?.subscriptionId ?? null,
          opticalRxDbm: parsedDbm !== null && Number.isFinite(parsedDbm) ? parsedDbm : null,
          latitude: gps?.latitude ?? null,
          longitude: gps?.longitude ?? null,
          gpsAccuracyMeters: gps?.accuracyMeters ?? null,
          notes: notes.trim() || null,
        },
        summaryLabel: `ONT ${serial} → ${ontTargetStatus}`,
      });
      setNotes("");
      setOpticalRxInput("");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Camera Barcode/QR Scanner Card */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <QrCode className="size-4 text-muted-foreground" />
                {t("fieldOps.ont_title")}
              </h3>
              <p className="text-xs text-muted-foreground">{t("fieldOps.ont_desc")}</p>
            </div>
            {scanner.engine && (
              <Badge variant="outline" className="text-[10px] shrink-0">
                {scanner.engine === "native"
                  ? t("fieldOps.ont_engine_native")
                  : t("fieldOps.ont_engine_zxing")}
              </Badge>
            )}
          </div>

          {/* Live Video Preview Container */}
          <div className="relative rounded-lg overflow-hidden border border-border bg-muted/30 aspect-video max-h-64 w-full flex items-center justify-center">
            <video
              ref={scanner.videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${scanner.isScanning ? "block" : "hidden"}`}
            />
            {!scanner.isScanning && (
              <div className="text-center p-4 space-y-2">
                <Camera className="size-8 mx-auto text-muted-foreground/60" />
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void scanner.startScanning()}
                >
                  <Camera className="size-3.5 mr-1.5" />
                  {t("fieldOps.ont_start_camera")}
                </Button>
              </div>
            )}
            {scanner.isScanning && (
              <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 h-16 border-2 border-primary/80 rounded-md pointer-events-none" />
            )}
          </div>

          {scanner.isScanning && (
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={scanner.stopScanning}
              >
                <CameraOff className="size-3.5 mr-1.5" />
                {t("fieldOps.ont_stop_camera")}
              </Button>
            </div>
          )}

          {scanner.cameraError && (
            <p className="text-xs text-destructive">{t("fieldOps.ont_camera_error")}</p>
          )}

          {/* Manual Serial Entry & Lookup */}
          <div className="space-y-1.5 pt-2 border-t border-border/60">
            <Label className="text-xs">{t("fieldOps.ont_serial_label")}</Label>
            <div className="flex gap-2">
              <Input
                value={serialInput}
                onChange={(e) => setSerialInput(e.target.value)}
                placeholder={t("fieldOps.ont_serial_placeholder")}
                className="font-mono text-xs h-9"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 shrink-0"
                disabled={!serialInput.trim() || isLookingUp}
                onClick={() => void handleLookup(serialInput)}
              >
                {isLookingUp ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Search className="size-3.5 mr-1" />
                )}
                {t("fieldOps.ont_btn_lookup")}
              </Button>
            </div>
          </div>

          {/* Lookup Result Panel */}
          {lookupResult && (
            <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs space-y-1">
              {lookupResult.found ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-foreground">
                      {lookupResult.serialNumber}
                    </span>
                    <Badge variant="secondary" className="text-[10px]">
                      {lookupResult.status}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">
                    {[lookupResult.vendor, lookupResult.model, lookupResult.macAddress]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {lookupResult.warehouseLocation && (
                    <p className="text-[11px] text-muted-foreground">
                      {lookupResult.warehouseLocation}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-muted-foreground">{t("fieldOps.ont_lookup_not_found")}</p>
              )}
            </div>
          )}

          {/* Lifecycle Transition Form */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.ont_target_status_label")}</Label>
              <Select value={ontTargetStatus} onValueChange={setOntTargetStatus}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ASSIGNED_TECH">{t("fieldOps.ont_action_assign")}</SelectItem>
                  <SelectItem value="INSTALLED_SUBSCRIBER">{t("fieldOps.ont_action_install")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.ont_link_wo_label")}</Label>
              <Select value={linkedTaskId} onValueChange={setLinkedTaskId}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{t("fieldOps.ont_link_wo_none")}</SelectItem>
                  {projectTasks.map((task) => (
                    <SelectItem key={task.id} value={task.id}>
                      #{task.id.slice(0, 8).toUpperCase()} — {task.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.wo_optical_label")}</Label>
              <Input
                type="number"
                step="0.1"
                value={opticalRxInput}
                onChange={(e) => setOpticalRxInput(e.target.value)}
                placeholder={t("fieldOps.wo_optical_placeholder")}
                className="font-mono text-xs h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.wo_notes_label")}</Label>
              <Textarea
                rows={1}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t("fieldOps.wo_notes_placeholder")}
                className="min-h-9 text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              disabled={!serialInput.trim() || !activeProjectId || isSubmitting}
              onClick={() => void handleSubmitOnt()}
            >
              {isSubmitting ? (
                <Loader2 className="size-3.5 mr-1.5 animate-spin" />
              ) : (
                <CheckCircle2 className="size-3.5 mr-1.5" />
              )}
              {t("fieldOps.ont_submit_install")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Cached Offline Warehouse ONTs Quick Picker */}
      {matchingCachedOnts.length > 0 && (
        <Card>
          <CardContent className="p-3.5 space-y-2">
            <p className="text-xs font-semibold text-foreground">
              {t("fieldOps.ont_cached_inventory", { count: cachedOnts.length })}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {matchingCachedOnts.map((ont) => (
                <button
                  key={ont.id}
                  type="button"
                  onClick={() => handleSelectCachedOnt(ont)}
                  className="flex items-center justify-between gap-2 rounded-md border border-border px-2.5 py-2 text-left hover:bg-muted/50 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-medium text-foreground truncate">
                      {ont.serialNumber}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {[ont.vendor, ont.model].filter(Boolean).join(" ")}
                    </p>
                  </div>
                  <Badge variant="outline" className="text-[10px] shrink-0">
                    {ont.status}
                  </Badge>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
