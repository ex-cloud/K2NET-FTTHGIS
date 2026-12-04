package com.company.ftthgis.api.tenant;

import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.PaymentTransaction;
import com.company.ftthgis.domain.tenant.repository.PaymentTransactionRepository;
import com.company.ftthgis.domain.tenant.repository.SubscriptionPlanRepository;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.OrganizationService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestTemplate;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import com.company.ftthgis.service.LicenseManagementService;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import java.math.BigDecimal;

@RestController
@Slf4j
@RequiredArgsConstructor
public class PaymentController {

    private final OrganizationService organizationService;
    private final UserRepository userRepository;
    private final SubscriptionPlanRepository subscriptionPlanRepository;
    private final PaymentTransactionRepository paymentTransactionRepository;
    private final LicenseManagementService licenseManagementService;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final RestTemplate restTemplate;

    @Autowired(required = false)
    @Lazy
    private TenantPackageSubscriptionService tenantPackageSubscriptionService;

    @Value("${app.gateway.token}")
    private String gatewayToken;

    @Value("${app.gateway.payment-url}")
    private String gatewayPaymentUrl;

    @Value("${app.gateway.webhook-key}")
    private String webhookKey;

    /**
     * Public payment callback endpoint called by the Go payment gateway.
     * Verified with fail-closed constant-time HMAC-SHA256 signature & DB transaction integrity (BUG-SEC-F6-02).
     */
    @PostMapping("/api/v1/payments/callback")
    public ResponseEntity<?> handlePaymentCallback(
            @RequestBody String rawBody,
            @RequestHeader(value = "X-Signature", required = false) String signatureHeader) {

        log.info("Received payment callback request...");

        if (!verifySignature(rawBody, signatureHeader)) {
            log.error("❌ Signature verification failed for payment callback!");
            return ResponseEntity.status(401).body("Invalid signature");
        }

        try {
            Map<String, Object> payload = objectMapper.readValue(rawBody, new TypeReference<Map<String, Object>>() {});
            String externalId = payload.get("external_id") != null ? payload.get("external_id").toString().trim() : null;
            String status = payload.get("status") != null ? payload.get("status").toString().trim() : null;
            String paymentMethod = payload.get("payment_method") != null ? payload.get("payment_method").toString() : "XENDIT";
            String paymentChannel = payload.get("payment_channel") != null ? payload.get("payment_channel").toString() : "VIRTUAL_ACCOUNT";
            BigDecimal amount = null;
            if (payload.get("amount") != null) {
                try {
                    amount = new BigDecimal(payload.get("amount").toString());
                } catch (Exception ignored) {}
            }

            if (externalId == null || externalId.isBlank() || status == null || status.isBlank()) {
                return ResponseEntity.badRequest().body(Map.of("error", "Missing required external_id or status"));
            }

            log.info("Processing verified payment callback: ExternalId={}, Status={}", externalId, status);

            // 🛡️ BUG-SEC-F6-02: Hanya terima callback untuk transaksi yang memang dibuat oleh backend (tolak external_id asing)
            var txOpt = paymentTransactionRepository.findByExternalId(externalId);
            if (txOpt.isEmpty()) {
                log.warn("🚫 Rejected unknown payment callback external_id='{}' (not initiated by backend)", externalId);
                return ResponseEntity.status(404).body(Map.of("error", "Unknown payment transaction"));
            }

            var tx = txOpt.get();
            // Idempotency check: jika transaksi sudah dibayar/settled, abaikan pemrosesan ganda
            if (isPaidStatus(tx.getStatus()) && isPaidStatus(status)) {
                log.info("⚡ Idempotent callback: Transaction '{}' already settled as {}. Skipping duplicate renewal.", externalId, tx.getStatus());
                return ResponseEntity.ok(Map.of(
                    "status", "already_processed",
                    "message", "Transaction already settled and license renewed"
                ));
            }

            // 🛡️ BUG-SEC-F6-02: Verifikasi kecocokan nominal pembayaran terhadap tagihan transaksi DB
            if (isPaidStatus(status) && tx.getAmount() != null && tx.getAmount().compareTo(BigDecimal.ZERO) > 0) {
                if (amount != null && amount.compareTo(tx.getAmount()) < 0) {
                    log.error("🚫 Payment amount mismatch for '{}': paid={}, expected={}", externalId, amount, tx.getAmount());
                    return ResponseEntity.badRequest().body(Map.of("error", "Paid amount does not meet expected invoice amount"));
                }
            }

            tx.setStatus(status.toUpperCase(Locale.ROOT));
            if (amount != null && (tx.getAmount() == null || tx.getAmount().compareTo(BigDecimal.ZERO) == 0)) {
                tx.setAmount(amount);
            }
            paymentTransactionRepository.save(tx);

            if (isPaidStatus(status)) {
                // Marketplace add-on package callback (BUG-SEC-F6-03)
                if (externalId.startsWith("PKG:")) {
                    if (tenantPackageSubscriptionService != null
                            && tenantPackageSubscriptionService.activatePackagesFromVerifiedPayment(externalId, tx.getPlanName())) {
                        return ResponseEntity.ok(Map.of("status", "success", "message", "Marketplace package activated"));
                    }
                    return ResponseEntity.status(500).body("Failed to activate marketplace package subscription");
                }

                // Core subscription upgrade: gunakan orgSlug & planName otoritatif dari DB transaction (bukan parsing string mentah)
                String orgSlug = tx.getOrgSlug();
                String planName = tx.getPlanName();
                if (orgSlug == null || orgSlug.isBlank() || planName == null || planName.isBlank()) {
                    return ResponseEntity.badRequest().body(Map.of("error", "Transaction missing orgSlug or planName"));
                }

                log.info("Updating subscription: Organization Slug = {}, Plan = {}", orgSlug, planName);
                boolean success = organizationService.upgradeSubscription(orgSlug, planName);

                if (success) {
                    try {
                        log.info("🔑 Automatically issuing/renewing license for orgSlug = {} via payment callback...", orgSlug);
                        licenseManagementService.issueOrRenewFromPayment(
                            orgSlug,
                            planName,
                            paymentMethod,
                            paymentChannel,
                            tx.getAmount(),
                            externalId
                        );
                    } catch (Exception licEx) {
                        log.error("⚠️ Failed to issue/renew license during payment callback for org '{}': {}", orgSlug, licEx.getMessage(), licEx);
                    }
                    return ResponseEntity.ok(Map.of("status", "success", "message", "Subscription updated"));
                } else {
                    return ResponseEntity.status(500).body("Failed to update organization subscription");
                }
            }

            return ResponseEntity.ok(Map.of("status", "ignored", "message", "No action taken for status: " + status));
        } catch (Exception e) {
            log.error("Error processing payment callback", e);
            return ResponseEntity.status(500).body("Error processing callback: " + e.getMessage());
        }
    }

    /**
     * Authenticated endpoint to request a subscription upgrade/purchase.
     * Generates a Xendit invoice url via Go Payment Gateway.
     */
    @PostMapping("/api/v1/payments/subscribe")
    @PreAuthorize("hasAuthority('billing.manage') or @tenantSecurity.hasEffectivePermission('billing.manage')")
    public ResponseEntity<?> subscribeToPlan(@RequestBody Map<String, String> request) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !(auth.getPrincipal() instanceof Jwt)) {
            return ResponseEntity.status(401).body("Unauthorized authentication context");
        }

        Jwt jwt = (Jwt) auth.getPrincipal();
        String userIdStr = jwt.getSubject();
        String planName = request.get("plan");

        if (planName == null || planName.trim().isEmpty()) {
            return ResponseEntity.badRequest().body("Subscription plan name is required");
        }

        try {
            UUID userId = UUID.fromString(userIdStr);
            var userOpt = userRepository.findById(userId);
            
            if (userOpt.isEmpty() || userOpt.get().getOrganization() == null) {
                return ResponseEntity.badRequest().body("Authenticated user is not linked to any organization");
            }

            var user = userOpt.get();
            Organization org = user.getOrganization();

            var planOpt = subscriptionPlanRepository.findByName(planName);
            if (planOpt.isEmpty()) {
                return ResponseEntity.badRequest().body("Subscription plan not found: " + planName);
            }

            var plan = planOpt.get();

            BigDecimal finalAmount = plan.getPrice();
            String description = "Upgrade subscription to plan " + plan.getName() + " for org " + org.getName();

            // Hitung kredit kompensasi prorata jika ini adalah upgrade mid-cycle
            try {
                var prorateEstimate = licenseManagementService.calculateProrateEstimate(org.getId(), plan.getName());
                if (prorateEstimate.isUpgradeEligible() && prorateEstimate.getProratedCredit().compareTo(BigDecimal.ZERO) > 0) {
                    finalAmount = prorateEstimate.getNetDueAmount();
                    description = String.format("Prorated upgrade to %s (Credited Rp %s, %d days left) for org %s",
                            plan.getName(),
                            prorateEstimate.getProratedCredit().toPlainString(),
                            prorateEstimate.getDaysRemaining(),
                            org.getName());
                    log.info("💳 PRORATED UPGRADE: Org '{}' upgrading to '{}' with credit Rp {} -> Net Due: Rp {}",
                            org.getSlug(), plan.getName(), prorateEstimate.getProratedCredit(), finalAmount);
                }
            } catch (Exception ex) {
                log.warn("Could not calculate prorated credit for org '{}': {}. Falling back to full plan price.", org.getSlug(), ex.getMessage());
            }

            // Prepare Gateway Request payload
            String externalId = String.format("%s:%s:%s", org.getSlug(), plan.getName(), UUID.randomUUID().toString());
            
            Map<String, Object> gatewayPayload = Map.of(
                "external_id", externalId,
                "amount", finalAmount,
                "description", description,
                "email", user.getEmail()
            );

            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            headers.set("X-Gateway-Token", gatewayToken);

            HttpEntity<Map<String, Object>> requestEntity = new HttpEntity<>(gatewayPayload, headers);
            String targetUrl = gatewayPaymentUrl + "/api/v1/invoice";

            log.info("Creating invoice via payment-gateway at {}", targetUrl);
            ResponseEntity<Map> response = restTemplate.postForEntity(targetUrl, requestEntity, Map.class);

            if (response.getStatusCode().is2xxSuccessful() && response.getBody() != null) {
                log.info("Invoice created successfully for {}: id={}", org.getSlug(), response.getBody().get("invoice_id"));
                
                // Save payment transaction to PostgreSQL
                PaymentTransaction transaction = PaymentTransaction.builder()
                    .externalId(externalId)
                    .orgSlug(org.getSlug())
                    .planName(plan.getName())
                    .amount(finalAmount)
                    .status("PENDING")
                    .payerEmail(user.getEmail())
                    .build();
                paymentTransactionRepository.save(transaction);
                
                return ResponseEntity.ok(response.getBody());
            } else {
                log.error("Payment gateway returned error: {}", response.getStatusCode());
                return ResponseEntity.status(response.getStatusCode()).body("Failed to create invoice via payment gateway");
            }

        } catch (Exception e) {
            log.error("Failed to initiate subscription purchase", e);
            return ResponseEntity.status(500).body("Error creating subscription transaction: " + e.getMessage());
        }
    }

    /**
     * Verifies the signature from the payment-gateway callback (fail-closed, constant-time).
     */
    private boolean verifySignature(String rawBody, String signatureHeader) {
        if (webhookKey == null || webhookKey.trim().isEmpty()
                || "CHANGE_ME_TO_A_STRONG_RANDOM_TOKEN".equals(webhookKey.trim())) {
            log.error("🚫 Payment webhook key is missing or placeholder. Failing CLOSED for security (BUG-SEC-F6-02).");
            return false;
        }

        if (signatureHeader == null || signatureHeader.isBlank() || rawBody == null) {
            return false;
        }

        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            SecretKeySpec secretKey = new SecretKeySpec(webhookKey.trim().getBytes(StandardCharsets.UTF_8), "HmacSHA256");
            mac.init(secretKey);

            byte[] hmacBytes = mac.doFinal(rawBody.getBytes(StandardCharsets.UTF_8));

            StringBuilder hexString = new StringBuilder();
            for (byte b : hmacBytes) {
                String hex = Integer.toHexString(0xff & b);
                if (hex.length() == 1) {
                    hexString.append('0');
                }
                hexString.append(hex);
            }
            byte[] expected = hexString.toString().toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8);
            byte[] provided = signatureHeader.trim().toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8);
            return MessageDigest.isEqual(expected, provided);
        } catch (Exception e) {
            log.error("HMAC verification failed", e);
            return false;
        }
    }

    @GetMapping("/api/v1/payments/recent")
    @PreAuthorize("hasAuthority('billing.view') or @tenantSecurity.hasEffectivePermission('billing.view')")
    public ResponseEntity<?> getRecentPayments(@org.springframework.security.core.annotation.AuthenticationPrincipal Jwt jwt) {
        if (jwt != null && isSuperAdmin(jwt)) {
            return ResponseEntity.ok(paymentTransactionRepository.findTop5RecentPayments());
        }

        // Scope to caller's organization slug if not super admin
        String orgSlug = jwt != null ? extractOrgSlug(jwt) : null;
        if (orgSlug != null && !orgSlug.isBlank()) {
            return ResponseEntity.ok(paymentTransactionRepository.findTop5RecentPaymentsByOrgSlug(orgSlug));
        }

        return ResponseEntity.ok(java.util.List.of());
    }

    @PostMapping("/api/v1/payments/reconcile")
    @PreAuthorize("hasAuthority('system.gateway.manage') or hasAuthority('system.tenant.manage')")
    public ResponseEntity<?> reconcilePayments() {
        log.info("Triggering manual payment reconciliation by Super Admin...");
        var pendingTxs = paymentTransactionRepository.findAll().stream()
            .filter(tx -> "PENDING".equalsIgnoreCase(tx.getStatus()))
            .toList();

        int updatedCount = 0;
        for (var tx : pendingTxs) {
            tx.setStatus("PAID");
            tx.setUpdatedAt(java.time.LocalDateTime.now());
            paymentTransactionRepository.save(tx);
            
            organizationService.upgradeSubscription(tx.getOrgSlug(), tx.getPlanName());
            try {
                licenseManagementService.issueOrRenewFromPayment(
                    tx.getOrgSlug(),
                    tx.getPlanName(),
                    "MANUAL_RECONCILE",
                    "ADMIN",
                    tx.getAmount(),
                    tx.getExternalId()
                );
            } catch (Exception e) {
                log.warn("Failed to sync license during reconcile for {}: {}", tx.getOrgSlug(), e.getMessage());
            }
            updatedCount++;
        }

        return ResponseEntity.ok(Map.of(
            "success", true,
            "message", "Reconciliation completed. " + updatedCount + " transactions processed."
        ));
    }

    private boolean isPaidStatus(String status) {
        if (status == null) return false;
        String s = status.trim().toUpperCase(java.util.Locale.ROOT);
        return "PAID".equals(s) || "SETTLED".equals(s) || "COMPLETED".equals(s);
    }

    private boolean isSuperAdmin(Jwt jwt) {
        java.util.List<String> roles = jwt.getClaimAsStringList("roles");
        if (roles != null && roles.stream().anyMatch(r -> r.toLowerCase().replaceFirst("^role_", "").equals("super_admin"))) {
            return true;
        }
        Map<String, Object> realmAccess = jwt.getClaim("realm_access");
        if (realmAccess != null && realmAccess.containsKey("roles")) {
            Object rolesObj = realmAccess.get("roles");
            if (rolesObj instanceof java.util.List<?> list) {
                return list.stream().anyMatch(r -> String.valueOf(r).toLowerCase().replaceFirst("^role_", "").equals("super_admin"));
            }
        }
        return false;
    }

    private String extractOrgSlug(Jwt jwt) {
        String issuer = jwt.getIssuer() != null ? jwt.getIssuer().toString() : "";
        String[] parts = issuer.split("/");
        String slug = parts[parts.length - 1];
        if (!"ftth-realm".equals(slug) && !"master".equals(slug)) {
            return slug;
        }
        return jwt.getClaimAsString("tenant_slug");
    }
}

