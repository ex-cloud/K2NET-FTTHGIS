import * as React from "react";
import {
  Badge,
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Hash, RotateCcw, RotateCw, Trash2, Wand2, X } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { isCadDraftNode, isValidLogicalParent, type CadDraftItem, type CadDraftNode } from "./cad-types";

const OWNERSHIP_OPTIONS = ["OWN", "PLN_RENT", "TELKOM_RENT", "JOINT_POLE"] as const;
const CORE_OPTIONS = [2, 4, 6, 12, 24, 48, 96, 144] as const;

export function CadBulkActionBar({
  items,
  selectedIds,
  onClearSelection,
  onBulkDelete,
  onBulkSetOwnership,
  onBulkSetCores,
  onBulkAssignParent,
  onBulkRenumber,
  onBulkNudge,
  onDuplicate,
  onRotate,
  onScale,
  onAutoDrop,
}: {
  items: CadDraftItem[];
  selectedIds: string[];
  onClearSelection: () => void;
  onBulkDelete: () => void;
  onBulkSetOwnership: (ownership: CadDraftNode["ownershipType"]) => void;
  onBulkSetCores: (cores: number) => void;
  onBulkAssignParent: (parentId: string, parentCode: string) => void;
  onBulkRenumber: (prefix: string) => void;
  onBulkNudge: (dLng: number, dLat: number) => void;
  onDuplicate?: () => void;
  onRotate?: (deg: number) => void;
  onScale?: (factor: number) => void;
  onAutoDrop?: () => void;
}) {
  const { t } = useTranslation();
  const [renumberPrefix, setRenumberPrefix] = React.useState("");
  const [renumberOpen, setRenumberOpen] = React.useState(false);

  React.useEffect(() => {
    setRenumberOpen(false);
    setRenumberPrefix("");
  }, [selectedIds]);

  if (selectedIds.length < 2) return null;

  const selSet = new Set(selectedIds);
  const selectedItems = items.filter((i) => selSet.has(i.id));
  const selectedNodes = selectedItems.filter(isCadDraftNode);
  const hasPoles = selectedItems.some((i) => i.kind === "pole");
  const hasCables = selectedItems.some((i) => i.kind === "cable");
  const canAutoDrop = selectedItems.some((i) => i.kind === "homepass" || i.kind === "zone");
  const candidateParents = items.filter(
    (i): i is CadDraftNode =>
      isCadDraftNode(i) && !selSet.has(i.id) && selectedNodes.some((n) => isValidLogicalParent(n.kind, i.kind))
  );

  // ~2 meters shift per click at equator/Indonesia latitude
  const STEP_DEG = 0.000018;

  return (
    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-nowrap items-center gap-1.5 rounded-xl border border-border bg-card/95 px-2.5 py-1.5 shadow-lg backdrop-blur-xl max-w-[96%] overflow-x-auto">
      <Badge variant="secondary" className="text-[11px] font-mono font-medium whitespace-nowrap shrink-0">
        {t("gis.cad_bulk_selected", { count: selectedItems.length })}
      </Badge>

      {hasPoles && (
        <Select value="" onValueChange={(v) => onBulkSetOwnership(v as CadDraftNode["ownershipType"])}>
          <SelectTrigger className="h-7 w-28 text-xs font-medium shrink-0">
            <SelectValue placeholder={t("gis.cad_bulk_ownership")} />
          </SelectTrigger>
          <SelectContent>
            {OWNERSHIP_OPTIONS.map((ow) => (
              <SelectItem key={ow} value={ow} className="text-xs font-mono">{ow}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {hasCables && (
        <Select value="" onValueChange={(v) => onBulkSetCores(Number.parseInt(v, 10))}>
          <SelectTrigger className="h-7 w-24 text-xs font-medium shrink-0">
            <SelectValue placeholder={t("gis.cad_bulk_cores")} />
          </SelectTrigger>
          <SelectContent>
            {CORE_OPTIONS.map((c) => (
              <SelectItem key={c} value={String(c)} className="text-xs font-mono">{c} Core</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {candidateParents.length > 0 && (
        <Select
          value=""
          onValueChange={(v) => {
            const p = candidateParents.find((x) => x.id === v);
            if (p) onBulkAssignParent(p.id, p.code);
          }}
        >
          <SelectTrigger className="h-7 w-32 text-xs font-medium shrink-0">
            <SelectValue placeholder={t("gis.cad_bulk_parent")} />
          </SelectTrigger>
          <SelectContent>
            {candidateParents.map((p) => (
              <SelectItem key={p.id} value={p.id} className="text-xs font-mono">
                {p.code}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {renumberOpen ? (
        <div className="flex items-center gap-1">
          <Input
            value={renumberPrefix}
            onChange={(e) => setRenumberPrefix(e.target.value)}
            placeholder="POLE-DGO"
            className="h-7 w-24 text-xs font-mono"
            onKeyDown={(e) => {
              if (e.key === "Enter" && renumberPrefix.trim()) {
                onBulkRenumber(renumberPrefix.trim());
                setRenumberOpen(false);
                setRenumberPrefix("");
              }
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!renumberPrefix.trim()}
            onClick={() => {
              onBulkRenumber(renumberPrefix.trim());
              setRenumberOpen(false);
              setRenumberPrefix("");
            }}
            className="h-7 px-2 text-xs font-medium"
          >
            OK
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setRenumberOpen(true)}
          className="h-7 px-2 text-xs font-medium gap-1 shrink-0 whitespace-nowrap"
        >
          <Hash className="size-3.5" />
          {t("gis.cad_bulk_renumber")}
        </Button>
      )}

      <div className="flex items-center gap-0.5 rounded-md border border-border bg-background px-1 h-7 shrink-0" title={t("gis.cad_bulk_nudge")}>
        <button type="button" onClick={() => onBulkNudge(-STEP_DEG, 0)} className="p-0.5 text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" />
        </button>
        <button type="button" onClick={() => onBulkNudge(0, STEP_DEG)} className="p-0.5 text-muted-foreground hover:text-foreground">
          <ArrowUp className="size-3.5" />
        </button>
        <button type="button" onClick={() => onBulkNudge(0, -STEP_DEG)} className="p-0.5 text-muted-foreground hover:text-foreground">
          <ArrowDown className="size-3.5" />
        </button>
        <button type="button" onClick={() => onBulkNudge(STEP_DEG, 0)} className="p-0.5 text-muted-foreground hover:text-foreground">
          <ArrowRight className="size-3.5" />
        </button>
      </div>

      {onDuplicate && (
        <Button type="button" size="sm" variant="outline" onClick={onDuplicate} className="h-7 px-2 text-xs font-medium gap-1 shrink-0 whitespace-nowrap" title="Ctrl+D">
          <Copy className="size-3.5" />
          {t("gis.cad_bulk_duplicate")}
        </Button>
      )}
      {onRotate && (
        <div className="flex items-center gap-0.5 rounded-md border border-border bg-background px-1 h-7 shrink-0" title={t("gis.cad_bulk_rotate")}>
          <button type="button" onClick={() => onRotate(-15)} className="p-0.5 text-muted-foreground hover:text-foreground"><RotateCcw className="size-3.5" /></button>
          <button type="button" onClick={() => onRotate(15)} className="p-0.5 text-muted-foreground hover:text-foreground"><RotateCw className="size-3.5" /></button>
        </div>
      )}
      {onScale && (
        <div className="flex items-center gap-0.5 rounded-md border border-border bg-background px-1 h-7 shrink-0 text-[10px] font-mono" title={t("gis.cad_bulk_scale")}>
          <button type="button" onClick={() => onScale(0.9)} className="px-1 text-muted-foreground hover:text-foreground">0.9×</button>
          <button type="button" onClick={() => onScale(1.1)} className="px-1 text-muted-foreground hover:text-foreground">1.1×</button>
        </div>
      )}
      {canAutoDrop && onAutoDrop && (
        <Button type="button" size="sm" variant="secondary" onClick={onAutoDrop} className="h-7 px-2 text-xs font-medium gap-1 shrink-0 whitespace-nowrap">
          <Wand2 className="size-3.5" />
          {t("gis.cad_bulk_autodrop")}
        </Button>
      )}

      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={onBulkDelete}
        className="h-7 px-2 text-xs font-medium text-destructive hover:text-destructive gap-1 shrink-0 whitespace-nowrap"
      >
        <Trash2 className="size-3.5" />
        {t("gis.cad_bulk_delete")}
      </Button>

      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={onClearSelection}
        className="h-7 w-7 p-0 shrink-0"
        title={t("gis.cad_bulk_clear")}
      >
        <X className="size-3.5" />
      </Button>
    </div>
  );
}
