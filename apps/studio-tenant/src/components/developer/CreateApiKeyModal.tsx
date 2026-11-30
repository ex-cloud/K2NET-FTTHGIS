import React, { useState } from "react";
import { X, Key, Shield, Calendar, Network } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { Button, Input, Label } from "@k2net/ui";

export interface CreateApiKeyFormValues {
  name: string;
  scopes: string[];
  expirationDays: number;
  allowedCidrs?: string;
}

interface CreateApiKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: CreateApiKeyFormValues) => void;
  isSubmitting: boolean;
}

const CANONICAL_SCOPES = [
  { id: "network:read", descKey: "settings.developer.scopes.network_read_desc" },
  { id: "network:write", descKey: "settings.developer.scopes.network_write_desc" },
  { id: "telemetry:read", descKey: "settings.developer.scopes.telemetry_read_desc" },
  { id: "customer:read", descKey: "settings.developer.scopes.customer_read_desc" },
  { id: "customer:write", descKey: "settings.developer.scopes.customer_write_desc" },
  { id: "projects:read", descKey: "settings.developer.scopes.projects_read_desc" },
  { id: "projects:write", descKey: "settings.developer.scopes.projects_write_desc" },
  { id: "coverage:read", descKey: "settings.developer.scopes.coverage_read_desc" },
  { id: "webhooks:read", descKey: "settings.developer.scopes.webhooks_read_desc" },
] as const;

const EXPIRATION_PRESETS = [
  { days: 7, labelKey: "settings.developer.days_7" },
  { days: 30, labelKey: "settings.developer.days_30" },
  { days: 60, labelKey: "settings.developer.days_60" },
  { days: 90, labelKey: "settings.developer.days_90" },
  { days: 180, labelKey: "settings.developer.days_180" },
  { days: 365, labelKey: "settings.developer.days_365" },
] as const;

export const CreateApiKeyModal: React.FC<CreateApiKeyModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  isSubmitting,
}) => {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    "network:read",
    "telemetry:read",
  ]);
  const [expirationDays, setExpirationDays] = useState<number>(90);
  const [allowedCidrs, setAllowedCidrs] = useState("");

  if (!isOpen) return null;

  const toggleScope = (scopeId: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scopeId)
        ? prev.filter((item) => item !== scopeId)
        : [...prev, scopeId],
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
    setSelectedScopes(["network:read", "telemetry:read"]);
    setExpirationDays(90);
    setAllowedCidrs("");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2">
            <Key className="size-4 text-primary" />
            <h3 className="text-sm font-semibold text-foreground">
              {t("settings.developer.create_key_btn")}
            </h3>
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
            <Label htmlFor="api-key-name" className="text-xs font-medium text-foreground">
              {t("settings.developer.key_name_label")}
            </Label>
            <Input
              id="api-key-name"
              type="text"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("settings.developer.key_name_placeholder")}
              className="h-8 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="api-key-expiry" className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Calendar className="size-3.5 text-muted-foreground" />
              {t("settings.developer.expiration_label")}
            </Label>
            <select
              id="api-key-expiry"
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
            <Label htmlFor="api-key-cidrs" className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Network className="size-3.5 text-muted-foreground" />
              {t("settings.developer.allowed_cidrs_label")}
            </Label>
            <Input
              id="api-key-cidrs"
              type="text"
              value={allowedCidrs}
              onChange={(event) => setAllowedCidrs(event.target.value)}
              placeholder={t("settings.developer.allowed_cidrs_placeholder")}
              className="h-8 font-mono text-xs"
            />
            <p className="text-[11px] text-muted-foreground">
              {t("settings.developer.allowed_cidrs_desc")}
            </p>
          </div>

          <div className="space-y-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Shield className="size-3.5 text-muted-foreground" />
              {t("settings.developer.scopes_label")}
            </span>
            <div className="max-h-52 space-y-1.5 overflow-y-auto rounded-lg border border-border bg-muted/20 p-2.5">
              {CANONICAL_SCOPES.map((scope) => {
                const isSelected = selectedScopes.includes(scope.id);
                return (
                  <label
                    key={scope.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-2 transition-colors ${
                      isSelected
                        ? "border-primary/40 bg-primary/5"
                        : "border-border bg-background hover:bg-muted/30"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleScope(scope.id)}
                      className="mt-0.5 rounded border-input text-primary focus:ring-ring"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-xs font-medium text-foreground">
                        {scope.id}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {t(scope.descKey)}
                      </div>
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
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
            >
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
