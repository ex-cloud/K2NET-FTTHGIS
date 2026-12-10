import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { Check, Cpu, Loader2, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../lib/api-client";

interface OltPonPortItem {
  id: string;
  portIndex: string;
  portNumber: number;
  maxOntCapacity: number;
  activeOntCount: number;
  txPowerDbm?: number | null;
  vlanTag?: number | null;
  description?: string | null;
  status: string;
  linkedOdcCount?: number;
  linkedOdcCodes?: string[];
}

interface OltCardItem {
  id: string;
  slotNumber: number;
  cardModel: string;
  ponTechnology: string;
  portCount: number;
  status: string;
  ponPorts: OltPonPortItem[];
}

function PonPortEditorPanel({
  port,
  isPending,
  onCancel,
  onSave,
}: {
  port: OltPonPortItem;
  isPending: boolean;
  onCancel: () => void;
  onSave: (payload: {
    maxOntCapacity: number;
    vlanTag: number | null;
    txPowerDbm: number | null;
    status: string;
    description: string;
  }) => void;
}) {
  const { t } = useTranslation();
  const [maxOnt, setMaxOnt] = React.useState(String(port.maxOntCapacity || 64));
  const [vlanTag, setVlanTag] = React.useState(port.vlanTag ? String(port.vlanTag) : "");
  const [txPower, setTxPower] = React.useState(
    port.txPowerDbm !== null && port.txPowerDbm !== undefined ? String(port.txPowerDbm) : ""
  );
  const [status, setStatus] = React.useState(port.status || "ACTIVE");
  const [description, setDescription] = React.useState(port.description || "");

  React.useEffect(() => {
    setMaxOnt(String(port.maxOntCapacity || 64));
    setVlanTag(port.vlanTag ? String(port.vlanTag) : "");
    setTxPower(
      port.txPowerDbm !== null && port.txPowerDbm !== undefined ? String(port.txPowerDbm) : ""
    );
    setStatus(port.status || "ACTIVE");
    setDescription(port.description || "");
  }, [port]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedVlan = Number.parseInt(vlanTag, 10);
    const parsedTx = Number.parseFloat(txPower);
    onSave({
      maxOntCapacity: Number.parseInt(maxOnt, 10) || 64,
      vlanTag: Number.isFinite(parsedVlan) && parsedVlan > 0 ? parsedVlan : null,
      txPowerDbm: Number.isFinite(parsedTx) ? parsedTx : null,
      status,
      description: description.trim(),
    });
  };

  return (
    <Card className="p-4 border-primary/40 bg-muted/20 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-foreground font-mono">
          {t("inventory.pon_edit_port_title", { index: port.portIndex })}
        </span>
        <Button size="xs" variant="ghost" onClick={onCancel}>
          <X className="size-3.5" />
        </Button>
      </div>
      <form onSubmit={handleSubmit} className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 items-end">
        <div className="space-y-1">
          <Label className="text-[11px]">{t("inventory.pon_vlan")}</Label>
          <Input
            type="number"
            min={1}
            max={4094}
            value={vlanTag}
            onChange={(e) => setVlanTag(e.target.value)}
            placeholder="100"
            className="h-7 text-xs font-mono"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{t("inventory.pon_tx_power")}</Label>
          <Input
            type="number"
            step="0.1"
            value={txPower}
            onChange={(e) => setTxPower(e.target.value)}
            placeholder="4.5"
            className="h-7 text-xs font-mono"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{t("inventory.pon_max_ont")}</Label>
          <Select value={maxOnt} onValueChange={setMaxOnt}>
            <SelectTrigger className="h-7 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="64" className="text-xs">64</SelectItem>
              <SelectItem value="128" className="text-xs">128</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{t("common.status")}</Label>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-7 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ACTIVE" className="text-xs">ACTIVE</SelectItem>
              <SelectItem value="STANDBY" className="text-xs">STANDBY</SelectItem>
              <SelectItem value="FAULT" className="text-xs">FAULT</SelectItem>
              <SelectItem value="DISABLED" className="text-xs">DISABLED</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{t("inventory.pon_description")}</Label>
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="h-7 text-xs"
          />
        </div>
        <Button type="submit" size="sm" disabled={isPending} className="h-7 px-2.5 text-xs gap-1">
          {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
          {t("inventory.pon_save_port")}
        </Button>
      </form>
    </Card>
  );
}

export function OltPonMatrixDialog({
  olt,
  open,
  onOpenChange,
  canManage,
}: {
  olt: { id: string; code: string; name: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [slotNumber, setSlotNumber] = React.useState("1");
  const [cardModel, setCardModel] = React.useState("GPFD");
  const [ponTech, setPonTech] = React.useState("GPON");
  const [portCount, setPortCount] = React.useState("16");
  const [maxOnt, setMaxOnt] = React.useState("64");
  const [selectedPort, setSelectedPort] = React.useState<OltPonPortItem | null>(null);

  const queryKey = ["olt-cards", olt?.id];

  const { data: cards = [], isLoading } = useQuery<OltCardItem[]>({
    queryKey,
    enabled: Boolean(open && olt?.id),
    queryFn: () => apiClient<OltCardItem[]>(`/api/v1/network/olts/${olt?.id}/cards`),
    staleTime: 15 * 1000,
  });

  React.useEffect(() => {
    if (!open) setSelectedPort(null);
  }, [open]);

  const addCardMutation = useMutation({
    mutationFn: () =>
      apiClient<OltCardItem>(`/api/v1/network/olts/${olt?.id}/cards`, {
        method: "POST",
        body: JSON.stringify({
          slotNumber: Number.parseInt(slotNumber, 10) || 1,
          cardModel: cardModel.trim() || "GPFD",
          ponTechnology: ponTech,
          portCount: Number.parseInt(portCount, 10) || 16,
          defaultMaxOntPerPort: Number.parseInt(maxOnt, 10) || 64,
        }),
      }),
    onSuccess: () => {
      toast.success(t("inventory.pon_card_created"));
      setSlotNumber((prev) => String((Number.parseInt(prev, 10) || 1) + 1));
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ["project-olts"] });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const deleteCardMutation = useMutation({
    mutationFn: (cardId: string) =>
      apiClient<void>(`/api/v1/network/olts/${olt?.id}/cards/${cardId}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      setSelectedPort(null);
      toast.success(t("inventory.pon_card_deleted"));
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ["project-olts"] });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const updatePortMutation = useMutation({
    mutationFn: ({
      portId,
      payload,
    }: {
      portId: string;
      payload: Record<string, unknown>;
    }) =>
      apiClient<OltPonPortItem>(`/api/v1/network/olts/${olt?.id}/pon-ports/${portId}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setSelectedPort(null);
      toast.success(t("inventory.pon_port_updated"));
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ["project-olts"] });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[85vh] overflow-y-auto border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Cpu className="size-4 text-primary" />
            {t("inventory.pon_matrix_title")} —{" "}
            <span className="font-mono">{olt?.code}</span>
          </DialogTitle>
          <DialogDescription>
            {t("inventory.pon_matrix_desc")} · {t("inventory.pon_click_to_edit")}
          </DialogDescription>
        </DialogHeader>

        {canManage && (
          <Card className="p-4 border-border/60 bg-muted/20">
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 items-end">
              <div className="space-y-1">
                <Label className="text-[11px]">{t("inventory.pon_slot_number")}</Label>
                <Input
                  type="number"
                  min={0}
                  max={32}
                  value={slotNumber}
                  onChange={(e) => setSlotNumber(e.target.value)}
                  className="h-7 text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">{t("inventory.pon_card_model")}</Label>
                <Input
                  value={cardModel}
                  onChange={(e) => setCardModel(e.target.value)}
                  className="h-7 text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">{t("inventory.pon_tech")}</Label>
                <Select value={ponTech} onValueChange={setPonTech}>
                  <SelectTrigger className="h-7 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="GPON" className="text-xs">GPON</SelectItem>
                    <SelectItem value="XGS-PON" className="text-xs">XGS-PON</SelectItem>
                    <SelectItem value="EPON" className="text-xs">EPON</SelectItem>
                    <SelectItem value="COMBO-PON" className="text-xs">COMBO-PON</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">{t("inventory.pon_port_count")}</Label>
                <Select value={portCount} onValueChange={setPortCount}>
                  <SelectTrigger className="h-7 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="4" className="text-xs">4</SelectItem>
                    <SelectItem value="8" className="text-xs">8</SelectItem>
                    <SelectItem value="16" className="text-xs">16</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">{t("inventory.pon_max_ont")}</Label>
                <Select value={maxOnt} onValueChange={setMaxOnt}>
                  <SelectTrigger className="h-7 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="64" className="text-xs">64</SelectItem>
                    <SelectItem value="128" className="text-xs">128</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button
                size="sm"
                disabled={addCardMutation.isPending}
                onClick={() => addCardMutation.mutate()}
                className="h-7 px-2.5 text-xs font-medium gap-1"
              >
                {addCardMutation.isPending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Plus className="size-3.5" />
                )}
                {t("inventory.pon_add_card")}
              </Button>
            </div>
          </Card>
        )}

        {selectedPort && canManage && (
          <PonPortEditorPanel
            port={selectedPort}
            isPending={updatePortMutation.isPending}
            onCancel={() => setSelectedPort(null)}
            onSave={(payload) =>
              updatePortMutation.mutate({ portId: selectedPort.id, payload })
            }
          />
        )}

        {isLoading ? (
          <div className="py-8 flex justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : cards.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
            {t("inventory.pon_no_cards")}
          </div>
        ) : (
          <div className="space-y-4">
            {cards.map((card) => (
              <Card key={card.id} className="p-4 border-border/70 bg-card space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {t("inventory.pon_slot_label", { slot: card.slotNumber })}
                    </Badge>
                    <span className="text-xs font-semibold text-foreground font-mono">
                      {card.cardModel}
                    </span>
                    <Badge variant="secondary" className="text-[10px] font-mono">
                      {card.ponTechnology} · {card.portCount}P
                    </Badge>
                  </div>
                  {canManage && (
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-destructive"
                      disabled={deleteCardMutation.isPending}
                      onClick={() => deleteCardMutation.mutate(card.id)}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(card.ponPorts || []).map((port) => {
                    const pct =
                      port.maxOntCapacity > 0
                        ? Math.round((port.activeOntCount / port.maxOntCapacity) * 100)
                        : 0;
                    const isSelected = selectedPort?.id === port.id;
                    return (
                      <button
                        key={port.id}
                        type="button"
                        onClick={() => canManage && setSelectedPort(port)}
                        className={`text-left rounded-md border p-2.5 space-y-1 transition-colors ${
                          isSelected
                            ? "border-primary bg-primary/5"
                            : "border-border/60 bg-muted/20 hover:border-border"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-semibold text-foreground">
                            {port.portIndex}
                          </span>
                          <Badge variant="outline" className="text-[9px] font-mono">
                            {port.status}
                          </Badge>
                        </div>
                        <div className="text-[11px] font-mono text-muted-foreground">
                          {port.activeOntCount}/{port.maxOntCapacity} ({pct}%)
                        </div>
                        <div className="text-[10px] text-muted-foreground flex flex-wrap gap-1 justify-between">
                          <span>
                            {t("inventory.pon_linked_odcs")}:{" "}
                            {port.linkedOdcCodes?.length
                              ? port.linkedOdcCodes.join(", ")
                              : port.linkedOdcCount ?? 0}
                          </span>
                          {port.vlanTag ? (
                            <span className="font-mono">
                              {t("inventory.pon_vlan")} {port.vlanTag}
                            </span>
                          ) : null}
                          {port.txPowerDbm !== null && port.txPowerDbm !== undefined ? (
                            <span className="font-mono">{port.txPowerDbm} dBm</span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </Card>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
