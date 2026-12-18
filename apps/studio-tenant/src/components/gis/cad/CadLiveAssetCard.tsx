import { Badge, Button } from "@k2net/ui";
import { Loader2, Move, Pencil, Scissors, X } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import type { LiveAssetSelection } from "./cad-types";

export function CadLiveAssetCard({
  asset,
  readOnly,
  isCheckingOut,
  onClear,
  onStartMove,
  onStartSplit,
  onCheckoutGeometry,
}: {
  asset: LiveAssetSelection;
  readOnly?: boolean;
  isCheckingOut?: boolean;
  onClear: () => void;
  onStartMove?: (asset: LiveAssetSelection) => void;
  onStartSplit?: () => void;
  onCheckoutGeometry?: (asset: LiveAssetSelection) => void;
}) {
  const { t } = useTranslation();
  const isPoint = asset.assetType !== "CABLE" && asset.assetType !== "ZONE";

  return (
    <div className="space-y-2 rounded-md border border-border bg-background/70 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <Badge variant="secondary" className="text-[10px] font-mono font-medium uppercase">
          LIVE · {asset.assetType}
        </Badge>
        <Button type="button" size="xs" variant="ghost" onClick={onClear} className="h-6 w-6 p-0">
          <X className="size-3" />
        </Button>
      </div>
      <div className="font-mono text-xs font-semibold text-foreground truncate">{asset.code}</div>
      {asset.coordinates && (
        <div className="font-mono text-[10px] text-muted-foreground">
          {asset.coordinates[1].toFixed(5)}, {asset.coordinates[0].toFixed(5)}
        </div>
      )}
      <p className="text-[11px] text-muted-foreground leading-snug">{t("gis.cad_live_asset_hint")}</p>
      {!readOnly && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {isPoint && onStartMove && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => onStartMove(asset)}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              <Move className="size-3.5" />
              {t("gis.cad_live_move_btn")}
            </Button>
          )}
          {(asset.assetType === "CABLE" || asset.assetType === "ZONE") && onCheckoutGeometry && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={isCheckingOut}
              onClick={() => onCheckoutGeometry(asset)}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              {isCheckingOut ? <Loader2 className="size-3.5 animate-spin" /> : <Pencil className="size-3.5" />}
              {t("gis.cad_live_reshape_btn")}
            </Button>
          )}
          {asset.assetType === "CABLE" && onStartSplit && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onStartSplit}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              <Scissors className="size-3.5" />
              {t("gis.cad_live_split_btn")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
