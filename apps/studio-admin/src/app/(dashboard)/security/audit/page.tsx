import { useState } from "react";
import {
  Button,
  Input,
  PageHero,
  PageLayout,
  ActionTooltip,
} from "@k2net/ui";
import {
  History,
  Save,
  RefreshCw,
  Database,
  Clock,
  Play,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { useSystemSettings } from "@/hooks/useSystemSettings";
import { SystemSecurityWrapper } from "@/components/page-guards/system-security-wrapper";
import { SettingsSection, SettingsFormRow } from "@/components/settings";
import { toast } from "sonner";

function MinioDrainTestCard({
  handleTestDrain,
  isTestingEmail,
  smtpDrainResult,
}: {
  handleTestDrain: () => void;
  isTestingEmail: boolean;
  smtpDrainResult: { success: boolean; message: string } | null;
}) {
  const { t } = useTranslation();

  return (
    <div className="bg-muted/10 border border-dashed border-border/80 p-6 rounded-xl space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Play className="size-4 text-primary" />
            {t("security.audit_policy.drain_test_title")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("security.audit_policy.drain_test_desc")}
          </p>
        </div>
        <ActionTooltip
          label={t("security.audit_policy.drain_test_title")}
          shortcut="Alt+T"
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleTestDrain}
            disabled={isTestingEmail}
            className="h-7 px-2.5 text-xs font-medium gap-1.5 shrink-0 cursor-pointer"
          >
            {isTestingEmail ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : (
              <Play className="size-3.5" />
            )}
            {t("security.audit_policy.drain_test_btn")}
          </Button>
        </ActionTooltip>
      </div>

      {smtpDrainResult && (
        <div
          className={`p-4 rounded-lg border text-xs font-mono flex items-start gap-3 transition-all ${
            smtpDrainResult.success
              ? "bg-primary/10 text-primary border-primary/20"
              : "bg-destructive/10 text-destructive border-destructive/20"
          }`}
        >
          {smtpDrainResult.success ? (
            <CheckCircle2 className="size-4 text-primary shrink-0 mt-0.5" />
          ) : (
            <XCircle className="size-4 text-destructive shrink-0 mt-0.5" />
          )}
          <div className="space-y-1">
            <p className="font-semibold">
              {smtpDrainResult.success
                ? t("security.audit_policy.drain_ok_badge")
                : t("security.audit_policy.drain_fail_badge")}
            </p>
            <p className="opacity-90">{smtpDrainResult.message}</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SecurityAuditLogsPage() {
  const { t } = useTranslation();
  const {
    settings,
    loading,
    updateSettings,
    isUpdating,
    testEmail,
    isTestingEmail,
    refresh,
  } = useSystemSettings();
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [smtpDrainResult, setSmtpDrainResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  const getValue = (key: string, defaultValue: string = ""): string => {
    if (formValues[key] !== undefined) return formValues[key];
    const dbVal = settings.find((s) => s.key === key)?.value;
    return dbVal !== undefined ? dbVal : defaultValue;
  };

  const handleInputChange = (key: string, value: string) => {
    setFormValues((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    const keysToSave: Record<string, string> = {
      audit_log_retention_days: getValue("audit_log_retention_days", "90"),
      minio_log_drain_bucket: getValue("minio_log_drain_bucket", "db-backups"),
      log_archival_cron: getValue("log_archival_cron", "0 0 * * *"),
      cors_allowed_origins: getValue(
        "cors_allowed_origins",
        "https://system-gis.kdua.net,https://ops.kdua.net"
      ),
      kong_rate_limit_per_minute: getValue(
        "kong_rate_limit_per_minute",
        "120"
      ),
    };

    try {
      await updateSettings(keysToSave);
      toast.success(t("security.audit_policy.toast_saved"));
    } catch (e: unknown) {
      const err = e as Error;
      toast.error(err.message || t("security.audit_policy.toast_save_failed"));
    }
  };

  const handleTestDrain = async () => {
    const host = getValue("smtp_host", "mail.kdua.net");
    const port = parseInt(getValue("smtp_port", "587"), 10);
    if (!host || !port) {
      toast.error(t("security.audit_policy.toast_smtp_required"));
      return;
    }
    setSmtpDrainResult(null);
    try {
      const res = await testEmail({ host, port });
      setSmtpDrainResult({
        success: true,
        message: res.message || t("security.audit_policy.toast_drain_ok"),
      });
      toast.success(t("security.audit_policy.toast_drain_ok"));
    } catch (e: unknown) {
      const err = e as Error;
      setSmtpDrainResult({
        success: false,
        message: err.message || t("security.audit_policy.toast_drain_failed"),
      });
      toast.error(t("security.audit_policy.toast_drain_failed"));
    }
  };

  return (
    <SystemSecurityWrapper>
      <PageLayout variant="workspace" spaceY="space-y-6">
        <PageHero
          icon={History}
          eyebrow={t("security.audit_policy.eyebrow")}
          title={t("security.audit_policy.title")}
          subtitle={t("security.audit_policy.subtitle")}
          actions={
            <div className="flex items-center gap-2 shrink-0">
              <ActionTooltip
                label={t("security.audit_policy.reload_tooltip")}
                shortcut="R"
              >
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => refresh()}
                  disabled={loading}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
                >
                  <RefreshCw
                    className={`size-3.5 ${loading ? "animate-spin" : ""}`}
                  />
                  {t("common.reload")}
                </Button>
              </ActionTooltip>
              <ActionTooltip
                label={t("security.audit_policy.save_tooltip")}
                shortcut="Ctrl+S"
              >
                <Button
                  size="sm"
                  onClick={handleSave}
                  disabled={isUpdating || loading}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
                >
                  {isUpdating ? (
                    <RefreshCw className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5" />
                  )}
                  {t("common.save_changes")}
                </Button>
              </ActionTooltip>
            </div>
          }
        />

        <div className="space-y-8 pb-16">
          <SettingsSection
            title={t("security.audit_policy.retention_title")}
            description={t("security.audit_policy.retention_desc")}
          >
            <SettingsFormRow
              label={t("security.audit_policy.retention_days_label")}
              description={t("security.audit_policy.retention_days_desc")}
              divider={false}
            >
              <div className="flex items-center gap-2">
                <Clock className="size-4 text-primary shrink-0" />
                <Input
                  type="number"
                  min={7}
                  max={365}
                  value={getValue("audit_log_retention_days", "90")}
                  onChange={(e) =>
                    handleInputChange("audit_log_retention_days", e.target.value)
                  }
                  className="bg-background/80 border-border text-foreground text-xs w-28 text-right focus:border-primary"
                />
                <span className="text-xs text-muted-foreground font-medium">
                  {t("common.days")}
                </span>
              </div>
            </SettingsFormRow>
          </SettingsSection>

          <SettingsSection
            title={t("security.audit_policy.minio_title")}
            description={t("security.audit_policy.minio_desc")}
          >
            <SettingsFormRow
              label={t("security.audit_policy.minio_bucket_label")}
              description={t("security.audit_policy.minio_bucket_desc")}
            >
              <div className="flex items-center gap-2">
                <Database className="size-4 text-primary shrink-0" />
                <Input
                  type="text"
                  value={getValue("minio_log_drain_bucket", "db-backups")}
                  onChange={(e) =>
                    handleInputChange("minio_log_drain_bucket", e.target.value)
                  }
                  placeholder="db-backups"
                  className="bg-background/80 border-border text-foreground text-xs w-48 font-mono focus:border-primary"
                />
              </div>
            </SettingsFormRow>

            <SettingsFormRow
              label={t("security.audit_policy.minio_cron_label")}
              description={t("security.audit_policy.minio_cron_desc")}
              divider={false}
            >
              <Input
                type="text"
                value={getValue("log_archival_cron", "0 0 * * *")}
                onChange={(e) =>
                  handleInputChange("log_archival_cron", e.target.value)
                }
                placeholder="0 0 * * *"
                className="bg-background/80 border-border text-foreground text-xs w-40 font-mono focus:border-primary"
              />
            </SettingsFormRow>
          </SettingsSection>

          <SettingsSection
            title={t("security.audit_policy.cors_title")}
            description={t("security.audit_policy.cors_desc")}
          >
            <SettingsFormRow
              label={t("security.audit_policy.cors_origins_label")}
              description={t("security.audit_policy.cors_origins_desc")}
            >
              <Input
                type="text"
                value={getValue(
                  "cors_allowed_origins",
                  "https://system-gis.kdua.net,https://ops.kdua.net"
                )}
                onChange={(e) =>
                  handleInputChange("cors_allowed_origins", e.target.value)
                }
                placeholder="https://system-gis.kdua.net,https://ops.kdua.net"
                className="bg-background/80 border-border text-foreground text-xs w-full max-w-md font-mono focus:border-primary"
              />
            </SettingsFormRow>

            <SettingsFormRow
              label={t("security.audit_policy.cors_rate_limit_label")}
              description={t("security.audit_policy.cors_rate_limit_desc")}
              divider={false}
            >
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={10}
                  max={10000}
                  value={getValue("kong_rate_limit_per_minute", "120")}
                  onChange={(e) =>
                    handleInputChange(
                      "kong_rate_limit_per_minute",
                      e.target.value
                    )
                  }
                  className="bg-background/80 border-border text-foreground text-xs w-28 text-right focus:border-primary"
                />
                <span className="text-xs text-muted-foreground font-medium">
                  req/min
                </span>
              </div>
            </SettingsFormRow>
          </SettingsSection>

          <MinioDrainTestCard
            handleTestDrain={handleTestDrain}
            isTestingEmail={isTestingEmail}
            smtpDrainResult={smtpDrainResult}
          />
        </div>
      </PageLayout>
    </SystemSecurityWrapper>
  );
}
