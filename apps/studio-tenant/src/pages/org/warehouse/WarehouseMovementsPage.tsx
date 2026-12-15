import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
  DataTable,
  DataTableColumnHeader,
  Badge,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from "@k2net/ui";
import { ArrowLeftRight } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";

interface StockMovementRecord {
  id: string;
  itemSku?: string | null;
  itemName?: string | null;
  ontSerialNumber?: string | null;
  movementType: string;
  quantityDelta: number;
  fromStatus?: string | null;
  toStatus?: string | null;
  referenceCode?: string | null;
  actorName?: string | null;
  notes?: string | null;
  createdAt: string;
}

const MOVEMENT_TYPES = [
  "ALL", "STOCK_IN", "STOCK_OUT", "ONT_INBOUND", "ASSIGN_TECH", "INSTALL_SUBSCRIBER", "RETURN_WAREHOUSE", "RMA", "RETIRE",
] as const;

export function WarehouseMovementsPage() {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const { data: movPage, isLoading, isFetching, refetch } = useQuery<{ content?: StockMovementRecord[] }>({
    queryKey: ["warehouse-movements", typeFilter],
    queryFn: () =>
      apiClient<{ content?: StockMovementRecord[] }>(
        `/api/v1/warehouse/movements?movementType=${encodeURIComponent(typeFilter)}&size=100`
      ),
    staleTime: 15 * 1000,
  });

  const rows = React.useMemo(() => {
    const raw = movPage?.content || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((m) =>
      [m.movementType, m.referenceCode || "", m.itemSku || "", m.ontSerialNumber || "", m.actorName || "", m.notes || ""]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [movPage, searchQuery]);

  const columns = React.useMemo<ColumnDef<StockMovementRecord>[]>(() => [
    {
      accessorKey: "movementType",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.wh_mov_col_type")} />,
      cell: ({ row }) => (
        <div>
          <Badge variant="outline" className="text-[10px] font-medium font-mono">{row.original.movementType}</Badge>
          {row.original.referenceCode && (
            <div className="text-[11px] font-mono text-muted-foreground mt-0.5">{row.original.referenceCode}</div>
          )}
        </div>
      ),
    },
    {
      accessorKey: "itemSku",
      header: t("inventory.wh_mov_col_asset"),
      cell: ({ row }) => (
        <div className="text-xs">
          {row.original.ontSerialNumber && <div className="font-mono font-medium text-foreground">SN: {row.original.ontSerialNumber}</div>}
          {row.original.itemSku && (
            <div className="text-[11px] font-mono text-muted-foreground">
              {row.original.itemSku}{row.original.itemName ? ` — ${row.original.itemName}` : ""}
            </div>
          )}
        </div>
      ),
    },
    {
      accessorKey: "quantityDelta",
      header: t("inventory.wh_mov_col_change"),
      cell: ({ row }) => (
        <div className="text-xs font-mono">
          {row.original.quantityDelta !== 0 && (
            <span>{row.original.quantityDelta > 0 ? `+${row.original.quantityDelta}` : row.original.quantityDelta}</span>
          )}
          {row.original.toStatus && (
            <div className="text-[11px] text-muted-foreground">
              {row.original.fromStatus || "NEW"} → {row.original.toStatus}
            </div>
          )}
        </div>
      ),
    },
    {
      accessorKey: "createdAt",
      header: t("inventory.wh_mov_col_actor"),
      cell: ({ row }) => (
        <div className="text-xs">
          <div className="font-mono text-foreground">{row.original.actorName || "—"}</div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {new Date(row.original.createdAt).toLocaleString()}
          </div>
          {row.original.notes && <div className="text-[11px] text-muted-foreground truncate max-w-xs">{row.original.notes}</div>}
        </div>
      ),
    },
  ], [t]);

  return (
    <EnterpriseCommandCenterShell
      icon={<ArrowLeftRight className="size-5" />}
      title={t("inventory.wh_mov_title")}
      description={t("inventory.wh_mov_subtitle")}
      compactView={compactView}
      metaChips={[{ label: t("inventory.wh_mov_col_type"), count: rows.length }]}
      toolbar={
        <EnterpriseToolbar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t("common.search")}
          compactView={compactView}
          onToggleCompactView={() => setCompactView((v) => !v)}
          onRefresh={() => void refetch()}
          isRefreshing={isFetching}
          filters={
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="h-7 w-44 text-xs font-mono"><SelectValue /></SelectTrigger>
              <SelectContent>
                {MOVEMENT_TYPES.map((tp) => <SelectItem key={tp} value={tp} className="text-xs font-mono">{tp}</SelectItem>)}
              </SelectContent>
            </Select>
          }
        />
      }
    >
      <DataTable columns={columns} data={rows} isLoading={isLoading} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
    </EnterpriseCommandCenterShell>
  );
}
