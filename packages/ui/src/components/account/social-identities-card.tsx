import * as React from "react";
import { Link2, CheckCircle2, KeyRound, ShieldCheck } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "../card";
import { Badge } from "../badge";
import { AccountLabels, SocialIdentityData } from "./account-types";

export interface SocialIdentitiesCardProps {
  linkedProviders?: string[];
  socialIdentities?: SocialIdentityData[];
  labels?: AccountLabels;
  isLoading?: boolean;
}

function formatIdentityDetail(identity?: SocialIdentityData): string | null {
  if (!identity) return null;
  const userName = identity.userName?.trim();
  const userId = identity.userId?.trim();
  if (userName && userId && userName !== userId) {
    const formattedName = userName.includes("@") ? userName : `@${userName}`;
    return `${formattedName} (ID: ${userId})`;
  }
  if (userName) {
    return userName.includes("@") ? userName : `@${userName}`;
  }
  if (userId) {
    return `ID: ${userId}`;
  }
  return null;
}

export function SocialIdentitiesCard({
  linkedProviders = [],
  socialIdentities = [],
  labels,
  isLoading = false,
}: SocialIdentitiesCardProps) {
  const googleIdentity = socialIdentities.find((id) => id.provider.toLowerCase().includes("google"));
  const githubIdentity = socialIdentities.find((id) => id.provider.toLowerCase().includes("github"));
  const corporateSsoIdentity = socialIdentities.find(
    (id) =>
      id.provider.toLowerCase().startsWith("sso-") ||
      id.provider.toLowerCase().includes("keycloak") ||
      id.provider.toLowerCase().includes("oidc")
  );

  const isGoogleLinked =
    Boolean(googleIdentity) || linkedProviders.some((p) => p.toLowerCase().includes("google"));
  const isGithubLinked =
    Boolean(githubIdentity) || linkedProviders.some((p) => p.toLowerCase().includes("github"));
  const linkedCorporateSso =
    corporateSsoIdentity?.provider ||
    linkedProviders.find(
      (p) =>
        p.toLowerCase().startsWith("sso-") ||
        p.toLowerCase().includes("keycloak") ||
        p.toLowerCase().includes("oidc")
    );
  const isCorporateSsoLinked = Boolean(linkedCorporateSso);

  const googleDetail = formatIdentityDetail(googleIdentity);
  const githubDetail = formatIdentityDetail(githubIdentity);
  const corporateSsoDetail = formatIdentityDetail(corporateSsoIdentity);

  const linkedText = labels?.connectedBadge || "Linked";
  const notLinkedText = labels?.socialNotLinkedBadge || "Not Linked";

  return (
    <Card className="border border-border/80 bg-card">
      <CardHeader className="pb-4">
        <CardTitle className="text-base font-semibold flex items-center gap-2">
          <Link2 className="size-4 text-muted-foreground" />
          {labels?.socialTitle || "Sign-in Methods & Connected Identities"}
        </CardTitle>
        <CardDescription className="text-xs text-muted-foreground">
          {labels?.socialDesc ||
            "Read-only overview of external identity providers linked to your verified account email."}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3" aria-busy={isLoading}>
        {/* Transparent Verified Email Bridge Notice (ADR-0015 / Pola 1 Anti-Bug-Bounty) */}
        <div className="flex items-start gap-2.5 rounded-lg border border-border/80 bg-muted/40 p-3">
          <ShieldCheck className="size-4 text-primary shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-foreground">
              {labels?.socialBridgeNoticeTitle || "Verified Email Authentication Bridge"}
            </p>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {labels?.socialBridgeNoticeDesc ||
                "Social sign-in (Google / GitHub) verifies ownership of your account email and is governed by your organization's security policy (Allow Social Login) and account MFA."}
            </p>
          </div>
        </div>

        {/* Enterprise / Corporate SSO Provider (Dynamic OIDC / SAML) */}
        <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border/80 bg-background/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-card">
              <KeyRound className="size-4 text-foreground" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs font-semibold text-foreground">
                  {labels?.socialCorpSsoTitle || "Organization Single Sign-On"}{" "}
                  {linkedCorporateSso ? `(${linkedCorporateSso})` : "(OIDC / SAML 2.0)"}
                </h4>
                {isCorporateSsoLinked && corporateSsoDetail && (
                  <span className="inline-flex items-center rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                    {corporateSsoDetail}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {labels?.socialCorpSsoDesc ||
                  "Sign in with your organization's federated Single Sign-On identity provider (OIDC / SAML 2.0)."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isCorporateSsoLinked ? (
              <Badge
                variant="outline"
                className="border-primary/30 bg-primary/10 text-primary text-xs font-medium gap-1 px-2.5 py-1"
              >
                <CheckCircle2 className="size-3" />
                <span>{linkedText}</span>
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="border-border text-muted-foreground text-xs font-normal px-2.5 py-1"
              >
                <span>{notLinkedText}</span>
              </Badge>
            )}
          </div>
        </div>

        {/* Google Provider */}
        <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border/80 bg-background/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-card">
              <svg className="size-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs font-semibold text-foreground">Google</h4>
                {isGoogleLinked && googleDetail && (
                  <span className="inline-flex items-center rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                    {googleDetail}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {labels?.socialGoogleDesc || "Sign in with your verified Google / Google Workspace account."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isGoogleLinked ? (
              <Badge
                variant="outline"
                className="border-primary/30 bg-primary/10 text-primary text-xs font-medium gap-1 px-2.5 py-1"
              >
                <CheckCircle2 className="size-3" />
                <span>{linkedText}</span>
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="border-border text-muted-foreground text-xs font-normal px-2.5 py-1"
              >
                <span>{notLinkedText}</span>
              </Badge>
            )}
          </div>
        </div>

        {/* GitHub Provider */}
        <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border/80 bg-background/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-card">
              <svg className="size-4 fill-current text-foreground" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs font-semibold text-foreground">GitHub</h4>
                {isGithubLinked && githubDetail && (
                  <span className="inline-flex items-center rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                    {githubDetail}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {labels?.socialGithubDesc || "Sign in with your verified GitHub developer identity."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isGithubLinked ? (
              <Badge
                variant="outline"
                className="border-primary/30 bg-primary/10 text-primary text-xs font-medium gap-1 px-2.5 py-1"
              >
                <CheckCircle2 className="size-3" />
                <span>{linkedText}</span>
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="border-border text-muted-foreground text-xs font-normal px-2.5 py-1"
              >
                <span>{notLinkedText}</span>
              </Badge>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
