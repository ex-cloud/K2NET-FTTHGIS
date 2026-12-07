import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
} from "@k2net/ui";
import type { VpnTunnelInfo } from "./types";
import { VpnTableRow } from "./VpnTableRow";

interface VpnTableProps {
  filteredTunnels: VpnTunnelInfo[];
  testingTunnelId: string | null;
  onNavigateNetwork: (slug: string) => void;
  onPingTest: (tunnel: VpnTunnelInfo) => void;
  onSelectSubnet: (tunnel: VpnTunnelInfo) => void;
  onDownloadConf: (tunnel: VpnTunnelInfo) => void;
  onCopy: (text: string, label: string) => void;
}

export function VpnTable({
  filteredTunnels,
  testingTunnelId,
  onNavigateNetwork,
  onPingTest,
  onSelectSubnet,
  onDownloadConf,
  onCopy,
}: VpnTableProps) {
  return (
    <Table>
      <TableHeader className="bg-muted/40 border-b border-border/80">
        <TableRow className="hover:bg-transparent">
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider pl-6 min-w-[200px]">
            Organization
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[120px]">
            Protocol
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider min-w-[160px]">
            Virtual IP
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider min-w-[220px]">
            BRAS Gateway
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[110px]">
            Latency
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[130px]">
            Throughput
          </TableHead>
          <TableHead className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[110px]">
            Status
          </TableHead>
          <TableHead className="text-right pr-6 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider w-[180px]">
            Actions
          </TableHead>
        </TableRow>
      </TableHeader>

      <TableBody>
        {filteredTunnels.map((t) => (
          <VpnTableRow
            key={t.orgId}
            tunnel={t}
            testingTunnelId={testingTunnelId}
            onNavigateNetwork={onNavigateNetwork}
            onPingTest={onPingTest}
            onSelectSubnet={onSelectSubnet}
            onDownloadConf={onDownloadConf}
            onCopy={onCopy}
          />
        ))}
      </TableBody>
    </Table>
  );
}
