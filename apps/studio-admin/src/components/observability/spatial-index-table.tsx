

import React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge, DataTable, DataTableColumnHeader } from "@k2net/ui";
import { Database } from "lucide-react";
import { type SpatialIndex } from "@/hooks/useDbPerformance";

interface SpatialIndexTableProps {
  spatialIndexes: SpatialIndex[];
}

export function SpatialIndexTable({ spatialIndexes }: SpatialIndexTableProps) {
  const columns = React.useMemo<ColumnDef<SpatialIndex>[]>(
    () => [
      {
        accessorKey: "tableName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Table" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-foreground">{row.original.tableName}</span>
        ),
      },
      {
        accessorKey: "indexDef",
        header: "Index Definition",
        cell: ({ row }) => (
          <span
            className="font-mono text-muted-foreground select-all break-all text-[11px]"
            title={row.original.indexDef}
          >
            {row.original.indexDef}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: () => <div className="text-center">Status</div>,
        cell: ({ row }) => (
          <div className="text-center">
            <Badge className="text-[10px] bg-primary/10 text-primary border-primary/20">
              {row.original.status}
            </Badge>
          </div>
        ),
      },
      {
        accessorKey: "size",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} title="Size" />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right font-mono text-muted-foreground">
            {row.original.size}
          </div>
        ),
      },
    ],
    []
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col px-4 md:px-6 pb-6">
      <DataTable
        columns={columns}
        data={spatialIndexes}
        density="compact"
        showPagination={spatialIndexes.length > 15}
        pageSize={15}
        emptyState={{
          icon: <Database className="size-8 text-muted-foreground/50" />,
          title: "No spatial indexes registered.",
        }}
      />
    </div>
  );
}
