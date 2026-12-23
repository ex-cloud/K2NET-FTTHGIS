import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  Input,
  Badge,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { FlaskConical, CheckCircle2, Search, Check, Building2, Package } from "lucide-react";
import { useOrganizations } from "@/hooks/useOrganizations";
import type {
  PlatformPackageItem,
  GrantPackagePayload,
} from "@/hooks/usePlatformPackages";

export interface GrantPackageModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPackage?: PlatformPackageItem | null;
  packages: PlatformPackageItem[];
  onGrant: (payload: GrantPackagePayload) => Promise<void>;
}

function formatPackageDeltaSummary(pkg: PlatformPackageItem): string | null {
  const parts: string[] = [];
  if (pkg.quotaDeltaOlt && pkg.quotaDeltaOlt > 0) parts.push(`+${pkg.quotaDeltaOlt} OLT`);
  if (pkg.quotaDeltaOdp && pkg.quotaDeltaOdp > 0) parts.push(`+${pkg.quotaDeltaOdp} ODP`);
  if (pkg.quotaDeltaStorageGb && pkg.quotaDeltaStorageGb > 0) parts.push(`+${pkg.quotaDeltaStorageGb} GB`);
  if (pkg.quotaDeltaCustomers && pkg.quotaDeltaCustomers > 0) parts.push(`+${pkg.quotaDeltaCustomers.toLocaleString()} SUB`);
  if (pkg.quotaDeltaPops && pkg.quotaDeltaPops > 0) parts.push(`+${pkg.quotaDeltaPops} POP`);
  if (pkg.quotaDeltaRadiusNas && pkg.quotaDeltaRadiusNas > 0) parts.push(`+${pkg.quotaDeltaRadiusNas} NAS`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

interface SearchableOrgPickerProps {
  organizations: Array<{ id?: string; name: string; slug: string }>;
  selectedOrgId: string;
  onSelect: (orgId: string) => void;
}

function SearchableOrgPicker({ organizations, selectedOrgId, onSelect }: SearchableOrgPickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = React.useState("");

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return organizations;
    return organizations.filter(
      (org) => org.name.toLowerCase().includes(q) || org.slug.toLowerCase().includes(q)
    );
  }, [organizations, query]);

  return (
    <div className="space-y-1.5">
      <label className="block font-medium text-foreground">
        {t("packages.grant_modal.org_select_label")}
      </label>
      <div className="relative">
        <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("packages.grant_modal.org_search_placeholder")}
          className="h-7 pl-8 text-xs bg-muted/20 border-border"
        />
      </div>
      <div className="max-h-28 overflow-y-auto rounded-md border border-border bg-background/60 divide-y divide-border/50">
        {filtered.length === 0 ? (
          <div className="px-3 py-2 text-[11px] text-muted-foreground">
            {t("packages.grant_modal.org_search_empty")}
          </div>
        ) : (
          filtered.map((org) => {
            const value = org.id || org.slug;
            const active = selectedOrgId === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => onSelect(value)}
                className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 transition-colors ${
                  active ? "bg-primary/10 text-foreground" : "hover:bg-muted/40 text-muted-foreground"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Building2 className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate font-medium text-foreground">{org.name}</span>
                  <span className="font-mono text-[10px] text-muted-foreground shrink-0">({org.slug})</span>
                </span>
                {active && <Check className="size-3.5 text-primary shrink-0" />}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

interface SearchablePackagePickerProps {
  packages: PlatformPackageItem[];
  selectedPackageCode: string;
  lockedInitial: boolean;
  onUnlock: () => void;
  onSelect: (pkg: PlatformPackageItem) => void;
}

function SearchablePackagePicker({
  packages,
  selectedPackageCode,
  lockedInitial,
  onUnlock,
  onSelect,
}: SearchablePackagePickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = React.useState("");

  const selectedPkg = React.useMemo(
    () => packages.find((p) => p.packageCode === selectedPackageCode) ?? null,
    [packages, selectedPackageCode]
  );

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return packages;
    return packages.filter(
      (pkg) =>
        pkg.packageCode.toLowerCase().includes(q) ||
        pkg.packageName.toLowerCase().includes(q) ||
        String(pkg.category).toLowerCase().includes(q)
    );
  }, [packages, query]);

  if (lockedInitial && selectedPkg) {
    const deltaText = formatPackageDeltaSummary(selectedPkg);
    return (
      <div className="space-y-1.5">
        <label className="block font-medium text-foreground">
          {t("packages.grant_modal.package_select_label")}
        </label>
        <div className="rounded-md border border-primary/30 bg-primary/5 p-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5">
              <Package className="size-3.5 text-primary shrink-0" />
              <span className="font-medium text-foreground truncate">{selectedPkg.packageName}</span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-mono text-[10px] text-muted-foreground">{selectedPkg.packageCode}</span>
              {deltaText && (
                <Badge variant="outline" className="text-[10px] font-mono py-0 px-1.5">
                  {deltaText}
                </Badge>
              )}
            </div>
          </div>
          <Button type="button" variant="outline" size="xs" onClick={onUnlock} className="shrink-0">
            {t("packages.grant_modal.btn_change_package")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <label className="block font-medium text-foreground">
        {t("packages.grant_modal.package_select_label")}
      </label>
      <div className="relative">
        <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("packages.grant_modal.package_search_placeholder")}
          className="h-7 pl-8 text-xs bg-muted/20 border-border"
        />
      </div>
      <div className="max-h-40 overflow-y-auto rounded-md border border-border bg-background/60 divide-y divide-border/50">
        {filtered.length === 0 ? (
          <div className="px-3 py-2 text-[11px] text-muted-foreground">
            {t("packages.grant_modal.package_search_empty")}
          </div>
        ) : (
          filtered.map((pkg) => {
            const active = selectedPackageCode === pkg.packageCode;
            const deltaText = formatPackageDeltaSummary(pkg);
            return (
              <button
                key={pkg.packageCode}
                type="button"
                onClick={() => onSelect(pkg)}
                className={`w-full px-2.5 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                  active ? "bg-primary/10 text-foreground" : "hover:bg-muted/40 text-muted-foreground"
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="truncate font-medium text-foreground">{pkg.packageName}</div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono text-[10px] text-muted-foreground">{pkg.packageCode}</span>
                    {deltaText && (
                      <span className="font-mono text-[10px] px-1.5 py-0 rounded bg-muted text-foreground border border-border/60">
                        {deltaText}
                      </span>
                    )}
                  </div>
                </div>
                {active && <Check className="size-3.5 text-primary shrink-0" />}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export function GrantPackageModal({
  open,
  onOpenChange,
  initialPackage,
  packages,
  onGrant,
}: GrantPackageModalProps) {
  const { t } = useTranslation();
  const { organizations = [] } = useOrganizations();

  const [selectedOrgId, setSelectedOrgId] = React.useState<string>("");
  const [selectedPackageCode, setSelectedPackageCode] = React.useState<string>("");
  const [lockedInitialPackage, setLockedInitialPackage] = React.useState<boolean>(false);
  const [durationDays, setDurationDays] = React.useState<number>(14);
  const [notes, setNotes] = React.useState<string>("");
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      if (initialPackage) {
        setSelectedPackageCode(initialPackage.packageCode);
        setLockedInitialPackage(true);
      } else if (packages.length > 0) {
        setSelectedPackageCode(packages[0].packageCode);
        setLockedInitialPackage(false);
      }
      if (organizations.length > 0) {
        const activeOrg = organizations.find((o) => o.id);
        if (activeOrg?.id) setSelectedOrgId(activeOrg.id);
      }
      setNotes("");
    }
  }, [initialPackage, packages, organizations, open]);

  const selectedPackageObj = React.useMemo(
    () => packages.find((p) => p.packageCode === selectedPackageCode) ?? null,
    [packages, selectedPackageCode]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrgId || !selectedPackageCode) return;

    setSubmitting(true);
    try {
      await onGrant({
        organizationId: selectedOrgId,
        packageId: selectedPackageObj?.id || undefined,
        packageCode: selectedPackageCode,
        durationDays,
        notes: notes.trim() || undefined,
      });
      onOpenChange(false);
    } catch (err) {
      console.error("Failed to grant package", err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-card border-border text-foreground">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="size-8 rounded-md bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <FlaskConical className="size-4" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold text-foreground">
                {t("packages.grant_modal.title")}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {t("packages.grant_modal.subtitle")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3 py-2 text-xs">
          <SearchableOrgPicker
            organizations={organizations}
            selectedOrgId={selectedOrgId}
            onSelect={setSelectedOrgId}
          />

          <SearchablePackagePicker
            packages={packages}
            selectedPackageCode={selectedPackageCode}
            lockedInitial={lockedInitialPackage}
            onUnlock={() => setLockedInitialPackage(false)}
            onSelect={(pkg) => setSelectedPackageCode(pkg.packageCode)}
          />

          <div>
            <label className="block font-medium mb-1 text-foreground">
              {t("packages.grant_modal.duration_label")}
            </label>
            <select
              value={durationDays}
              onChange={(e) => setDurationDays(Number(e.target.value))}
              className="w-full h-8 rounded-md border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium"
            >
              <option value={7}>{t("packages.grant_modal.duration_7d")}</option>
              <option value={14}>{t("packages.grant_modal.duration_14d")}</option>
              <option value={30}>{t("packages.grant_modal.duration_30d")}</option>
            </select>
          </div>

          <div>
            <label className="block font-medium mb-1 text-foreground">
              {t("packages.grant_modal.notes_label")}
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("packages.grant_modal.notes_placeholder")}
              className="w-full rounded-md border border-border bg-muted/20 px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <DialogFooter className="pt-3 border-t border-border flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="h-7 px-2.5 text-xs font-medium"
            >
              {t("packages.edit_modal.cancel_btn")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting || !selectedOrgId || !selectedPackageCode}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              <CheckCircle2 className="size-3.5" />
              {t("packages.grant_modal.btn_submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
