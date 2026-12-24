package com.company.ftthgis.config.security;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.oauth2.server.resource.authentication.JwtIssuerAuthenticationManagerResolver;
import org.springframework.context.annotation.Lazy;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.security.oauth2.server.resource.web.BearerTokenResolver;
import org.springframework.security.oauth2.server.resource.web.DefaultBearerTokenResolver;

import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Map;

@Configuration
@EnableWebSecurity
@EnableMethodSecurity // Mengizinkan @PreAuthorize di Controller
public class SecurityConfig {

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
        public SecurityFilterChain securityFilterChain(HttpSecurity http,
            JwtIssuerAuthenticationManagerResolver authenticationManagerResolver,
            BearerTokenResolver bearerTokenResolver,
            RateLimitingFilter rateLimitingFilter,
            IpBlockingFilter ipBlockingFilter,
            ScimTokenAuthenticationFilter scimTokenAuthenticationFilter,
            ScopedTokenAuthenticationFilter scopedTokenAuthenticationFilter,
            com.company.ftthgis.config.tenant.OrganizationStatusFilter organizationStatusFilter,
            com.company.ftthgis.config.tenant.TenantFilter tenantFilter,
            com.company.ftthgis.config.tenant.ImpersonationContextFilter impersonationContextFilter,
            TenantIpPolicyFilter tenantIpPolicyFilter,
            com.company.ftthgis.config.logging.ApiRequestLoggingFilter apiRequestLoggingFilter,
            AuditingAccessDeniedHandler auditingAccessDeniedHandler) throws Exception {
        http
                .csrf(csrf -> csrf.disable()) // Stateless API tidak butuh CSRF
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .addFilterBefore(rateLimitingFilter, UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(ipBlockingFilter, RateLimitingFilter.class)
                .addFilterBefore(apiRequestLoggingFilter, IpBlockingFilter.class)
                .addFilterBefore(scopedTokenAuthenticationFilter,
                        org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter.class)
                .addFilterBefore(scimTokenAuthenticationFilter, ScopedTokenAuthenticationFilter.class)
                .addFilterAfter(organizationStatusFilter,
                        org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter.class)
                .addFilterAfter(tenantFilter, com.company.ftthgis.config.tenant.OrganizationStatusFilter.class)
                .addFilterAfter(impersonationContextFilter, com.company.ftthgis.config.tenant.TenantFilter.class)
                .addFilterAfter(tenantIpPolicyFilter, com.company.ftthgis.config.tenant.ImpersonationContextFilter.class)
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/api/v1/network/map/**").permitAll()
                        .requestMatchers("/api/v1/network/mvt/**").permitAll()
                        .requestMatchers("/api/v1/network/notifications/**").permitAll()
                        .requestMatchers("/api/v1/payments/callback").permitAll()
                        .requestMatchers("/api/v1/network/trace-path/**").authenticated()
                        .requestMatchers("/api/v1/network/assets/**").authenticated()
                        .requestMatchers("/api/v1/organizations/register").permitAll() // Self-service tenant registration
                        .requestMatchers("/api/v1/organizations/check-slug/**").permitAll() // Slug availability check
                        .requestMatchers("/api/v1/organizations/*/auth-methods").permitAll() // Public auth methods discovery
                        .requestMatchers("/api/v1/public/organizations/**").permitAll() // Public organization resolver
                        .requestMatchers("/api/v1/public/invitations/**").permitAll() // Public member invitation acceptance
                        .requestMatchers("/api/v1/public/coverage-check/**").permitAll() // Public coverage feasibility widget (feature-gated)
                        .requestMatchers("/api/v1/public/pay/**").permitAll() // Public Magic-Link customer invoice payment portal (256-bit token)
                        .requestMatchers("/api/v1/public/self-care/**").permitAll() // Public Customer Self-Care Portal (256-bit X-Subscriber-Token / rate-limited WA OTP)
                        .requestMatchers("/api/v1/public/iot/ingest").permitAll() // Hardware IoT telemetry push (per-device SHA-256 X-Device-Token)
                        .requestMatchers("/api/v1/public/edge/**").permitAll() // On-premise Hybrid Edge Agent push/poll (per-agent SHA-256 X-Edge-Token)
                        .requestMatchers("/api/v1/webhooks/customer-billing/**").permitAll() // Multi-tenant BYO PG webhooks (per-tenant HMAC/token verified)
                        .requestMatchers("/api/v1/public/files/**").permitAll() // Public whitelabel assets (logos, favicons)
                        .requestMatchers("/api/v1/organizations/**").authenticated() // Secured: Must be logged in
                        .requestMatchers("/api/v1/auth/discovery/**", "/api/v1/auth/sso-discovery/**", "/api/v1/auth/sso-discovery").permitAll() // Discovery stays public
                        .requestMatchers("/api/v1/internal/**").permitAll() // Internal mesh endpoints (protected by X-Gateway-Token)
                        .requestMatchers("/api/v1/system/impersonate/exchange").permitAll() // Exchange code is public (single-use 60s)
                        .requestMatchers("/api/v1/system/impersonate/refresh-token").permitAll() // Refresh token relay guarded by session ID
                        .requestMatchers("/api/v1/system/impersonate/status").permitAll() // Session countdown status check
                        .requestMatchers("/api/v1/system/impersonate/exit").permitAll() // Terminate session from tenant portal guarded by session ID
                        .requestMatchers("/api/github/webhook").permitAll()
                        .requestMatchers("/actuator/health", "/actuator/info", "/actuator/prometheus").permitAll()
                        .requestMatchers("/actuator/**").hasRole("admin")
                        .requestMatchers("/uploads/**").permitAll()
                        .requestMatchers("/error").permitAll()
                        .anyRequest().authenticated())
                .oauth2ResourceServer(oauth2 -> oauth2
                    .authenticationManagerResolver(authenticationManagerResolver)
                    .bearerTokenResolver(bearerTokenResolver))
                .exceptionHandling(ex -> ex.accessDeniedHandler(auditingAccessDeniedHandler));

        return http.build();
    }

    @org.springframework.beans.factory.annotation.Value("${keycloak.server-url}")
    private String keycloakServerUrl;

    @org.springframework.beans.factory.annotation.Value("${keycloak.internal-url:http://localhost:8081}")
    private String keycloakInternalUrl;

    @Bean
    public BearerTokenResolver bearerTokenResolver(
            com.company.ftthgis.service.auth.StreamTicketService streamTicketService) {
        DefaultBearerTokenResolver defaultResolver = new DefaultBearerTokenResolver();
        defaultResolver.setAllowUriQueryParameter(false);
        return request -> {
            String uri = request.getRequestURI();
            if (uri != null && uri.startsWith(ScimTokenAuthenticationFilter.SCIM_PATH_PREFIX)) {
                return null; // Handled exclusively by ScimTokenAuthenticationFilter
            }

            // 1. Resolve Bearer token from standard Authorization header
            String token = defaultResolver.resolve(request);
            if (token != null) {
                if (token.startsWith(ScimTokenAuthenticationFilter.SCIM_TOKEN_PREFIX)
                        || token.startsWith(ScopedTokenAuthenticationFilter.PAT_PREFIX)
                        || token.startsWith(ScopedTokenAuthenticationFilter.SCOPED_TOKEN_PREFIX)
                        || token.startsWith(ScopedTokenAuthenticationFilter.API_KEY_PREFIX_LIVE)
                        || token.startsWith(ScopedTokenAuthenticationFilter.API_KEY_PREFIX_TEST)) {
                    return null; // Handled by ScimTokenAuthenticationFilter / ScopedTokenAuthenticationFilter
                }
                return token;
            }

            // 2. Resolve single-use stream ticket (?ticket=st_...) for SSE streams
            String ticket = request.getParameter("ticket");
            if (ticket != null && !ticket.isBlank()) {
                String redeemedToken = streamTicketService.redeemTicket(ticket);
                if (redeemedToken != null) {
                    return redeemedToken;
                }
            }

            // 3. Fallback for backward compatibility during client migration
            String legacyToken = request.getParameter("access_token");
            if (legacyToken != null && !legacyToken.isBlank()) {
                return legacyToken;
            }

            return null;
        };
    }

    @Bean
    public JwtIssuerAuthenticationManagerResolver authenticationManagerResolver(
            JwtAuthenticationConverter jwtAuthenticationConverter) {
        return new JwtIssuerAuthenticationManagerResolver(issuer -> {
            String cleanIssuer = issuer;
            if (issuer.startsWith("http://auth-gis.kdua.net:8081/realms/")) {
                cleanIssuer = issuer.replace("http://auth-gis.kdua.net:8081", keycloakServerUrl);
            } else if (issuer.startsWith("http://localhost:8081/realms/")) {
                cleanIssuer = issuer.replace("http://localhost:8081", keycloakServerUrl);
            }

            if (cleanIssuer.startsWith(keycloakServerUrl + "/realms/")) {
                String realmName = cleanIssuer.substring((keycloakServerUrl + "/realms/").length());
                if (realmName.contains("/")) {
                    realmName = realmName.substring(0, realmName.indexOf("/"));
                }
                String jwkSetUri = keycloakInternalUrl + "/realms/" + realmName + "/protocol/openid-connect/certs";
                
                org.springframework.security.oauth2.jwt.NimbusJwtDecoder jwtDecoder = 
                    org.springframework.security.oauth2.jwt.NimbusJwtDecoder.withJwkSetUri(jwkSetUri).build();
                
                final String finalIssuer = issuer;
                final String finalCleanIssuer = cleanIssuer;
                org.springframework.security.oauth2.core.OAuth2TokenValidator<org.springframework.security.oauth2.jwt.Jwt> issuerValidator = jwt -> {
                    String tokenIssuer = jwt.getIssuer() != null ? jwt.getIssuer().toString() : "";
                    if (tokenIssuer.equals(finalIssuer) || tokenIssuer.equals(finalCleanIssuer)) {
                        return org.springframework.security.oauth2.core.OAuth2TokenValidatorResult.success();
                    }
                    return org.springframework.security.oauth2.core.OAuth2TokenValidatorResult.failure(
                        new org.springframework.security.oauth2.core.OAuth2Error(
                            "invalid_token", "The issuer " + tokenIssuer + " is not trusted", null
                        )
                    );
                };
                
                org.springframework.security.oauth2.core.OAuth2TokenValidator<org.springframework.security.oauth2.jwt.Jwt> delegatingValidator = 
                    new org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator<>(
                        org.springframework.security.oauth2.jwt.JwtValidators.createDefault(),
                        issuerValidator
                    );
                jwtDecoder.setJwtValidator(delegatingValidator);
                
                var provider = new org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationProvider(jwtDecoder);
                provider.setJwtAuthenticationConverter(jwtAuthenticationConverter);
                return provider::authenticate;
            }
            throw new RuntimeException("Unknown issuer: " + issuer);
        });
    }

    @Bean
    public JwtAuthenticationConverter jwtAuthenticationConverter(
            @Lazy com.company.ftthgis.service.UserSyncService userSyncService,
            com.company.ftthgis.domain.user.repository.RoleRepository roleRepository,
            com.company.ftthgis.domain.user.repository.UserRepository userRepository,
            @org.springframework.beans.factory.annotation.Autowired(required = false)
            com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository organizationMemberRepository,
            PlatformRealmValidator platformRealmValidator) {
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();

        // Custom converter that combines Role extraction + User Sync
        converter.setJwtGrantedAuthoritiesConverter(jwt -> {
            // 1. Sync User to Local DB (JIT)
            try {
                userSyncService.syncUserFromJwt(jwt);
            } catch (org.springframework.security.core.AuthenticationException e) {
                throw e; // Rethrow to block login
            } catch (Exception e) {
                // Ignore transient database connection errors
                System.err.println("Generic error syncing user from JWT: " + e.getMessage());
            }

            // 2. Extract Roles and dynamic Permissions via strict Allowlist + DB Authoritative Resolution
            return new KeycloakRoleConverter(roleRepository, userRepository, organizationMemberRepository, platformRealmValidator).convert(jwt);
        });

        return converter;
    }

    @org.springframework.beans.factory.annotation.Value("${app.security.cors.allowed-origins:https://*.kdua.net,https://kdua.net,http://localhost:3001,http://localhost:3002,http://127.0.0.1:3001,http://127.0.0.1:3002}")
    private String allowedOrigins;

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();

        // Fail-close CORS allowlist: reject wildcard '*' when credentials are enabled (BUG-SEC-F2-03)
        List<String> patterns = Arrays.stream(allowedOrigins.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty() && !"*".equals(s))
                .toList();
        configuration.setAllowedOriginPatterns(
                patterns.isEmpty() ? List.of("https://*.kdua.net", "https://kdua.net") : patterns
        );

        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("*"));
        configuration.setAllowCredentials(true);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }

    /**
     * Converter untuk mengambil Role dari local Database ('organization_members' / 'users.role')
     * serta 'realm_access' di token JWT Keycloak, lalu memetakan ke tabel permissions berdasarkan organisasi.
     * Menggunakan Strict Allowlist & Scope Air-Gap: Role dari tenant realm HANYA diakui jika berscope TENANT.
     */
    static class KeycloakRoleConverter implements Converter<Jwt, Collection<GrantedAuthority>> {
        private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(KeycloakRoleConverter.class);
        private final com.company.ftthgis.domain.user.repository.RoleRepository roleRepository;
        private final com.company.ftthgis.domain.user.repository.UserRepository userRepository;
        private final com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository organizationMemberRepository;
        private final PlatformRealmValidator platformRealmValidator;

        public KeycloakRoleConverter(
                com.company.ftthgis.domain.user.repository.RoleRepository roleRepository,
                com.company.ftthgis.domain.user.repository.UserRepository userRepository,
                PlatformRealmValidator platformRealmValidator) {
            this(roleRepository, userRepository, null, platformRealmValidator);
        }

        public KeycloakRoleConverter(
                com.company.ftthgis.domain.user.repository.RoleRepository roleRepository,
                com.company.ftthgis.domain.user.repository.UserRepository userRepository,
                com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository organizationMemberRepository,
                PlatformRealmValidator platformRealmValidator) {
            this.roleRepository = roleRepository;
            this.userRepository = userRepository;
            this.organizationMemberRepository = organizationMemberRepository;
            this.platformRealmValidator = platformRealmValidator;
        }

        private static boolean isKeycloakDefaultIgnoredRole(String cleanRole) {
            return "offline_access".equals(cleanRole)
                    || "uma_authorization".equals(cleanRole)
                    || cleanRole.startsWith("default-roles-");
        }

        @Override
        @SuppressWarnings("unchecked")
        public Collection<GrantedAuthority> convert(Jwt jwt) {
            java.util.Set<String> roleNames = new java.util.HashSet<>();

            // Debug: Log complete claims if debug level is enabled
            log.debug("Full JWT Claims for Subject {}: {}", jwt.getSubject(), jwt.getClaims());

            // 1. Extract Realm Roles
            Map<String, Object> realmAccess = (Map<String, Object>) jwt.getClaims().get("realm_access");
            if (realmAccess != null && realmAccess.containsKey("roles")) {
                Collection<String> realmRoles = (Collection<String>) realmAccess.get("roles");
                log.debug("Extracted Realm Roles: {}", realmRoles);
                roleNames.addAll(realmRoles);
            }

            // 2. Extract Client Roles (specifically for our frontend client)
            Map<String, Object> resourceAccess = (Map<String, Object>) jwt.getClaims().get("resource_access");
            if (resourceAccess != null && resourceAccess.containsKey("ftth-gis-frontend")) {
                Map<String, Object> clientAccess = (Map<String, Object>) resourceAccess.get("ftth-gis-frontend");
                if (clientAccess != null && clientAccess.containsKey("roles")) {
                    Collection<String> clientRoles = (Collection<String>) clientAccess.get("roles");
                    log.debug("Extracted Client Roles: {}", clientRoles);
                    roleNames.addAll(clientRoles);
                }
            }

            Collection<GrantedAuthority> authorities = new java.util.HashSet<>();

            // Check if JWT originates from the dedicated platform realm (ftth-realm) via Exact Match
            String issuer = jwt.getIssuer() != null ? jwt.getIssuer().toString() : "";
            boolean isPlatformRealm = platformRealmValidator.isPlatformRealm(issuer);

            // Extract User Organization ID and Authoritative DB Role for Tenant-Isolated Roles
            java.util.UUID orgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
            com.company.ftthgis.domain.user.entity.Role authoritativeDbTenantRole = null;
            String authoritativeDbTenantRoleName = null;

            try {
                java.util.UUID userId = java.util.UUID.fromString(jwt.getSubject());
                var userOpt = userRepository.findById(userId);
                if (userOpt.isPresent()) {
                    var user = userOpt.get();
                    String uStatus = user.getStatus() != null ? user.getStatus().trim().toUpperCase(java.util.Locale.ROOT) : "ACTIVE";
                    if ("SUSPENDED".equals(uStatus) || "INACTIVE".equals(uStatus) || "DELETED".equals(uStatus)) {
                        log.warn("🚫 Blocked authorities for offboarded/suspended user {} (status={})", jwt.getSubject(), uStatus);
                        return java.util.Collections.emptySet();
                    }
                    if (orgId == null) {
                        if (user.getLastActiveOrganization() != null) {
                            orgId = user.getLastActiveOrganization().getId();
                        } else if (user.getOrganization() != null) {
                            orgId = user.getOrganization().getId();
                        }
                    }
                    if (!isPlatformRealm) {
                        if (organizationMemberRepository != null && orgId != null) {
                            var memberOpt = organizationMemberRepository.findByUserIdAndOrganizationId(userId, orgId);
                            if (memberOpt.isPresent()) {
                                String mStatus = memberOpt.get().getStatus() != null
                                        ? memberOpt.get().getStatus().trim().toUpperCase(java.util.Locale.ROOT)
                                        : "ACTIVE";
                                if ("SUSPENDED".equals(mStatus) || "INACTIVE".equals(mStatus) || "REVOKED".equals(mStatus)) {
                                    log.warn("🚫 Blocked authorities for offboarded member {} in org {} (memberStatus={})",
                                            jwt.getSubject(), orgId, mStatus);
                                    return java.util.Collections.emptySet();
                                }
                                if ("ACTIVE".equals(mStatus)) {
                                    authoritativeDbTenantRole = memberOpt.get().getRole();
                                    authoritativeDbTenantRoleName = memberOpt.get().getRoleName();
                                }
                            }
                        }
                        if (authoritativeDbTenantRole == null && user.getRole() != null
                                && "TENANT".equalsIgnoreCase(user.getRole().getScope())) {
                            authoritativeDbTenantRole = user.getRole();
                            authoritativeDbTenantRoleName = user.getRole().getName();
                        }
                    }
                }
            } catch (Exception e) {
                log.warn("Could not extract organization/role for user {}: {}", jwt.getSubject(), e.getMessage());
            }

            // If we have an authoritative DB role for a Tenant Plane user, use it as the Single Source of Truth
            // so role updates, custom roles, and invited members work immediately without JWT staleness race conditions.
            if (!isPlatformRealm && (authoritativeDbTenantRole != null || authoritativeDbTenantRoleName != null)) {
                roleNames.clear();
                if (authoritativeDbTenantRole != null && authoritativeDbTenantRole.getName() != null) {
                    roleNames.add(authoritativeDbTenantRole.getName());
                } else if (authoritativeDbTenantRoleName != null) {
                    roleNames.add(authoritativeDbTenantRoleName);
                }
            }

            // 3. Map to GrantedAuthorities via Strict Allowlist (Roles + Fine-Grained Permissions)
            for (String roleName : roleNames) {
                if (roleName == null || roleName.isBlank()) continue;
                String cleanRole = roleName.toLowerCase().replaceFirst("^role_", "");
                if (isKeycloakDefaultIgnoredRole(cleanRole)) {
                    continue;
                }

                java.util.Optional<com.company.ftthgis.domain.user.entity.Role> roleOpt = java.util.Optional.empty();

                if (isPlatformRealm) {
                    // Platform Realm Allowlist (Scope Air-Gap):
                    // Only recognize roles that exist with SYSTEM scope in DB
                    roleOpt = roleRepository.findByNameAndIsSystemRoleTrue(cleanRole)
                            .filter(r -> "SYSTEM".equalsIgnoreCase(r.getScope()));
                    if (roleOpt.isEmpty()) {
                        roleOpt = roleRepository.findByName(cleanRole)
                                .filter(r -> "SYSTEM".equalsIgnoreCase(r.getScope()));
                    }
                    if (roleOpt.isEmpty()) {
                        roleOpt = roleRepository.findByName(roleName)
                                .filter(r -> "SYSTEM".equalsIgnoreCase(r.getScope()));
                    }

                    if (roleOpt.isPresent()) {
                        authorities.add(new SimpleGrantedAuthority("ROLE_" + cleanRole));
                        var role = roleOpt.get();
                        if (role.getPermissions() != null) {
                            role.getPermissions().forEach(permission -> {
                                if (permission.getCode() != null && !permission.getCode().isBlank()) {
                                    authorities.add(new SimpleGrantedAuthority(permission.getCode()));
                                }
                            });
                        }
                    } else {
                        log.debug("Ignored unmapped platform role [{}] for user {}", cleanRole, jwt.getSubject());
                    }
                } else {
                    // Non-Platform / Tenant Realm Allowlist:
                    // STRICT ISOLATION: A tenant token can NEVER claim super_admin or any platform role.
                    // The role MUST exist in this organization's database boundary.
                    if ("super_admin".equals(cleanRole) || cleanRole.startsWith("system_") || cleanRole.startsWith("platform_")) {
                        log.warn("🚨 Blocked non-platform realm user {} from claiming privileged role [{}]", jwt.getSubject(), cleanRole);
                        continue;
                    }

                    if (orgId != null) {
                        roleOpt = roleRepository.findByNameAndOrganizationId(cleanRole, orgId)
                                .filter(r -> "TENANT".equalsIgnoreCase(r.getScope()));
                    }

                    if (roleOpt.isEmpty() && authoritativeDbTenantRole != null
                            && cleanRole.equalsIgnoreCase(authoritativeDbTenantRole.getName())
                            && "TENANT".equalsIgnoreCase(authoritativeDbTenantRole.getScope())) {
                        roleOpt = java.util.Optional.of(authoritativeDbTenantRole);
                    }

                    if (roleOpt.isEmpty()) {
                        roleOpt = roleRepository.findByName(cleanRole)
                                .filter(r -> "TENANT".equalsIgnoreCase(r.getScope()));
                    }

                    if (roleOpt.isPresent()) {
                        authorities.add(new SimpleGrantedAuthority("ROLE_" + cleanRole));
                        var role = roleOpt.get();
                        if (role.getPermissions() != null) {
                            role.getPermissions().forEach(permission -> {
                                // Strict Double Defense: Block any SYSTEM-scoped permissions for non-platform realm tokens
                                if (isSystemScopedPermission(permission)) {
                                    log.warn("🚨 Blocked SYSTEM permission {} for non-platform realm user {}", permission.getCode(), jwt.getSubject());
                                    return;
                                }
                                authorities.add(new SimpleGrantedAuthority(permission.getCode()));
                            });
                        }
                    } else {
                        log.warn("Blocked unregistered role [{}] for non-platform user {} in org {}", cleanRole, jwt.getSubject(), orgId);
                    }
                }
            }

            log.info("Final Mapped Authorities for {}: {}", jwt.getSubject(), authorities);
            return authorities;
        }

        static boolean isSystemScopedPermission(com.company.ftthgis.domain.user.entity.Permission permission) {
            if (permission == null) {
                return false;
            }
            if ("SYSTEM".equalsIgnoreCase(permission.getScope())) {
                return true;
            }
            String code = permission.getCode();
            if (code == null) {
                return false;
            }
            return code.startsWith("system.")
                    || code.startsWith("platform.")
                    || code.startsWith("support.")
                    || code.startsWith("catalog.")
                    || code.startsWith("licensing.")
                    || code.startsWith("billing.subscriptions.")
                    || code.startsWith("billing.invoices.")
                    || "billing.read".equals(code)
                    || "orgs.view".equals(code)
                    || "orgs.manage".equals(code);
        }
    }
}
