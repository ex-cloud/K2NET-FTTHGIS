package com.company.ftthgis.config.security;

import java.security.Principal;
import java.util.Set;
import java.util.UUID;

/**
 * Immutable authenticated principal representing a verified Personal Access Token (PAT),
 * Scoped Service Account API Key, or legacy Scoped Token.
 */
public record ApiTokenPrincipal(
        UUID tokenId,
        String tokenType,
        UUID organizationId,
        String organizationSlug,
        UUID ownerUserId,
        String tokenName,
        Set<String> scopes,
        String allowedCidrs
) implements Principal {

    @Override
    public String getName() {
        String prefix = "PAT".equalsIgnoreCase(tokenType) ? "pat"
                : ("SCOPED_LEGACY".equalsIgnoreCase(tokenType) ? "scoped-token" : "api-key");
        String slug = (organizationSlug != null && !organizationSlug.isBlank()) ? organizationSlug : "unknown";
        return prefix + ":" + slug + ":" + tokenName;
    }
}
