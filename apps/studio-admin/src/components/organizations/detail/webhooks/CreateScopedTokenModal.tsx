import { useState } from "react";
import {
  Button,
  Input,
  Label,
  Checkbox,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@k2net/ui";
import { KeyRound, CheckCircle2, Layers } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "@k2net/i18n";

interface CreateScopedTokenModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (data: { name: string; scopes: string[]; expiresInDays: number }) => Promise<void>;
}

const EXPIRY_PRESETS = [
  { key: "settings.developer.days_7", val: 7 },
  { key: "settings.developer.days_30", val: 30 },
  { key: "settings.developer.days_60", val: 60 },
  { key: "settings.developer.days_90", val: 90 },
  { key: "settings.developer.days_180", val: 180 },
  { key: "settings.developer.days_365", val: 365 },
] as const;

export function CreateScopedTokenModal({
  isOpen,
  onOpenChange,
  onCreate,
}: CreateScopedTokenModalProps) {
  const { t } = useTranslation();
  const [tokenName, setTokenName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    "coverage:read",
    "network:read",
  ]);
  const [expiryDays, setExpiryDays] = useState<number>(90);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const availableScopes = [
    {
      category: "Coverage & Projects",
      scopes: [
        {
          id: "coverage:read",
          label: "coverage:read",
          desc: t("settings.developer.scopes.coverage_read_desc"),
        },
        {
          id: "projects:read",
          label: "projects:read",
          desc: t("settings.developer.scopes.projects_read_desc"),
        },
        {
          id: "projects:write",
          label: "projects:write",
          desc: t("settings.developer.scopes.projects_write_desc"),
        },
      ],
    },
    {
      category: "Network & Telemetry",
      scopes: [
        {
          id: "network:read",
          label: "network:read",
          desc: t("settings.developer.scopes.network_read_desc"),
        },
        {
          id: "network:write",
          label: "network:write",
          desc: t("settings.developer.scopes.network_write_desc"),
        },
        {
          id: "telemetry:read",
          label: "telemetry:read",
          desc: t("settings.developer.scopes.telemetry_read_desc"),
        },
      ],
    },
    {
      category: "Subscribers & Webhooks",
      scopes: [
        {
          id: "customer:read",
          label: "customer:read",
          desc: t("settings.developer.scopes.customer_read_desc"),
        },
        {
          id: "customer:write",
          label: "customer:write",
          desc: t("settings.developer.scopes.customer_write_desc"),
        },
        {
          id: "webhooks:read",
          label: "webhooks:read",
          desc: t("settings.developer.scopes.webhooks_read_desc"),
        },
      ],
    },
  ];

  const toggleScope = (scopeId: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scopeId) ? prev.filter((s) => s !== scopeId) : [...prev, scopeId]
    );
  };

  const selectAllScopes = () => {
    const all = availableScopes.flatMap((c) => c.scopes.map((s) => s.id));
    setSelectedScopes(all);
  };

  const clearAllScopes = () => {
    setSelectedScopes([]);
  };

  const handleCreate = async () => {
    if (!tokenName.trim() || selectedScopes.length === 0) return;
    try {
      setIsSubmitting(true);
      await onCreate({
        name: tokenName.trim(),
        scopes: selectedScopes,
        expiresInDays: expiryDays,
      });
      onOpenChange(false);
      setTokenName("");
      setSelectedScopes(["coverage:read", "network:read"]);
      setExpiryDays(90);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl bg-card border-border shadow-lg p-6 space-y-4 max-h-[88vh] overflow-y-auto">
        <DialogHeader className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
              <KeyRound className="h-4.5 w-4.5" />
            </div>
            <div>
              <DialogTitle className="text-sm font-bold text-foreground">
                {t("settings.developer.create_key_btn")}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {t("settings.developer.api_keys_subtitle")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-foreground">
              {t("settings.developer.key_name_label")}
            </Label>
            <Input
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              placeholder={t("settings.developer.key_name_placeholder")}
              className="h-9 text-xs bg-background border-border text-foreground"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-foreground">
              {t("settings.developer.expiration_label")}
            </Label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {EXPIRY_PRESETS.map((item) => (
                <button
                  key={item.val}
                  type="button"
                  onClick={() => setExpiryDays(item.val)}
                  className={cn(
                    "p-2 rounded-lg border text-center text-xs transition-colors cursor-pointer",
                    expiryDays === item.val
                      ? "bg-primary/10 border-primary text-primary font-semibold"
                      : "bg-background border-border text-foreground hover:bg-muted"
                  )}
                >
                  {t(item.key)}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {t("settings.developer.mandatory_expiry_hint")}
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-primary" />
                <span>{t("settings.developer.scopes_label")}</span>
              </Label>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={selectAllScopes}
                  className="text-primary hover:underline cursor-pointer"
                >
                  {t("organizations.select_all")}
                </button>
                <span className="text-muted-foreground">•</span>
                <button
                  type="button"
                  onClick={clearAllScopes}
                  className="text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {t("common.reset")}
                </button>
              </div>
            </div>

            <div className="space-y-3 p-3 rounded-lg bg-background/50 border border-border">
              {availableScopes.map((cat) => (
                <div key={cat.category} className="space-y-1.5">
                  <div className="text-[11px] font-bold text-foreground/80 tracking-wide uppercase">
                    {cat.category}
                  </div>
                  <div className="grid grid-cols-1 gap-2 pl-1">
                    {cat.scopes.map((s) => {
                      const checked = selectedScopes.includes(s.id);
                      return (
                        <div
                          key={s.id}
                          onClick={() => toggleScope(s.id)}
                          className={cn(
                            "flex items-start gap-2.5 p-2 rounded-md border text-xs cursor-pointer transition-colors",
                            checked
                              ? "bg-primary/5 border-primary/40 text-foreground"
                              : "bg-card border-border/60 text-muted-foreground hover:bg-muted/40"
                          )}
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleScope(s.id)}
                            className="mt-0.5"
                          />
                          <div className="space-y-0.5">
                            <div className="font-mono font-semibold text-foreground text-xs">
                              {s.label}
                            </div>
                            <div className="text-[10px] text-muted-foreground">{s.desc}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter className="pt-2 sm:justify-between items-center gap-2">
          <span className="text-[11px] text-muted-foreground font-mono">
            {selectedScopes.length} / 9
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleCreate}
              disabled={!tokenName.trim() || selectedScopes.length === 0 || isSubmitting}
              className="gap-1.5"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                {isSubmitting
                  ? t("settings.developer.generating")
                  : t("settings.developer.generate_key")}
              </span>
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
