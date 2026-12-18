import {
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { Wand2 } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { expectedParentAssetType, type CadDraftItem, type CadDraftNode } from "./cad-types";

const ODP_PORT_OPTIONS = [4, 8, 16, 24, 32] as const;
const POLE_OWNERSHIP_OPTIONS = ["OWN", "PLN_RENT", "TELKOM_RENT", "JOINT_POLE"] as const;
const BUILDING_TYPE_OPTIONS = ["RESIDENTIAL", "RUKO", "COMMERCIAL", "APARTMENT"] as const;

export function NodeInspectorFields({
  node,
  candidateParents,
  onUpdateItem,
  onAutoDrop,
}: {
  node: CadDraftNode;
  candidateParents: CadDraftNode[];
  onUpdateItem: (id: string, patch: Partial<CadDraftItem>) => void;
  onAutoDrop?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      {(node.kind === "odp" || node.kind === "odc") && (
        <div className="space-y-1">
          <Label className="text-[11px]">{t("gis.cad_inspector_ports")}</Label>
          <Select
            value={String(node.kind === "odp" ? node.totalPort ?? 16 : node.capacity ?? 48)}
            onValueChange={(v) => {
              const n = Number.parseInt(v, 10);
              onUpdateItem(node.id, node.kind === "odp" ? { totalPort: n } : { capacity: n });
            }}
          >
            <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(node.kind === "odp" ? ODP_PORT_OPTIONS : [24, 48, 96, 144, 288]).map((p) => (
                <SelectItem key={p} value={String(p)} className="text-xs font-mono">{p} Ports</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {node.kind === "pole" && (
        <div className="space-y-1">
          <Label className="text-[11px]">{t("gis.cad_inspector_ownership")}</Label>
          <Select
            value={node.ownershipType || "OWN"}
            onValueChange={(v) => onUpdateItem(node.id, { ownershipType: v as CadDraftNode["ownershipType"] })}
          >
            <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              {POLE_OWNERSHIP_OPTIONS.map((ow) => <SelectItem key={ow} value={ow} className="text-xs font-mono">{ow}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
      {node.kind === "homepass" && (
        <>
          <div className="space-y-1">
            <Label className="text-[11px]">{t("gis.cad_inspector_building_type")}</Label>
            <Select
              value={node.buildingType || "RESIDENTIAL"}
              onValueChange={(v) => onUpdateItem(node.id, { buildingType: v as CadDraftNode["buildingType"] })}
            >
              <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
              <SelectContent>
                {BUILDING_TYPE_OPTIONS.map((bt) => <SelectItem key={bt} value={bt} className="text-xs font-mono">{bt}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[11px]">{t("gis.cad_inspector_address")}</Label>
            <Input
              value={node.address || ""}
              onChange={(e) => onUpdateItem(node.id, { address: e.target.value })}
              placeholder={t("gis.cad_inspector_address_placeholder")}
              className="h-7 text-xs"
            />
          </div>
        </>
      )}
      {expectedParentAssetType(node.kind) && (candidateParents.length > 0 || Boolean(node.parentRefId)) && (
        <div className="space-y-1">
          <Label className="text-[11px]">{t("gis.cad_inspector_parent")}</Label>
          <Select
            value={node.parentRefId || "NONE"}
            onValueChange={(v) => {
              if (v === "NONE") {
                onUpdateItem(node.id, { parentRefId: undefined, parentRefCode: undefined });
              } else {
                const p = candidateParents.find((x) => x.id === v);
                if (p) onUpdateItem(node.id, { parentRefId: v, parentRefCode: p.code });
              }
            }}
          >
            <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE" className="text-xs">—</SelectItem>
              {node.parentRefId && !candidateParents.some((p) => p.id === node.parentRefId) && (
                <SelectItem value={node.parentRefId} className="text-xs font-mono">
                  {node.parentRefCode || node.parentRefId.slice(0, 8)} (LIVE)
                </SelectItem>
              )}
              {candidateParents.map((p) => (
                <SelectItem key={p.id} value={p.id} className="text-xs font-mono">{p.code} ({p.kind.toUpperCase()})</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {node.kind === "homepass" && onAutoDrop && (
        <Button type="button" size="xs" variant="secondary" onClick={onAutoDrop} className="w-full h-6 px-2 text-[11px] font-medium gap-1">
          <Wand2 className="size-3" />
          {t("gis.cad_bulk_autodrop")}
        </Button>
      )}
    </div>
  );
}
