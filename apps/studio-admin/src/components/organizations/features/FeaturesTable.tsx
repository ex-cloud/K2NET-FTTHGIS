import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@k2net/ui";
import type { EnrichedOrganization } from "../types";
import type { FeatureFlagKey } from "./types";
import { FeaturesTableRow } from "./FeaturesTableRow";

interface FeaturesTableProps {
  filteredOrgs: EnrichedOrganization[];
  onNavigateDetail: (slug: string) => void;
  onToggleFlag: (slug: string, orgName: string, flagKey: FeatureFlagKey) => void;
  onCopy: (text: string, label: string) => void;
}

export function FeaturesTable({
  filteredOrgs,
  onNavigateDetail,
  onToggleFlag,
  onCopy,
}: FeaturesTableProps) {
  return (
    <Table>
      <TableHeader className="bg-muted/40 border-b border-border/80">
        <TableRow className="hover:bg-transparent">
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider pl-6 min-w-[200px]">
            Organization
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[130px]">
            Plan Tier
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider text-center w-[130px]">
            GIS Core
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider text-center w-[140px]">
            OLT Poller
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider text-center w-[150px]">
            WhatsApp Engine
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider text-center w-[140px]">
            AI Copilot
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider text-center w-[130px]">
            Sandbox Mode
          </TableHead>
          <TableHead className="text-right pr-6 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[100px]">
            Detail
          </TableHead>
        </TableRow>
      </TableHeader>

      <TableBody>
        {filteredOrgs.length === 0 ? (
          <TableRow>
            <TableCell colSpan={8} className="h-48 text-center text-muted-foreground text-xs font-mono">
              No organizations matching your search filters.
            </TableCell>
          </TableRow>
        ) : (
          filteredOrgs.map((org) => (
            <FeaturesTableRow
              key={org.id}
              org={org}
              onNavigateDetail={onNavigateDetail}
              onToggleFlag={onToggleFlag}
              onCopy={onCopy}
            />
          ))
        )}
      </TableBody>
    </Table>
  );
}
