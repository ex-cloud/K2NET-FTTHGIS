package com.company.ftthgis.api.internal;

import com.company.ftthgis.domain.selfcare.dto.SelfCareDtos.WaBotInboundRequest;
import com.company.ftthgis.domain.selfcare.dto.SelfCareDtos.WaBotInboundResponse;
import com.company.ftthgis.domain.selfcare.service.SubscriberSelfCareService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;

/**
 * Private internal service-mesh endpoint called by Go gateway-whatsapp (:5005)
 * to execute interactive subscriber WhatsApp bot commands synchronously (ADR-0043).
 */
@RestController
@RequestMapping("/api/v1/internal/self-care/wa-bot")
@RequiredArgsConstructor
@Slf4j
public class InternalWhatsAppBotController {

    private final SubscriberSelfCareService selfCareService;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    @PostMapping("/inbound")
    @PreAuthorize("permitAll()")
    public ResponseEntity<?> handleInbound(
            @RequestHeader(value = "X-Gateway-Token", required = false) String tokenHeader,
            @RequestBody WaBotInboundRequest request) {

        if (!isValidGatewayToken(tokenHeader)) {
            log.warn("🚨 Unauthorized internal WA Bot inbound call: invalid X-Gateway-Token");
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of(
                    "error", "FORBIDDEN",
                    "message", "Internal mesh access denied: invalid gateway token."
            ));
        }

        WaBotInboundResponse response = selfCareService.handleInboundWaBot(request);
        return ResponseEntity.ok(response);
    }

    private boolean isValidGatewayToken(String supplied) {
        if (gatewayToken == null || gatewayToken.isBlank() || supplied == null || supplied.isBlank()) {
            return false;
        }
        return MessageDigest.isEqual(
                gatewayToken.getBytes(StandardCharsets.UTF_8),
                supplied.getBytes(StandardCharsets.UTF_8)
        );
    }
}
