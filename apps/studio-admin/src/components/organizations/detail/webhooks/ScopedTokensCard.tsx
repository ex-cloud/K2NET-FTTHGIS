import { useState } from "react";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@k2net/ui";
import {
  KeyRound,
  Shield,
  AlertTriangle,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/hooks/use-permissions";
import type { ScopedToken } from "./types";
import { ScopedTokenRowItem } from "./ScopedTokenRowItem";
import { useTranslation } from "@k2net/i18n";

interface ScopedTokensCardProps {
  tokens: ScopedToken[];
  loadingTokens: boolean;
  onRevokeToken: (tokenId: string) => Promise<void>;
}

export function ScopedTokensCard({
  tokens,
  loadingTokens,
  onRevokeToken,
}: ScopedTokensCardProps) {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canManage = canAccess("system.organizations.webhooks.manage");

  const [tokenToRevoke, setTokenToRevoke] = useState<ScopedToken | null>(null);
  const [isRevoking, setIsRevoking] = useState(false);
  const [filterMode, setFilterMode] = useState<"active" | "all">("active");

  const isTokenRevoked = (item: ScopedToken) => Boolean(item.isRevoked || item.revoked);
  const activeTokens = tokens.filter((item) => !isTokenRevoked(item));
  const displayedTokens = filterMode === "active" ? activeTokens : tokens;

  const handleOpenRevoke = (id: string) => {
    const target = tokens.find((item) => item.id === id);
    if (target) {
      setTokenToRevoke(target);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!tokenToRevoke) return;
    try {
      setIsRevoking(true);
      await onRevokeToken(tokenToRevoke.id);
      setTokenToRevoke(null);
    } finally {
      setIsRevoking(false);
    }
  };

  return (
    <Card className="p-5 space-y-4 bg-card border-border shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-muted/60 border border-border flex items-center justify-center text-muted-foreground shrink-0 shadow-xs">
            <KeyRound className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xs font-bold text-foreground">Granular Scoped API Tokens</h3>
              <Badge variant="outline" className="border-border bg-muted text-muted-foreground text-[9px] font-mono">
                {t("security.tenant_api_inventory.legacy_badge")}
              </Badge>
              <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary text-[9px] font-mono">
                {activeTokens.length} ACTIVE
              </Badge>
              <Badge variant="outline" className="border-border text-muted-foreground text-[9px] font-mono gap-1">
                <Shield className="h-2.5 w-2.5 text-primary" />
                SHA-256 HASHED
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {t("security.tenant_api_inventory.legacy_notice")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {tokens.some((item) => item.isRevoked || item.revoked) && (
            <div className="flex items-center p-0.5 rounded-lg bg-background border border-border text-[11px]">
              <button
                type="button"
                onClick={() => setFilterMode("active")}
                className={cn(
                  "px-2 py-1 rounded-md transition-colors cursor-pointer",
                  filterMode === "active"
                    ? "bg-card text-foreground font-semibold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Active ({activeTokens.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("all")}
                className={cn(
                  "px-2 py-1 rounded-md transition-colors cursor-pointer",
                  filterMode === "all"
                    ? "bg-card text-foreground font-semibold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                All ({tokens.length})
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="space-y-2 pt-1">
        {loadingTokens && displayedTokens.length === 0 ? (
          <div className="divide-y divide-border/60 rounded-lg border border-border/80 overflow-hidden bg-background/30 animate-pulse">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-8 w-8 rounded-md bg-muted/70" />
                  <div className="space-y-1.5">
                    <div className="h-3.5 w-32 bg-muted/70 rounded" />
                    <div className="h-2.5 w-48 bg-muted/50 rounded" />
                  </div>
                </div>
                <div className="h-7 w-16 bg-muted/60 rounded" />
              </div>
            ))}
          </div>
        ) : displayedTokens.length === 0 ? (
          <div className="p-6 rounded-lg border border-dashed border-border bg-background/50 text-center space-y-2">
            <KeyRound className="h-6 w-6 text-muted-foreground mx-auto" />
            <div className="text-xs font-medium text-foreground">
              {filterMode === "active" ? "No active Legacy Scoped Tokens" : "No Legacy Scoped Tokens"}
            </div>
          </div>
        ) : (
          <div
            className={cn(
              "divide-y divide-border/60 rounded-lg border border-border/80 overflow-hidden bg-background/30 transition-opacity duration-300",
              loadingTokens && "opacity-60 pointer-events-none"
            )}
          >
            {displayedTokens.map((token) => (
              <ScopedTokenRowItem
                key={token.id}
                token={token}
                canManage={canManage}
                isRevoking={isRevoking && tokenToRevoke?.id === token.id}
                onRevoke={handleOpenRevoke}
              />
            ))}
          </div>
        )}
      </div>

      {/* Confirmation Dialog for Revoking Legacy Token */}
      <Dialog open={Boolean(tokenToRevoke)} onOpenChange={(open) => !open && setTokenToRevoke(null)}>
        <DialogContent className="max-w-md bg-card border-border shadow-xl p-5 space-y-4">
          <DialogHeader className="space-y-2">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-destructive/10 border border-destructive/20 flex items-center justify-center text-destructive shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-sm font-bold text-foreground">
                  Revoke Legacy Scoped API Token?
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  {t("organizations.webhook_permanent_warning")}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {tokenToRevoke && (
            <div className="p-3 rounded-lg bg-background/60 border border-border/70 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Token Name:</span>
                <span className="font-semibold text-foreground">{tokenToRevoke.name}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Token Prefix:</span>
                <span className="font-mono text-foreground font-medium">
                  {tokenToRevoke.tokenPrefix}...{tokenToRevoke.tokenLast4}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Scope Count:</span>
                <span className="font-semibold text-primary">{tokenToRevoke.scopes.length} Scopes</span>
              </div>
            </div>
          )}

          <DialogFooter className="pt-2 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTokenToRevoke(null)}
              disabled={isRevoking}
              className="cursor-pointer"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleConfirmRevoke}
              disabled={isRevoking}
              className="gap-1.5 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{isRevoking ? t("security.tenant_api_inventory.modal_revoking") : "Revoke"}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
