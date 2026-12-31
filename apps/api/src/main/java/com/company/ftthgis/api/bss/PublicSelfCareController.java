package com.company.ftthgis.api.bss;

import com.company.ftthgis.domain.bss.dto.PublicInvoicePayDto;
import com.company.ftthgis.domain.selfcare.dto.SelfCareDtos.*;
import com.company.ftthgis.domain.selfcare.service.SubscriberSelfCareService;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.FileBinaryPayload;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/**
 * Unauthenticated Public Customer Self-Care Portal API (/api/v1/public/self-care/**).
 * Secured by 256-bit SHA-256 X-Subscriber-Token or Redis rate-limited WhatsApp OTP,
 * strict PII masking, Cache-Control: no-store, and PKG_SUBSCRIBER_SELF_CARE entitlement.
 */
@RestController
@RequestMapping("/api/v1/public/self-care")
@RequiredArgsConstructor
public class PublicSelfCareController {

    private final SubscriberSelfCareService selfCareService;

    @GetMapping("/{orgSlug}/info")
    public ResponseEntity<PublicPortalInfoDto> getPortalInfo(@PathVariable String orgSlug) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(selfCareService.getPublicPortalInfo(orgSlug));
    }

    @PostMapping("/{orgSlug}/auth/request-otp")
    public ResponseEntity<PublicOtpResponse> requestOtp(
            @PathVariable String orgSlug,
            @RequestBody PublicOtpRequest request,
            HttpServletRequest servletRequest) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(selfCareService.requestPublicOtp(orgSlug, request, resolveClientIp(servletRequest)));
    }

    @PostMapping("/{orgSlug}/auth/verify-otp")
    public ResponseEntity<PublicOtpAuthResponse> verifyOtp(
            @PathVariable String orgSlug,
            @RequestBody PublicOtpVerifyRequest request,
            HttpServletRequest servletRequest) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(selfCareService.verifyPublicOtp(
                        orgSlug,
                        request,
                        resolveClientIp(servletRequest),
                        servletRequest.getHeader("User-Agent")
                ));
    }

    @GetMapping("/me/overview")
    public ResponseEntity<PublicSubscriberOverviewDto> getOverview(
            @RequestHeader(value = "X-Subscriber-Token", required = false) String token,
            HttpServletRequest servletRequest) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(selfCareService.getPublicOverview(token, resolveClientIp(servletRequest)));
    }

    @GetMapping("/me/invoices")
    public ResponseEntity<List<PublicSubscriberInvoiceDto>> getInvoices(
            @RequestHeader(value = "X-Subscriber-Token", required = false) String token,
            HttpServletRequest servletRequest) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(selfCareService.getPublicInvoices(token, resolveClientIp(servletRequest)));
    }

    @PostMapping("/me/invoices/{invoiceId}/checkout")
    public ResponseEntity<PublicInvoicePayDto> initiateInvoiceCheckout(
            @RequestHeader(value = "X-Subscriber-Token", required = false) String token,
            @PathVariable UUID invoiceId,
            HttpServletRequest servletRequest) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(selfCareService.initiatePortalInvoiceCheckout(token, invoiceId, resolveClientIp(servletRequest)));
    }

    @GetMapping("/me/tickets")
    public ResponseEntity<List<PublicSubscriberTicketDto>> getTickets(
            @RequestHeader(value = "X-Subscriber-Token", required = false) String token,
            HttpServletRequest servletRequest) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(selfCareService.getPublicTickets(token, resolveClientIp(servletRequest)));
    }

    @PostMapping("/me/tickets")
    public ResponseEntity<PublicSubscriberTicketDto> createTicket(
            @RequestHeader(value = "X-Subscriber-Token", required = false) String token,
            @RequestBody CreatePublicTicketRequest request,
            HttpServletRequest servletRequest) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(selfCareService.createPublicTicket(token, request, resolveClientIp(servletRequest)));
    }

    @GetMapping("/me/activation-reports")
    public ResponseEntity<List<PublicActivationReportDto>> getActivationReports(
            @RequestHeader(value = "X-Subscriber-Token", required = false) String token,
            HttpServletRequest servletRequest) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(selfCareService.getPublicActivationReports(token, resolveClientIp(servletRequest)));
    }

    @GetMapping("/me/activation-reports/{signoffId}/pdf")
    public ResponseEntity<byte[]> downloadActivationReportPdf(
            @RequestHeader(value = "X-Subscriber-Token", required = false) String token,
            @PathVariable UUID signoffId,
            HttpServletRequest servletRequest) {
        FileBinaryPayload payload = selfCareService.downloadPublicActivationReportPdf(
                token, signoffId, resolveClientIp(servletRequest));
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_PDF);
        headers.setContentDisposition(ContentDisposition.attachment().filename(payload.fileName()).build());
        headers.set("X-Content-Type-Options", "nosniff");
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .headers(headers)
                .body(payload.bytes());
    }

    private static String resolveClientIp(HttpServletRequest req) {
        String fwd = req.getHeader("X-Forwarded-For");
        if (fwd != null && !fwd.isBlank()) {
            return fwd.split(",")[0].trim();
        }
        return req.getRemoteAddr();
    }
}
