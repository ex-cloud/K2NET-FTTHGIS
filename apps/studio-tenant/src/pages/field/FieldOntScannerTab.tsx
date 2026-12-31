import * as React from "react";
import {
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronDown,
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
  type FieldOfflineSubscriptionItem,
  type FieldOntLookupDto,
} from "../../lib/field-ops";
import type { FieldOpsSessionState } from "./useFieldOpsSession";
import { useBarcodeScanner } from "./useBarcodeScanner";

interface FieldOntScannerTabProps {
  session: FieldOpsSessionState;
}

function findOfflineOntMatch(
  cachedOnts: FieldOfflineOntItem[],
  serial: string
): FieldOntLookupDto | null {
  const clean = serial.trim().toLowerCase();
  if (!clean) return null;
  const match =
    cachedOnts.find((o) => o.serialNumber.toLowerCase() === clean) ??
    (clean.length >= 2
      ? cachedOnts.find((o) => o.serialNumber.toLowerCase().startsWith(clean)) ??
        cachedOnts.find((o) => o.serialNumber.toLowerCase().includes(clean))
      : undefined);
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
}

function emptyNotFoundLookup(serial: string): FieldOntLookupDto {
  return {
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
  };
}

function OntLookupResultPanel({
  lookupResult,
  notFoundLabel,
}: {
  lookupResult: FieldOntLookupDto;
  notFoundLabel: string;
}) {
  return (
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
        <p className="text-muted-foreground">{notFoundLabel}</p>
      )}
    </div>
  );
}

function SubscriberContractField({
  label,
  placeholder,
  emptyMessage,
  subscriptions,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  emptyMessage: string;
  subscriptions: FieldOfflineSubscriptionItem[];
  value: string;
  onChange: (val: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      {subscriptions.length > 0 ? (
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {subscriptions.map((sub) => (
              <SelectItem key={sub.id} value={sub.id}>
                {sub.customerName} — {sub.contractNumber}
                {sub.planName ? ` (${sub.planName})` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <p className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          {emptyMessage}
        </p>
      )}
    </div>
  );
}

function OntInventorySelectField({
  label,
  placeholder,
  onts,
  selectedSerial,
  onSelectSerial,
}: {
  label: string;
  placeholder: string;
  onts: FieldOfflineOntItem[];
  selectedSerial: string;
  onSelectSerial: (serial: string) => void;
}) {
  if (onts.length === 0) return null;
  const matchedValue =
    onts.find((o) => o.serialNumber.toLowerCase() === selectedSerial.trim().toLowerCase())
      ?.serialNumber ?? "";
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <Select value={matchedValue} onValueChange={onSelectSerial}>
        <SelectTrigger className="h-8 text-xs font-mono">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {onts.map((ont) => (
            <SelectItem key={ont.id} value={ont.serialNumber}>
              {ont.serialNumber}
              {[ont.vendor, ont.model].filter(Boolean).length > 0
                ? ` — ${[ont.vendor, ont.model].filter(Boolean).join(" ")}`
                : ""}{" "}
              [{ont.status}]
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function CachedWarehouseOntCard({
  toggleLabel,
  items,
  expanded,
  onToggle,
  onSelect,
}: {
  toggleLabel: string;
  items: FieldOfflineOntItem[];
  expanded: boolean;
  onToggle: () => void;
  onSelect: (ont: FieldOfflineOntItem) => void;
}) {
  if (items.length === 0) return null;
  return (
    <Card>
      <CardContent className="p-3 space-y-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="w-full flex items-center justify-between gap-2 text-xs font-medium text-foreground cursor-pointer"
        >
          <span>{toggleLabel}</span>
          <ChevronDown
            className={`size-3.5 text-muted-foreground transition-transform ${expanded ? "rotate-180" : ""}`}
          />
        </button>
        {expanded && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-border/60">
            {items.map((ont) => (
              <button
                key={ont.id}
                type="button"
                onClick={() => onSelect(ont)}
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
        )}
      </CardContent>
    </Card>
  );
}

function OntCameraPreview({
  videoRef,
  isScanning,
  cameraError,
  startLabel,
  stopLabel,
  errorLabel,
  onStart,
  onStop,
}: {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  isScanning: boolean;
  cameraError: string | null;
  startLabel: string;
  stopLabel: string;
  errorLabel: string;
  onStart: () => void;
  onStop: () => void;
}) {
  return (
    <>
      <div className="relative rounded-lg overflow-hidden border border-border bg-muted/30 aspect-video max-h-64 w-full flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full h-full object-cover ${isScanning ? "block" : "hidden"}`}
        />
        {!isScanning && (
          <div className="text-center p-4 space-y-2">
            <Camera className="size-8 mx-auto text-muted-foreground/60" />
            <Button type="button" size="sm" onClick={onStart}>
              <Camera className="size-3.5 mr-1.5" />
              {startLabel}
            </Button>
          </div>
        )}
        {isScanning && (
          <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 h-16 border-2 border-primary/80 rounded-md pointer-events-none" />
        )}
      </div>

      {isScanning && (
        <div className="flex justify-end">
          <Button type="button" size="sm" variant="outline" onClick={onStop}>
            <CameraOff className="size-3.5 mr-1.5" />
            {stopLabel}
          </Button>
        </div>
      )}

      {cameraError && <p className="text-xs text-destructive">{errorLabel}</p>}
    </>
  );
}

export function FieldOntScannerTab({ session }: FieldOntScannerTabProps) {
  const { t } = useTranslation();
  const [serialInput, setSerialInput] = React.useState("");
  const [lookupResult, setLookupResult] = React.useState<FieldOntLookupDto | null>(null);
  const [isLookingUp, setIsLookingUp] = React.useState(false);
  const [ontTargetStatus, setOntTargetStatus] = React.useState("ASSIGNED_TECH");
  const [selectedSubscriptionId, setSelectedSubscriptionId] = React.useState<string>("");
  const [linkedTaskId, setLinkedTaskId] = React.useState<string>("__none__");
  const [opticalRxInput, setOpticalRxInput] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [showCachedDrawer, setShowCachedDrawer] = React.useState(false);

  const cachedOnts = React.useMemo(
    () => session.offlinePack?.onts ?? [],
    [session.offlinePack]
  );

  const resolveOfflineOnt = React.useCallback(
    (serial: string): FieldOntLookupDto | null => findOfflineOntMatch(cachedOnts, serial),
    [cachedOnts]
  );

  const handleLookup = React.useCallback(
    async (rawSerial: string) => {
      const serial = rawSerial.trim();
      if (!serial) return;
      setIsLookingUp(true);
      try {
        const resolved = session.isOnline
          ? await lookupFieldOntBySerial(serial)
          : resolveOfflineOnt(serial) ?? emptyNotFoundLookup(serial);
        setLookupResult(resolved);
        if (resolved.found && resolved.serialNumber) {
          setSerialInput(resolved.serialNumber);
          if (resolved.subscriptionId) setSelectedSubscriptionId(resolved.subscriptionId);
        }
      } catch {
        const cached = resolveOfflineOnt(serial);
        setLookupResult(cached);
        if (cached) setSerialInput(cached.serialNumber);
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

  const projectSubscriptions = React.useMemo(() => {
    const list = session.offlinePack?.subscriptions ?? [];
    if (!activeProjectId) return list;
    return list.filter((sub) => !sub.projectId || sub.projectId === activeProjectId);
  }, [session.offlinePack, activeProjectId]);

  const effectiveSubscriptionId =
    ontTargetStatus === "INSTALLED_SUBSCRIBER"
      ? selectedSubscriptionId || lookupResult?.subscriptionId || ""
      : "";
  const requiresSubscription = ontTargetStatus === "INSTALLED_SUBSCRIBER";
  const missingRequiredSubscription = requiresSubscription && !effectiveSubscriptionId;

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
    const serial = (lookupResult?.found ? lookupResult.serialNumber : serialInput).trim();
    if (!serial || !activeProjectId || missingRequiredSubscription) return;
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
          subscriptionId: requiresSubscription ? effectiveSubscriptionId : null,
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
          <OntCameraPreview
            videoRef={scanner.videoRef}
            isScanning={scanner.isScanning}
            cameraError={scanner.cameraError}
            startLabel={t("fieldOps.ont_start_camera")}
            stopLabel={t("fieldOps.ont_stop_camera")}
            errorLabel={t("fieldOps.ont_camera_error")}
            onStart={() => void scanner.startScanning()}
            onStop={scanner.stopScanning}
          />

          {/* Warehouse ONT Quick Dropdown + Manual Serial Entry & Lookup */}
          <div className="space-y-2.5 pt-2 border-t border-border/60">
            <OntInventorySelectField
              label={t("fieldOps.ont_select_dropdown_label")}
              placeholder={t("fieldOps.ont_select_dropdown_placeholder")}
              onts={cachedOnts}
              selectedSerial={serialInput}
              onSelectSerial={(sn) => {
                setSerialInput(sn);
                void handleLookup(sn);
              }}
            />
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.ont_serial_label")}</Label>
              <div className="flex gap-2">
                <Input
                  value={serialInput}
                  onChange={(e) => setSerialInput(e.target.value)}
                  placeholder={t("fieldOps.ont_serial_placeholder")}
                  className="font-mono text-xs h-8"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 shrink-0"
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
          </div>

          {/* Lookup Result Panel */}
          {lookupResult && (
            <OntLookupResultPanel
              lookupResult={lookupResult}
              notFoundLabel={t("fieldOps.ont_lookup_not_found")}
            />
          )}

          {/* Lifecycle Transition Form */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.ont_target_status_label")}</Label>
              <Select value={ontTargetStatus} onValueChange={setOntTargetStatus}>
                <SelectTrigger className="h-8 text-xs">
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
                <SelectTrigger className="h-8 text-xs">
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

          {requiresSubscription && (
            <SubscriberContractField
              label={t("fieldOps.ont_subscriber_label")}
              placeholder={t("fieldOps.ont_subscriber_placeholder")}
              emptyMessage={t("fieldOps.ont_subscriber_empty")}
              subscriptions={projectSubscriptions}
              value={effectiveSubscriptionId}
              onChange={setSelectedSubscriptionId}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.wo_optical_label")}</Label>
              <Input
                type="number"
                step="0.1"
                value={opticalRxInput}
                onChange={(e) => setOpticalRxInput(e.target.value)}
                placeholder={t("fieldOps.wo_optical_placeholder")}
                className="font-mono text-xs h-8"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.wo_notes_label")}</Label>
              <Textarea
                rows={1}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t("fieldOps.wo_notes_placeholder")}
                className="min-h-8 text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              disabled={
                !serialInput.trim() ||
                !activeProjectId ||
                missingRequiredSubscription ||
                isSubmitting
              }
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

      {/* Collapsible Cached Offline Warehouse ONTs Quick Picker */}
      <CachedWarehouseOntCard
        toggleLabel={t("fieldOps.ont_cached_toggle", { count: cachedOnts.length })}
        items={matchingCachedOnts}
        expanded={showCachedDrawer || serialInput.trim().length > 0}
        onToggle={() => setShowCachedDrawer((prev) => !prev)}
        onSelect={handleSelectCachedOnt}
      />
    </div>
  );
}
