import * as React from "react";
import { useParams } from "@tanstack/react-router";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@k2net/ui";
import {
  AlertTriangle,
  Building2,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Phone,
  Receipt,
  ShieldCheck,
  Ticket,
} from "lucide-react";
import { toast } from "sonner";
import { PublicInvoicesTab, PublicOverviewTab, PublicTicketsTab } from "./PublicSelfCareTabs";
import type {
  PublicActivationReport,
  PublicPortalInfo,
  PublicSubscriberInvoice,
  PublicSubscriberOverview,
  PublicSubscriberTicket,
} from "../org/bss/self-care-types";

function getStorageKey(orgSlug: string) {
  return `k2net_selfcare_token:${orgSlug}`;
}

async function fetchPublicJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "omit", ...init });
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    const err = new Error(payload?.message || payload?.error || `HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return (await res.json()) as T;
}

function PublicOtpLoginCard({
  orgSlug,
  portalInfo,
  onAuthenticated,
}: {
  orgSlug: string;
  portalInfo: PublicPortalInfo;
  onAuthenticated: (token: string) => void;
}) {
  const { t } = useTranslation();
  const [phone, setPhone] = React.useState("");
  const [otpCode, setOtpCode] = React.useState("");
  const [otpRequested, setOtpRequested] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim()) return;
    setBusy(true);
    try {
      const res = await fetchPublicJson<{ message?: string }>(
        `/api/v1/public/self-care/${encodeURIComponent(orgSlug)}/auth/request-otp`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: phone.trim() }),
        }
      );
      setOtpRequested(true);
      toast.success(res.message || t("billing.sc_pub_otp_sent"));
    } catch (err: unknown) {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim() || !otpCode.trim()) return;
    setBusy(true);
    try {
      const res = await fetchPublicJson<{ sessionToken: string }>(
        `/api/v1/public/self-care/${encodeURIComponent(orgSlug)}/auth/verify-otp`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: phone.trim(), otpCode: otpCode.trim() }),
        }
      );
      onAuthenticated(res.sessionToken);
    } catch (err: unknown) {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="max-w-md mx-auto border-border/70 bg-card">
      <CardHeader className="space-y-2 border-b border-border/60 pb-4">
        <div className="flex items-center gap-2.5">
          {portalInfo.organizationLogoUrl ? (
            <img
              src={portalInfo.organizationLogoUrl}
              alt={portalInfo.organizationName}
              className="size-9 rounded-md object-contain border border-border/60"
            />
          ) : (
            <div className="size-9 rounded-md bg-muted flex items-center justify-center border border-border/60">
              <Building2 className="size-4 text-muted-foreground" />
            </div>
          )}
          <div className="min-w-0">
            <CardTitle className="text-sm font-semibold truncate">{portalInfo.organizationName}</CardTitle>
            <CardDescription className="text-xs">{t("billing.sc_pub_title")}</CardDescription>
          </div>
        </div>
        {portalInfo.welcomeMessage && (
          <p className="text-xs text-muted-foreground pt-1">{portalInfo.welcomeMessage}</p>
        )}
      </CardHeader>

      <CardContent className="pt-4 space-y-4">
        {!otpRequested ? (
          <form onSubmit={(e) => void handleRequestOtp(e)} className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("billing.sc_pub_phone_label")}</Label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0812-3456-7890"
                className="h-9 text-xs font-mono"
              />
            </div>
            <Button size="sm" type="submit" disabled={!phone.trim() || busy} className="w-full gap-1.5">
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <KeyRound className="size-3.5" />}
              {t("billing.sc_pub_request_otp_btn")}
            </Button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("billing.sc_pub_otp_code_label")}</Label>
              <Input
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="123456"
                maxLength={6}
                className="h-9 text-sm font-mono tracking-widest text-center"
              />
            </div>
            <div className="flex gap-2">
              <Button size="sm" type="button" variant="outline" onClick={() => setOtpRequested(false)} className="flex-1">
                {t("common.back")}
              </Button>
              <Button size="sm" type="submit" disabled={otpCode.trim().length < 6 || busy} className="flex-1 gap-1.5">
                {busy && <Loader2 className="size-3.5 animate-spin" />}
                {t("billing.sc_pub_verify_otp_btn")}
              </Button>
            </div>
          </form>
        )}

        <div className="rounded-md border border-border/60 bg-muted/20 p-3 text-[11px] text-muted-foreground space-y-1">
          <p>{t("billing.sc_pub_magic_hint")}</p>
          {portalInfo.supportHotline && (
            <div className="flex items-center gap-1.5 font-mono text-foreground pt-1">
              <Phone className="size-3" />
              <span>{portalInfo.supportHotline}</span>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function PublicSelfCarePortalPage() {
  const { t } = useTranslation();
  const params = useParams({ strict: false }) as { orgSlug?: string };
  const orgSlug = (params?.orgSlug || "").trim().toLowerCase();

  const [portalInfo, setPortalInfo] = React.useState<PublicPortalInfo | null>(null);
  const [infoLoading, setInfoLoading] = React.useState(true);
  const [infoError, setInfoError] = React.useState<string | null>(null);

  const [token, setToken] = React.useState<string>(() => {
    const queryToken = new URLSearchParams(window.location.search).get("token");
    if (queryToken && queryToken.trim()) {
      sessionStorage.setItem(getStorageKey(orgSlug), queryToken.trim());
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, document.title, cleanUrl);
      return queryToken.trim();
    }
    return sessionStorage.getItem(getStorageKey(orgSlug)) || "";
  });

  const [activeTab, setActiveTab] = React.useState<"overview" | "invoices" | "tickets">("overview");
  const [dataLoading, setDataLoading] = React.useState(false);
  const [workspaceError, setWorkspaceError] = React.useState<string | null>(null);
  const [overview, setOverview] = React.useState<PublicSubscriberOverview | null>(null);
  const [invoices, setInvoices] = React.useState<PublicSubscriberInvoice[]>([]);
  const [tickets, setTickets] = React.useState<PublicSubscriberTicket[]>([]);
  const [activationReports, setActivationReports] = React.useState<PublicActivationReport[]>([]);
  const [busyInvoiceId, setBusyInvoiceId] = React.useState<string | null>(null);
  const [busyReportId, setBusyReportId] = React.useState<string | null>(null);
  const [creatingTicket, setCreatingTicket] = React.useState(false);

  React.useEffect(() => {
    if (!orgSlug) {
      setInfoError(t("billing.sc_pub_not_found"));
      setInfoLoading(false);
      return;
    }
    let cancelled = false;
    setInfoLoading(true);
    fetchPublicJson<PublicPortalInfo>(`/api/v1/public/self-care/${encodeURIComponent(orgSlug)}/info`)
      .then((data) => {
        if (!cancelled) {
          setPortalInfo(data);
          setInfoError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setInfoError((err as Error)?.message || t("billing.sc_pub_not_found"));
        }
      })
      .finally(() => {
        if (!cancelled) setInfoLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orgSlug, t]);

  const loadSubscriberWorkspace = React.useCallback(async (activeToken: string) => {
    if (!activeToken) return;
    setDataLoading(true);
    setWorkspaceError(null);
    const headers = { "X-Subscriber-Token": activeToken };
    try {
      const [ov, invs, tks, reports] = await Promise.all([
        fetchPublicJson<PublicSubscriberOverview>("/api/v1/public/self-care/me/overview", { headers }),
        fetchPublicJson<PublicSubscriberInvoice[]>("/api/v1/public/self-care/me/invoices", { headers }),
        fetchPublicJson<PublicSubscriberTicket[]>("/api/v1/public/self-care/me/tickets", { headers }),
        fetchPublicJson<PublicActivationReport[]>("/api/v1/public/self-care/me/activation-reports", { headers }).catch(() => []),
      ]);
      setOverview(ov);
      setInvoices(invs);
      setTickets(tks);
      setActivationReports(reports);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 401 || status === 403) {
        sessionStorage.removeItem(getStorageKey(orgSlug));
        setToken("");
        setOverview(null);
        toast.error((err as Error)?.message || t("billing.sc_pub_session_expired"));
      } else {
        const msg = (err as Error)?.message || t("common.error_occurred");
        setWorkspaceError(msg);
        toast.error(msg);
      }
    } finally {
      setDataLoading(false);
    }
  }, [orgSlug, t]);

  React.useEffect(() => {
    if (token && portalInfo?.enabled) {
      void loadSubscriberWorkspace(token);
    }
  }, [token, portalInfo?.enabled, loadSubscriberWorkspace]);

  const handleAuthenticated = (newToken: string) => {
    sessionStorage.setItem(getStorageKey(orgSlug), newToken);
    setToken(newToken);
  };

  const handleSignOut = () => {
    sessionStorage.removeItem(getStorageKey(orgSlug));
    setToken("");
    setOverview(null);
    setInvoices([]);
    setTickets([]);
    setActivationReports([]);
  };

  const handleDownloadActivationReport = async (report: PublicActivationReport) => {
    setBusyReportId(report.id);
    try {
      const res = await fetch(
        `/api/v1/public/self-care/me/activation-reports/${encodeURIComponent(report.id)}/pdf`,
        {
          credentials: "omit",
          headers: { "X-Subscriber-Token": token },
        }
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") || "";
      const match = cd.match(/filename="?([^";]+)"?/i);
      const fileName =
        match?.[1] || `BAA-${report.contractNumber || report.id.slice(0, 8)}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    } finally {
      setBusyReportId(null);
    }
  };

  const handlePayOnline = async (inv: PublicSubscriberInvoice) => {
    if (inv.gatewayCheckoutUrl) {
      window.open(inv.gatewayCheckoutUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setBusyInvoiceId(inv.id);
    try {
      const updated = await fetchPublicJson<{ gatewayCheckoutUrl?: string | null }>(
        `/api/v1/public/self-care/me/invoices/${inv.id}/checkout`,
        {
          method: "POST",
          headers: { "X-Subscriber-Token": token },
        }
      );
      if (updated.gatewayCheckoutUrl) {
        window.open(updated.gatewayCheckoutUrl, "_blank", "noopener,noreferrer");
      }
      await loadSubscriberWorkspace(token);
    } catch (err: unknown) {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    } finally {
      setBusyInvoiceId(null);
    }
  };

  const handleCreateTicket = async (payload: { title: string; description: string; priority: string }) => {
    setCreatingTicket(true);
    try {
      const res = await fetchPublicJson<PublicSubscriberTicket>("/api/v1/public/self-care/me/tickets", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Subscriber-Token": token,
        },
        body: JSON.stringify(payload),
      });
      if (res.suppressedByOutage) {
        toast.info(
          t("billing.sc_pub_outage_suppressed_toast", {
            title: res.linkedOutageTitle || res.title,
            count: res.reportedCustomerCount ?? 1,
          })
        );
      } else {
        toast.success(t("billing.sc_pub_ticket_created_toast"));
      }
      await loadSubscriberWorkspace(token);
      return true;
    } catch (err: unknown) {
      toast.error((err as Error)?.message || t("common.error_occurred"));
      return false;
    } finally {
      setCreatingTicket(false);
    }
  };

  if (infoLoading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6 gap-2">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
        <p className="text-xs text-muted-foreground">{t("billing.sc_pub_loading")}</p>
      </div>
    );
  }

  if (infoError || !portalInfo) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
        <Card className="max-w-md w-full border-border/60 bg-card text-center p-8 space-y-3">
          <AlertTriangle className="size-8 text-destructive mx-auto" />
          <h1 className="text-base font-semibold">{infoError || t("billing.sc_pub_not_found")}</h1>
        </Card>
      </div>
    );
  }

  if (!portalInfo.enabled) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
        <Card className="max-w-md w-full border-border/60 bg-card text-center p-8 space-y-2">
          <AlertTriangle className="size-8 text-muted-foreground mx-auto" />
          <h1 className="text-base font-semibold">{portalInfo.organizationName}</h1>
          <p className="text-xs text-muted-foreground">{t("billing.sc_pub_disabled_desc")}</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground py-6 px-4">
      <div className="max-w-3xl mx-auto space-y-4">
        {!token ? (
          <PublicOtpLoginCard orgSlug={orgSlug} portalInfo={portalInfo} onAuthenticated={handleAuthenticated} />
        ) : dataLoading && !overview ? (
          <div className="py-20 flex flex-col items-center gap-2">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
            <p className="text-xs text-muted-foreground">{t("billing.sc_pub_loading")}</p>
          </div>
        ) : workspaceError && !overview ? (
          <Card className="max-w-md mx-auto border-border/70 bg-card text-center p-8 space-y-3">
            <AlertTriangle className="size-7 text-destructive mx-auto" />
            <p className="text-xs text-muted-foreground">{workspaceError}</p>
            <div className="flex items-center justify-center gap-2">
              <Button size="sm" variant="outline" onClick={handleSignOut}>
                {t("billing.sc_pub_sign_out")}
              </Button>
              <Button size="sm" onClick={() => void loadSubscriberWorkspace(token)}>
                {t("common.refresh")}
              </Button>
            </div>
          </Card>
        ) : overview ? (
          <>
            <Card className="border-border/70 bg-card">
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {overview.organizationLogoUrl ? (
                    <img
                      src={overview.organizationLogoUrl}
                      alt={overview.organizationName}
                      className="size-9 rounded-md object-contain border border-border/60"
                    />
                  ) : (
                    <div className="size-9 rounded-md bg-muted flex items-center justify-center border border-border/60">
                      <Building2 className="size-4 text-muted-foreground" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{overview.organizationName}</div>
                    <div className="text-[11px] font-mono text-muted-foreground">
                      {overview.maskedCustomerName} ({overview.maskedCustomerCode})
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {overview.supportHotline && (
                    <Badge variant="outline" className="text-[10px] font-mono gap-1">
                      <Phone className="size-3" />
                      {overview.supportHotline}
                    </Badge>
                  )}
                  <Button size="sm" variant="outline" onClick={handleSignOut} className="gap-1.5">
                    <LogOut className="size-3.5" />
                    {t("billing.sc_pub_sign_out")}
                  </Button>
                </div>
              </CardContent>
            </Card>

            <div className="flex items-center gap-1 rounded-md border border-border bg-muted/30 p-1">
              <Button
                size="sm"
                variant={activeTab === "overview" ? "secondary" : "ghost"}
                onClick={() => setActiveTab("overview")}
                className="flex-1 gap-1.5"
              >
                <LayoutDashboard className="size-3.5" />
                {t("billing.sc_pub_tab_overview")}
              </Button>
              <Button
                size="sm"
                variant={activeTab === "invoices" ? "secondary" : "ghost"}
                onClick={() => setActiveTab("invoices")}
                className="flex-1 gap-1.5"
              >
                <Receipt className="size-3.5" />
                {t("billing.sc_pub_tab_invoices")} ({invoices.length})
              </Button>
              <Button
                size="sm"
                variant={activeTab === "tickets" ? "secondary" : "ghost"}
                onClick={() => setActiveTab("tickets")}
                className="flex-1 gap-1.5"
              >
                <Ticket className="size-3.5" />
                {t("billing.sc_pub_tab_tickets")} ({tickets.length})
              </Button>
            </div>

            {activeTab === "overview" && (
              <PublicOverviewTab
                overview={overview}
                activationReports={activationReports}
                busyReportId={busyReportId}
                onDownloadReport={(r) => void handleDownloadActivationReport(r)}
                onJumpInvoices={() => setActiveTab("invoices")}
                onJumpTickets={() => setActiveTab("tickets")}
              />
            )}
            {activeTab === "invoices" && (
              <PublicInvoicesTab
                invoices={invoices}
                busyInvoiceId={busyInvoiceId}
                onPayOnline={(inv) => void handlePayOnline(inv)}
              />
            )}
            {activeTab === "tickets" && (
              <PublicTicketsTab
                tickets={tickets}
                allowSelfTicket={overview.allowSelfTicket}
                openCount={overview.openTicketsCount}
                maxOpenTickets={overview.maxOpenTickets}
                creating={creatingTicket}
                onCreateTicket={handleCreateTicket}
              />
            )}

            <div className="flex items-center justify-center gap-1.5 pt-2 text-[10px] text-muted-foreground">
              <ShieldCheck className="size-3.5" />
              <span>{t("billing.bss_public_secured_by")}</span>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
