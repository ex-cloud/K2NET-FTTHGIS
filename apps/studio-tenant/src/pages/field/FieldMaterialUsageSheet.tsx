import * as React from "react";
import { Loader2, Package, Plus, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type {
  FieldOfflineConsumableItem,
  FieldOfflineTaskItem,
} from "../../lib/field-ops";
import type { FieldOpsSessionState } from "./useFieldOpsSession";

interface FieldMaterialUsageSheetProps {
  task: FieldOfflineTaskItem | null;
  session: FieldOpsSessionState;
  onClose: () => void;
}

interface DraftMaterialLine {
  item: FieldOfflineConsumableItem;
  quantity: number;
}

export function FieldMaterialUsageSheet({
  task,
  session,
  onClose,
}: FieldMaterialUsageSheetProps) {
  const { t, formatCurrency } = useTranslation();
  const [selectedItemId, setSelectedItemId] = React.useState("");
  const [qtyInput, setQtyInput] = React.useState("1");
  const [lines, setLines] = React.useState<DraftMaterialLine[]>([]);
  const [notes, setNotes] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const consumables = React.useMemo(() => {
    const list = session.offlinePack?.consumables ?? [];
    if (!task) return list;
    return list.filter((i) => !i.projectId || i.projectId === task.projectId);
  }, [session.offlinePack, task]);

  React.useEffect(() => {
    if (!task) return;
    setSelectedItemId("");
    setQtyInput("1");
    setLines([]);
    setNotes("");
  }, [task]);

  if (!task) return null;

  const activeItem = consumables.find((c) => c.id === selectedItemId) ?? null;
  const alreadyQueuedQty = activeItem
    ? (lines.find((l) => l.item.id === activeItem.id)?.quantity ?? 0)
    : 0;
  const remainingSelectable = activeItem
    ? Math.max(0, activeItem.quantityOnHand - alreadyQueuedQty)
    : 0;
  const rawQtyNum = Number(qtyInput);
  const isValidQty =
    Number.isInteger(rawQtyNum) && rawQtyNum >= 1 && rawQtyNum <= remainingSelectable;

  const handleAddLine = () => {
    if (!activeItem || !isValidQty) return;
    setLines((prev) => {
      const existing = prev.find((l) => l.item.id === activeItem.id);
      if (existing) {
        return prev.map((l) =>
          l.item.id === activeItem.id
            ? { ...l, quantity: Math.min(l.quantity + rawQtyNum, activeItem.quantityOnHand) }
            : l
        );
      }
      return [...prev, { item: activeItem, quantity: rawQtyNum }];
    });
    setQtyInput("1");
  };

  const totalCost = lines.reduce(
    (sum, l) => sum + (Number(l.item.unitCostIdr) || 0) * l.quantity,
    0
  );

  const handleSubmit = async () => {
    if (lines.length === 0) return;
    setIsSubmitting(true);
    try {
      const gps = session.currentGps ?? (await session.captureCurrentGps());
      const summary = lines
        .map((l) => `${l.item.sku} x${l.quantity} ${l.item.unit}`)
        .join(", ");
      await session.enqueueMutation({
        mutation: {
          projectId: task.projectId,
          taskId: task.id,
          actionType: "MATERIAL_USAGE",
          materials: lines.map((l) => ({
            warehouseItemId: l.item.id,
            quantityUsed: l.quantity,
          })),
          latitude: gps?.latitude ?? null,
          longitude: gps?.longitude ?? null,
          gpsAccuracyMeters: gps?.accuracyMeters ?? null,
          notes: notes.trim() || null,
        },
        summaryLabel: t("fieldOps.bom_summary_label", { summary }),
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={Boolean(task)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-1.5">
            <Package className="size-4 text-muted-foreground" />
            {t("fieldOps.bom_sheet_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            WO #{task.id.slice(0, 8).toUpperCase()} — {t("fieldOps.bom_sheet_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          {consumables.length === 0 ? (
            <p className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
              {t("fieldOps.bom_empty_inventory")}
            </p>
          ) : (
            <div className="space-y-2">
              <div className="space-y-1.5">
                <Label className="text-xs">{t("fieldOps.bom_item_label")}</Label>
                <Select value={selectedItemId} onValueChange={setSelectedItemId}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder={t("fieldOps.bom_item_placeholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {consumables.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.sku} — {c.name} ({c.quantityOnHand} {c.unit})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-end gap-2">
                <div className="flex-1 space-y-1.5">
                  <Label className="text-xs">
                    {t("fieldOps.bom_qty_label")}
                    {activeItem ? ` (${activeItem.unit})` : ""}
                  </Label>
                  <Input
                    type="number"
                    min={1}
                    max={Math.max(1, remainingSelectable)}
                    step={1}
                    value={qtyInput}
                    onChange={(e) => setQtyInput(e.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 shrink-0"
                  disabled={!activeItem || !isValidQty}
                  onClick={handleAddLine}
                >
                  <Plus className="size-3.5 mr-1" />
                  {t("fieldOps.bom_btn_add")}
                </Button>
              </div>
              {activeItem && (
                <p className="text-[11px] font-mono text-muted-foreground">
                  {t("fieldOps.bom_remaining_stock", {
                    remaining: remainingSelectable,
                    unit: activeItem.unit,
                  })}
                </p>
              )}
            </div>
          )}

          {lines.length > 0 && (
            <div className="rounded-lg border border-border divide-y divide-border/60">
              {lines.map((line) => (
                <div
                  key={line.item.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground truncate">
                      {line.item.name}
                    </p>
                    <p className="text-[11px] font-mono text-muted-foreground">
                      {line.item.sku} · {line.quantity} {line.item.unit} ·{" "}
                      {formatCurrency((Number(line.item.unitCostIdr) || 0) * line.quantity)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      setLines((prev) => prev.filter((l) => l.item.id !== line.item.id))
                    }
                  >
                    <Trash2 className="size-3" />
                  </Button>
                </div>
              ))}
              <div className="px-3 py-2 flex items-center justify-between bg-muted/30 text-xs">
                <span className="font-medium text-muted-foreground">
                  {t("fieldOps.bom_total_cogs")}
                </span>
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {formatCurrency(totalCost)}
                </Badge>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs">{t("fieldOps.wo_notes_label")}</Label>
            <Textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("fieldOps.wo_notes_placeholder")}
              className="text-xs"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            size="sm"
            disabled={lines.length === 0 || isSubmitting}
            onClick={() => void handleSubmit()}
          >
            {isSubmitting && <Loader2 className="size-3.5 mr-1.5 animate-spin" />}
            {t("fieldOps.bom_submit_btn")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
