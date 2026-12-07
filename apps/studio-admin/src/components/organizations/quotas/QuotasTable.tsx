import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@k2net/ui";
import type { EnrichedOrganization } from "../types";
import { QuotasTableRow } from "./QuotasTableRow";

interface QuotasTableProps {
  filteredOrgs: EnrichedOrganization[];
  onNavigateDetail: (slug: string) => void;
  onAdjustQuotas: (org: EnrichedOrganization) => void;
  onCopy: (text: string, label: string) => void;
}

export function QuotasTable({
  filteredOrgs,
  onNavigateDetail,
  onAdjustQuotas,
  onCopy,
}: QuotasTableProps) {
  return (
    <Table>
      <TableHeader className="bg-muted/40 border-b border-border/80">
        <TableRow className="hover:bg-transparent">
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider pl-6 min-w-[200px]">
            Organization
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[120px]">
            Plan Tier
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider min-w-[160px]">
            OLT Slots Quota
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider min-w-[160px]">
            ODP Points Quota
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider min-w-[140px]">
            MinIO Storage
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[120px]">
            Rate Limit
          </TableHead>
          <TableHead className="text-right pr-6 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[120px]">
            Actions
          </TableHead>
        </TableRow>
      </TableHeader>

      <TableBody>
        {filteredOrgs.length === 0 ? (
          <TableRow>
            <TableCell colSpan={7} className="h-48 text-center text-muted-foreground text-xs">
              No organizations matching your search filters.
            </TableCell>
          </TableRow>
        ) : (
          filteredOrgs.map((org) => (
            <QuotasTableRow
              key={org.id}
              org={org}
              onNavigateDetail={onNavigateDetail}
              onAdjustQuotas={onAdjustQuotas}
              onCopy={onCopy}
            />
          ))
        )}
      </TableBody>
    </Table>
  );
}
