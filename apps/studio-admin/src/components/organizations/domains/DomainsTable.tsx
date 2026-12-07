import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
} from "@k2net/ui";
import type { EnrichedOrganization } from "../types";
import { DomainsTableRow } from "./DomainsTableRow";

interface DomainsTableProps {
  filteredOrgs: EnrichedOrganization[];
  onNavigateDetail: (slug: string) => void;
  onRunDiagnostics: (domain: string) => void;
  onConfigDomain: (org: EnrichedOrganization) => void;
  onCopy: (text: string, label: string) => void;
}

export function DomainsTable({
  filteredOrgs,
  onNavigateDetail,
  onRunDiagnostics,
  onConfigDomain,
  onCopy,
}: DomainsTableProps) {
  return (
    <Table>
      <TableHeader className="bg-muted/40 border-b border-border/80">
        <TableRow className="hover:bg-transparent">
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider pl-6 min-w-[200px]">
            Organization
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider min-w-[200px]">
            Domain FQDN
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[140px]">
            CNAME Target
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[140px]">
            DNS Status
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[160px]">
            SSL Certificate
          </TableHead>
          <TableHead className="text-right pr-6 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[180px]">
            Actions
          </TableHead>
        </TableRow>
      </TableHeader>

      <TableBody>
        {filteredOrgs.map((org) => (
          <DomainsTableRow
            key={org.id}
            org={org}
            onNavigateDetail={onNavigateDetail}
            onRunDiagnostics={onRunDiagnostics}
            onConfigDomain={onConfigDomain}
            onCopy={onCopy}
          />
        ))}
      </TableBody>
    </Table>
  );
}
