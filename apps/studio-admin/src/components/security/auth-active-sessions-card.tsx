import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import {
  Fingerprint,
  History,
  Globe,
  Trash2,
  AlertTriangle,
  Monitor,
  Sparkles,
  Copy,
} from "lucide-react";
import {
  Button,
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
import { PermissionGuard, usePermissions } from "@/hooks/use-permissions";
import type { ActiveSession } from "@/hooks/useSecuritySettings";

export function AuthActiveSessionsCard({
  sessions,
  revokeSession,
  isRevokingSession,
}: {
  sessions: ActiveSession[];
  revokeSession: (sessionId: string) => Promise<void>;
  isRevokingSession: boolean;
}) {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canManageSecurity = canAccess("system.security.manage");

  const handleRevokeSession = useCallback(
    async (sessionId: string) => {
      try {
        await revokeSession(sessionId);
        toast.success(t("common.success"));
      } catch (error: unknown) {
        toast.error(error instanceof Error ? error.message : t("common.error"));
      }
    },
    [revokeSession, t]
  );

  const getSessionContextMenuGroups = (sessionItem: ActiveSession): ContextMenuGroupConfig[] => [
    {
      items: [
        {
          label: "Tanya AI Analisis Sesi Ini",
          icon: Sparkles,
          shortcut: "Ctrl+J",
          onClick: () => {
            window.dispatchEvent(
              new CustomEvent("k2net-ai-prompt-input", {
                detail: {
                  prompt: `Analisis aktivitas dan keabsahan sesi pengguna: "${sessionItem.username}" (IP: ${sessionItem.ipAddress}, Tenant: ${sessionItem.tenant || "System"}). Login: ${sessionItem.start}, Last access: ${sessionItem.lastAccess}. Identifikasi potensi ancaman keamanan atau anomali IP.`,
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
          label: "Salin Username",
          icon: Copy,
          shortcut: "Ctrl+C",
          onClick: () => {
            navigator.clipboard.writeText(sessionItem.username || "");
            toast.success(`Username ${sessionItem.username} disalin!`);
          },
        },
        {
          label: "Salin IP Address",
          icon: Globe,
          shortcut: "Alt+C",
          onClick: () => {
            navigator.clipboard.writeText(sessionItem.ipAddress || "");
            toast.success(`IP ${sessionItem.ipAddress} disalin!`);
          },
        },
        {
          label: "Salin Session ID",
          icon: Fingerprint,
          shortcut: "Alt+I",
          onClick: () => {
            navigator.clipboard.writeText(sessionItem.id || "");
            toast.success("Session ID disalin!");
          },
        },
      ],
    },
    ...(canManageSecurity
      ? [
          {
            items: [
              {
                label: t("security.terminate_session"),
                icon: Trash2,
                shortcut: "Del",
                onClick: () => handleRevokeSession(sessionItem.id),
              },
            ],
          },
        ]
      : []),
  ];

  const columns = useMemo<ColumnDef<ActiveSession, unknown>[]>(
    () => [
      {
        accessorKey: "username",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.session_user")} />
        ),
        cell: ({ row }) => (
          <div className="font-medium flex items-center gap-2 text-foreground">
            <Monitor className="w-3.5 h-3.5 text-muted-foreground" />
            <span>{row.original.username}</span>
          </div>
        ),
      },
      {
        accessorKey: "tenant",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Tenant / Organization" />
        ),
        cell: ({ row }) => (
          <span className="text-[10px] bg-muted border border-border px-2 py-0.5 rounded text-muted-foreground font-medium font-sans">
            {row.original.tenant || "System/Root"}
          </span>
        ),
      },
      {
        accessorKey: "ipAddress",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.session_ip")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-muted-foreground">{row.original.ipAddress}</span>
        ),
      },
      {
        accessorKey: "start",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.session_start")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-muted-foreground whitespace-nowrap">
            {new Date(row.original.start).toLocaleString("id-ID", { hour12: false })}
          </span>
        ),
      },
      {
        accessorKey: "lastAccess",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.session_last_access")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-muted-foreground whitespace-nowrap">
            {new Date(row.original.lastAccess).toLocaleString("id-ID", { hour12: false })}
          </span>
        ),
      },
      {
        accessorKey: "clients",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.session_client")} />
        ),
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.clients.map((client) => (
              <span
                key={client}
                className="text-[9px] bg-muted border border-border px-1.5 py-0.5 rounded font-mono text-muted-foreground"
              >
                {client}
              </span>
            ))}
          </div>
        ),
      },
      {
        id: "actions",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("common.actions")}
            className="justify-end"
          />
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <PermissionGuard permission="system.security.manage">
              <ActionTooltip label="Putus Sesi Pengguna" shortcut="Del">
                <Button
                  variant="destructive"
                  size="xs"
                  onClick={() => handleRevokeSession(row.original.id)}
                  disabled={isRevokingSession}
                  className="bg-rose-500/10 hover:bg-rose-500 hover:text-foreground border border-rose-500/20 text-rose-400 text-[11px] h-6 px-2 rounded-md transition-all gap-1"
                >
                  <Trash2 className="size-3" /> Revoke
                </Button>
              </ActionTooltip>
            </PermissionGuard>
          </div>
        ),
      },
    ],
    [t, handleRevokeSession, isRevokingSession]
  );

  return (
    <Card glowingEffect className="bg-card/40 border-border shadow-xl backdrop-blur-sm">
      <CardHeader className="border-b border-border/40 flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-foreground flex items-center gap-2">
            <History className="w-4 h-4 text-primary" /> Active SSO Sessions
          </CardTitle>
          <CardDescription className="text-muted-foreground text-xs">
            Real-time active single sign-on sessions on your tenant database and OAuth gateways.
          </CardDescription>
        </div>
        <span className="bg-primary/10 text-primary border border-primary/20 text-xs px-2.5 py-1 rounded-full font-mono font-medium">
          {sessions.length} Active Sessions
        </span>
      </CardHeader>
      <CardContent className="pt-6">
        <DataTable
          columns={columns}
          data={sessions}
          density="compact"
          stickyHeader
          showPagination
          pageSize={10}
          initialSorting={[{ id: "lastAccess", desc: true }]}
          renderRow={(session, rowEl) => (
            <UniversalContextMenu groups={getSessionContextMenuGroups(session)}>
              {rowEl}
            </UniversalContextMenu>
          )}
          emptyState={{
            title: "No active SSO sessions found on this server.",
          }}
        />

        <div className="mt-6 p-4 rounded-xl border border-rose-500/20 bg-rose-500/5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h5 className="text-xs font-semibold text-rose-400">Security Precaution</h5>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Revoking an active session will immediately invalidate the user&apos;s OIDC access tokens. They will be forced to log out and authenticate again upon their next client request. Use this tool only to neutralize compromised sessions or during security incidents.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
