import React, { useState } from "react";
import { Calendar, Check, Copy, KeyRound, Network, Shield, X } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from "@k2net/ui";

export interface AllowedPatScope {
  id: string;
  category: string;
  mappedPermissions: string[];
}

export interface CreatePatPayload {
  name: string;
  scopes: string[];
  expirationDays: number;
  allowedCidrs?: string;
}

const SCOPE_DESC_MAP: Record<string, string> = {
  "network:read": "settings.developer.scopes.network_read_desc",
  "network:write": "settings.developer.scopes.network_write_desc",
  "telemetry:read": "settings.developer.scopes.telemetry_read_desc",
  "customer:read": "settings.developer.scopes.customer_read_desc",
  "customer:write": "settings.developer.scopes.customer_write_desc",
  "projects:read": "settings.developer.scopes.projects_read_desc",
  "projects:write": "settings.developer.scopes.projects_write_desc",
  "coverage:read": "settings.developer.scopes.coverage_read_desc",
  "webhooks:read": "settings.developer.scopes.webhooks_read_desc",
};

const EXPIRATION_PRESETS = [
  { days: 7, labelKey: "settings.developer.days_7" },
  { days: 30, labelKey: "settings.developer.days_30" },
  { days: 60, labelKey: "settings.developer.days_60" },
  { days: 90, labelKey: "settings.developer.days_90" },
  { days: 180, labelKey: "settings.developer.days_180" },
  { days: 365, labelKey: "settings.developer.days_365" },
] as const;

interface CreatePatModalProps {
  isOpen: boolean;
  allowedScopes: AllowedPatScope[];
  defaultScopes: string[];
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: CreatePatPayload) => void;
}

export const CreatePatModal: React.FC<CreatePatModalProps> = ({
  isOpen,
  allowedScopes,
  defaultScopes,
  isSubmitting,
  onClose,
  onSubmit,
}) => {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<string[]>(defaultScopes);
  const [expirationDays, setExpirationDays] = useState<number>(30);
  const [allowedCidrs, setAllowedCidrs] = useState("");

  React.useEffect(() => {
    if (isOpen) {
      setSelectedScopes(defaultScopes);
    }
  }, [isOpen, defaultScopes]);

  if (!isOpen) return null;

  const toggleScope = (scopeId: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scopeId) ? prev.filter((item) => item !== scopeId) : [...prev, scopeId],
    );
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || selectedScopes.length === 0) return;
    const trimmedCidrs = allowedCidrs.trim();
    onSubmit({
      name: name.trim(),
      scopes: selectedScopes,
      expirationDays,
      ...(trimmedCidrs ? { allowedCidrs: trimmedCidrs } : {}),
    });
    setName("");
    setExpirationDays(30);
    setAllowedCidrs("");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="space-y-0.5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <KeyRound className="size-4 text-primary" />
              {t("settings.pat.modal_title")}
            </h3>
            <p className="text-[11px] text-muted-foreground">
              {t("settings.pat.modal_desc")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onClose}
            aria-label={t("common.close")}
          >
            <X className="size-3.5" />
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="space-y-1.5">
            <Label htmlFor="pat-name" className="text-xs font-medium">
              {t("settings.developer.key_name_label")}
            </Label>
            <Input
              id="pat-name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("settings.developer.key_name_placeholder")}
              className="h-8 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pat-expiry" className="flex items-center gap-1.5 text-xs font-medium">
              <Calendar className="size-3.5 text-muted-foreground" />
              {t("settings.developer.expiration_label")}
            </Label>
            <select
              id="pat-expiry"
              value={expirationDays}
              onChange={(event) => setExpirationDays(Number(event.target.value))}
              className="flex h-8 w-full rounded-md border border-input bg-background px-3 py-1 text-xs text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {EXPIRATION_PRESETS.map((preset) => (
                <option key={preset.days} value={preset.days}>
                  {t(preset.labelKey)}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground">
              {t("settings.developer.mandatory_expiry_hint")}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pat-cidrs" className="flex items-center gap-1.5 text-xs font-medium">
              <Network className="size-3.5 text-muted-foreground" />
              {t("settings.developer.allowed_cidrs_label")}
            </Label>
            <Input
              id="pat-cidrs"
              value={allowedCidrs}
              onChange={(event) => setAllowedCidrs(event.target.value)}
              placeholder={t("settings.developer.allowed_cidrs_placeholder")}
              className="h-8 font-mono text-xs"
            />
          </div>

          <div className="space-y-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Shield className="size-3.5 text-muted-foreground" />
              {t("settings.developer.scopes_label")}
            </span>
            <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border border-border bg-muted/20 p-2.5">
              {allowedScopes.map((scope) => {
                const checked = selectedScopes.includes(scope.id);
                const descKey = SCOPE_DESC_MAP[scope.id];
                return (
                  <label
                    key={scope.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-2 transition-colors ${
                      checked
                        ? "border-primary/40 bg-primary/5"
                        : "border-border bg-background hover:bg-muted/30"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleScope(scope.id)}
                      className="mt-0.5 rounded border-input text-primary focus:ring-ring"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-xs font-medium text-foreground">
                        {scope.id}
                      </div>
                      {descKey && (
                        <div className="text-[11px] text-muted-foreground">
                          {t(descKey)}
                        </div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
            {selectedScopes.length === 0 && (
              <p className="text-[11px] text-destructive">
                {t("settings.developer.select_one_scope")}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting || !name.trim() || selectedScopes.length === 0}
            >
              {isSubmitting
                ? t("settings.developer.generating")
                : t("settings.developer.generate_key")}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface RevealPatModalProps {
  revealedToken: string | null;
  onClose: () => void;
}

export const RevealPatModal: React.FC<RevealPatModalProps> = ({ revealedToken, onClose }) => {
  const { t } = useTranslation();
  const [copiedSecret, setCopiedSecret] = useState(false);

  const handleCopyRevealed = async () => {
    if (!revealedToken) return;
    await navigator.clipboard.writeText(revealedToken);
    setCopiedSecret(true);
    toast.success(t("settings.developer.copied"));
  };

  return (
    <Dialog
      open={Boolean(revealedToken)}
      onOpenChange={(open) => {
        if (!open) {
          setCopiedSecret(false);
          onClose();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("settings.pat.token_label")}</DialogTitle>
          <DialogDescription>
            {t("settings.developer.plain_text_warning")}
          </DialogDescription>
        </DialogHeader>
        {revealedToken && (
          <div className="space-y-3">
            <div className="break-all rounded-md border border-border bg-muted/40 p-3 font-mono text-xs text-foreground">
              {revealedToken}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => void handleCopyRevealed()}
            >
              {copiedSecret ? (
                <>
                  <Check className="mr-1.5 size-3.5 text-primary" />
                  {t("settings.developer.copied")}
                </>
              ) : (
                <>
                  <Copy className="mr-1.5 size-3.5" />
                  {t("settings.developer.copy_btn")}
                </>
              )}
            </Button>
          </div>
        )}
        <DialogFooter>
          <Button type="button" size="sm" onClick={onClose}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

interface ConfirmPatActionModalProps {
  mode: "rotate" | "revoke";
  open: boolean;
  isPending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export const ConfirmPatActionModal: React.FC<ConfirmPatActionModalProps> = ({
  mode,
  open,
  isPending,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation();
  const isRevoke = mode === "revoke";
  return (
    <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isRevoke
              ? t("settings.developer.revoke_confirm_title")
              : t("settings.developer.rotate_confirm_title")}
          </DialogTitle>
          <DialogDescription>
            {isRevoke
              ? t("settings.developer.revoke_confirm_desc")
              : t("settings.developer.rotate_confirm_desc")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            variant={isRevoke ? "destructive" : "default"}
            size="sm"
            disabled={isPending}
            onClick={onConfirm}
          >
            {isPending
              ? t("common.processing")
              : isRevoke
                ? t("settings.developer.revoke_btn")
                : t("settings.developer.rotate_confirm_submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
