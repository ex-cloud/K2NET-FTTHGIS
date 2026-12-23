export interface EdgeAgentSummary {
  totalAgents: number;
  onlineAgents: number;
  pendingAgents: number;
  offlineAgents: number;
  revokedAgents: number;
  completedJobs24h: number;
  avgTunnelLatencyMs: number | null;
  hasEdgeAgentFeature: boolean;
  wireguardSubnet: string;
  wireguardServerEndpoint: string;
}

export interface EdgeAgentRecord {
  id: string;
  projectId: string | null;
  projectName: string | null;
  popId: string | null;
  popName: string | null;
  name: string;
  agentCode: string;
  deploymentMode: "HYBRID" | "HTTPS_POLL" | "WIREGUARD_TUNNEL" | string;
  status: string;
  effectiveStatus: "ONLINE" | "OFFLINE" | "PENDING_ENROLLMENT" | "REVOKED" | string;
  tokenPrefix: string;
  wireguardIp: string;
  wireguardPublicKey: string | null;
  wireguardServerPubkey: string | null;
  wireguardEndpoint: string | null;
  allowedLocalCidrs: string;
  agentVersion: string | null;
  hostOs: string | null;
  hostArch: string | null;
  localIp: string | null;
  cpuPercent: number | null;
  memoryMb: number | null;
  reachableOltsCount: number;
  tunnelLatencyMs: number | null;
  lastHeartbeatAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EnrollAgentPayload {
  projectId?: string | null;
  name: string;
  agentCode?: string;
  deploymentMode: string;
  allowedLocalCidrs: string;
  notes?: string;
}

export interface DeployBundle {
  agentId: string;
  agentCode: string;
  wireguardIp: string;
  apiBaseUrl: string;
  dockerComposeYaml: string;
  systemdInstallerScript: string;
  wireguardConf: string;
  curlHeartbeatCommand: string;
}

export interface EnrollAgentResponse {
  agent: EdgeAgentRecord;
  oneTimeToken: string;
  deployBundle: DeployBundle;
}

export interface EdgeJobRecord {
  id: string;
  agentId: string;
  projectId: string | null;
  jobType: "SNMP_OLT_POLL" | "TCP_REACHABILITY_CHECK" | "RADIUS_COA_BRIDGE" | "HOST_DIAGNOSTIC" | string;
  targetHost: string | null;
  targetPort: number | null;
  payloadJson: string | null;
  status: "QUEUED" | "CLAIMED" | "COMPLETED" | "FAILED" | "EXPIRED" | string;
  resultJson: string | null;
  errorMessage: string | null;
  latencyMs: number | null;
  requestedBy: string | null;
  claimedAt: string | null;
  completedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface CreateEdgeJobPayload {
  jobType: string;
  targetHost?: string;
  targetPort?: number;
  payloadJson?: string;
}

export function getEdgeStatusBadgeClass(status: string): string {
  switch (status) {
    case "ONLINE":
    case "COMPLETED":
      return "bg-primary/10 text-primary border-primary/30";
    case "REVOKED":
    case "FAILED":
      return "bg-destructive/10 text-destructive border-destructive/30";
    default:
      return "bg-muted/50 text-muted-foreground border-border";
  }
}

export function formatEdgeTimestamp(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}
