import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Badge, Button, Card, CardContent } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { CheckOutcome, DevicePostureReport } from "../native";
import { GateStepIndicator } from "./GateStepIndicator";

function OutcomeIcon({ outcome }: { outcome: CheckOutcome }) {
  if (outcome === "PASS") {
    return <CheckCircle2 className="size-4 text-foreground shrink-0" />;
  }
  if (outcome === "WARN") {
    return <AlertTriangle className="size-4 text-muted-foreground shrink-0" />;
  }
  return <ShieldAlert className="size-4 text-destructive shrink-0" />;
}

function outcomeLabelKey(outcome: CheckOutcome): string {
  if (outcome === "PASS") return "fieldOps.native_status_pass";
  if (outcome === "WARN") return "fieldOps.native_status_warn";
  return "fieldOps.native_status_fail";
}

export function DeviceCheckScreen({
  report,
  isChecking,
  onRecheck,
  onContinue,
}: {
  report: DevicePostureReport | null;
  isChecking: boolean;
  onRecheck: () => void;
  onContinue: () => void;
}) {
  const { t } = useTranslation();
  const isBlocked = !report || report.overall === "BLOCK";

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <GateStepIndicator activeStep={1} />

      <main className="flex-1 w-full max-w-md mx-auto px-4 py-4 flex flex-col justify-between gap-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
              <ShieldCheck className="size-3.5" />
              <span>{t("fieldOps.native_app_title")}</span>
            </div>
            <h1 className="text-lg font-semibold tracking-tight">
              {t("fieldOps.native_device_check_title")}
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t("fieldOps.native_device_check_desc")}
            </p>
          </div>

          {report?.overall === "BLOCK" && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive flex items-start gap-2">
              <ShieldAlert className="size-4 shrink-0 mt-0.5" />
              <span>{t("fieldOps.native_device_blocked_banner")}</span>
            </div>
          )}

          {report?.overall === "WARN" && (
            <div className="rounded-md border border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground flex items-start gap-2">
              <AlertTriangle className="size-4 shrink-0 mt-0.5 text-foreground" />
              <span>{t("fieldOps.native_device_warned_banner")}</span>
            </div>
          )}

          <Card>
            <CardContent className="p-0 divide-y divide-border">
              {isChecking && !report ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  <span>{t("fieldOps.native_status_checking")}</span>
                </div>
              ) : (
                (report?.checks ?? []).map((item) => (
                  <div
                    key={item.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <OutcomeIcon outcome={item.outcome} />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-foreground leading-tight">
                          {t(item.labelKey)}
                        </p>
                        <p className="text-[11px] font-mono text-muted-foreground truncate mt-0.5">
                          {item.detail}
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant={item.outcome === "BLOCK" ? "destructive" : "outline"}
                      className="text-[10px] font-mono shrink-0"
                    >
                      {t(outcomeLabelKey(item.outcome))}
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex items-center gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1"
            disabled={isChecking}
            onClick={onRecheck}
          >
            {isChecking ? (
              <Loader2 className="size-3.5 mr-1.5 animate-spin" />
            ) : (
              <RefreshCw className="size-3.5 mr-1.5" />
            )}
            {t("fieldOps.native_device_recheck")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="flex-1"
            disabled={isChecking || isBlocked}
            onClick={onContinue}
          >
            {t("fieldOps.native_device_continue")}
          </Button>
        </div>
      </main>
    </div>
  );
}
