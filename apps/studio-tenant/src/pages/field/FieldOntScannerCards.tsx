import * as React from "react";
import { Camera, CameraOff, ChevronDown, Flashlight, FlashlightOff } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import type {
  FieldOfflineOntItem,
  FieldOfflineSubscriptionItem,
  FieldOntLookupDto,
} from "../../lib/field-ops";

export function OntLookupResultPanel({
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

export function SubscriberContractField({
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

export function OntInventorySelectField({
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

export function CachedWarehouseOntCard({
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

export function OntCameraPreview({
  videoRef,
  isScanning,
  torchSupported,
  torchEnabled,
  cameraError,
  startLabel,
  stopLabel,
  torchOnLabel,
  torchOffLabel,
  errorLabel,
  onStart,
  onStop,
  onToggleTorch,
}: {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  isScanning: boolean;
  torchSupported: boolean;
  torchEnabled: boolean;
  cameraError: string | null;
  startLabel: string;
  stopLabel: string;
  torchOnLabel: string;
  torchOffLabel: string;
  errorLabel: string;
  onStart: () => void;
  onStop: () => void;
  onToggleTorch: () => void;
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
        <div className="flex items-center justify-end gap-2">
          {torchSupported && (
            <Button
              type="button"
              size="sm"
              variant={torchEnabled ? "default" : "outline"}
              onClick={onToggleTorch}
            >
              {torchEnabled ? (
                <FlashlightOff className="size-3.5 mr-1.5" />
              ) : (
                <Flashlight className="size-3.5 mr-1.5" />
              )}
              {torchEnabled ? torchOffLabel : torchOnLabel}
            </Button>
          )}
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
