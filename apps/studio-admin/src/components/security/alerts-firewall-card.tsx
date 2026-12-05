import React, { useMemo } from "react";
import { Plus, Trash2, Copy, Sparkles, ShieldAlert as ShieldIcon } from "lucide-react";
import {
  Button,
  Input,
  Label,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ActionTooltip,
  UniversalContextMenu,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
  type ContextMenuGroupConfig,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import type { BlockedIpDto } from "@/hooks/useSecuritySettings";

interface AlertsFirewallCardProps {
  ipInput: string;
  setIpInput: (val: string) => void;
  reasonInput: string;
  setReasonInput: (val: string) => void;
  handleBlockIp: (e: React.FormEvent) => void;
  isBlockingIp: boolean;
  loadingBlockedIps: boolean;
  blockedIps: BlockedIpDto[];
  handleUnblockIp: (id: number) => void;
}

export function AlertsFirewallCard({
  ipInput,
  setIpInput,
  reasonInput,
  setReasonInput,
  handleBlockIp,
  isBlockingIp,
  loadingBlockedIps,
  blockedIps,
  handleUnblockIp,
}: AlertsFirewallCardProps) {
  const { t } = useTranslation();

  const getFirewallContextMenuGroups = (rule: BlockedIpDto): ContextMenuGroupConfig[] => [
    {
      items: [
        {
          label: "AI Firewall Review",
          icon: Sparkles,
          shortcut: "Ctrl+J",
          onClick: () => {
            window.dispatchEvent(
              new CustomEvent("k2net-ai-prompt-input", {
                detail: {
                  prompt: `Evaluasi rule firewall IP/CIDR: ${rule.ipAddressOrCidr}. Alasan pemblokiran: ${rule.reason}. Apakah subnet atau IP ini aman untuk di-unblock atau perlu dipertahankan?`,
                },
              })
            );
            window.dispatchEvent(new CustomEvent("k2net-toggle-ai-assistant"));
          },
        },
      ],
    },
    {
      items: [
        {
          label: `${t("common.copy")} IP/CIDR`,
          icon: Copy,
          shortcut: "Ctrl+C",
          onClick: () => {
            navigator.clipboard.writeText(rule.ipAddressOrCidr || "");
            toast.success(`IP ${rule.ipAddressOrCidr} ${t("common.copied")}`);
          },
        },
        {
          label: `${t("common.copy")} Reason`,
          icon: ShieldIcon,
          shortcut: "Alt+C",
          onClick: () => {
            navigator.clipboard.writeText(rule.reason || "");
            toast.success(t("common.copied"));
          },
        },
      ],
    },
    {
      items: [
        {
          label: t("security.delete_role"),
          icon: Trash2,
          shortcut: "Del",
          onClick: () => handleUnblockIp(rule.id),
        },
      ],
    },
  ];

  const columns = useMemo<ColumnDef<BlockedIpDto, unknown>[]>(
    () => [
      {
        accessorKey: "ipAddressOrCidr",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="IP/CIDR" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-foreground">
            {row.original.ipAddressOrCidr}
          </span>
        ),
      },
      {
        accessorKey: "reason",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Reason" />
        ),
        cell: ({ row }) => (
          <span
            className="text-[11px] text-muted-foreground block max-w-[140px] truncate"
            title={row.original.reason}
          >
            {row.original.reason}
          </span>
        ),
      },
      {
        id: "action",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Action" className="justify-end" />
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <ActionTooltip label={t("security.delete_role")} shortcut="Del">
              <Button
                variant="ghost"
                size="xs"
                onClick={() => handleUnblockIp(row.original.id)}
                className="h-6 w-6 p-0 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10"
              >
                <Trash2 className="size-3" />
              </Button>
            </ActionTooltip>
          </div>
        ),
      },
    ],
    [t, handleUnblockIp]
  );

  return (
    <Card glowingEffect className="bg-card/30 border-border shadow-xl backdrop-blur-sm">
      <CardHeader className="border-b border-border">
        <CardTitle className="text-foreground text-sm font-semibold flex items-center gap-2">
          <ShieldIcon className="w-4 h-4 text-primary" /> Firewall Block List
        </CardTitle>
        <CardDescription className="text-muted-foreground text-xs">
          Create high-performance low-level IP/CIDR filters to deny network handshake early.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-5 space-y-4">
        <form onSubmit={handleBlockIp} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="block_ip" className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider">
              IP Address / CIDR Range
            </Label>
            <Input
              id="block_ip"
              placeholder="e.g. 103.111.12.5 or 192.168.1.0/24"
              value={ipInput}
              onChange={(e) => setIpInput(e.target.value)}
              className="bg-background/60 border-border text-foreground text-xs h-8 rounded-md"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="block_reason" className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider">
              Block Reason
            </Label>
            <Input
              id="block_reason"
              placeholder="Reason for suspension"
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              className="bg-background/60 border-border text-foreground text-xs h-8 rounded-md"
            />
          </div>
          <ActionTooltip label={t("common.add")} shortcut="Enter">
            <Button
              type="submit"
              size="sm"
              disabled={isBlockingIp}
              className="w-full text-xs h-7 font-medium transition-all shadow-xs gap-1.5 rounded-md cursor-pointer"
            >
              <Plus className="size-3.5" /> Block Network IP
            </Button>
          </ActionTooltip>
        </form>

        <div className="border-t border-border pt-4">
          <Label className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider block mb-2">
            Active Rules ({blockedIps.length})
          </Label>

          <DataTable
            columns={columns}
            data={blockedIps}
            isLoading={loadingBlockedIps}
            skeletonRowCount={3}
            density="compact"
            stickyHeader
            showPagination={blockedIps.length > 10}
            pageSize={10}
            containerClassName="rounded-lg border-border bg-background/40 shadow-none"
            renderRow={(rule, rowEl) => (
              <UniversalContextMenu groups={getFirewallContextMenuGroups(rule)}>
                {rowEl}
              </UniversalContextMenu>
            )}
            emptyState={{
              title: "No IP blocking rules configured.",
            }}
          />
        </div>
      </CardContent>
    </Card>
  );
}
