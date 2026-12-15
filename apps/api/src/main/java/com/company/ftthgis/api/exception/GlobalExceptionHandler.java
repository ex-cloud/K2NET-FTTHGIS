package com.company.ftthgis.api.exception;

import lombok.Builder;
import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.NoSuchElementException;

@RestControllerAdvice
@Slf4j
public class GlobalExceptionHandler {

    @ExceptionHandler({NoSuchElementException.class, org.springframework.web.servlet.resource.NoResourceFoundException.class})
    public ResponseEntity<ErrorResponse> handleNotFound(Exception ex) {
        return buildResponse(HttpStatus.NOT_FOUND, "Resource not found", ex.getMessage());
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ErrorResponse> handleAccessDenied(AccessDeniedException ex) {
        return buildResponse(HttpStatus.FORBIDDEN, "Access denied",
                "You do not have permission to perform this action.");
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ErrorResponse> handleBadRequest(IllegalArgumentException ex) {
        return buildResponse(HttpStatus.BAD_REQUEST, ex.getMessage(), ex.getMessage());
    }

    @ExceptionHandler(IllegalStateException.class)
    public ResponseEntity<ErrorResponse> handleConflict(IllegalStateException ex) {
        log.warn("Business state conflict: {}", ex.getMessage());
        return buildResponse(HttpStatus.CONFLICT, "Conflict", ex.getMessage());
    }

    @ExceptionHandler(org.springframework.web.bind.MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleValidationException(org.springframework.web.bind.MethodArgumentNotValidException ex) {
        String msg = ex.getBindingResult().getFieldErrors().stream()
                .map(fe -> fe.getDefaultMessage() != null ? fe.getDefaultMessage() : (fe.getField() + " is invalid"))
                .findFirst()
                .orElse("Validation failed");
        log.warn("Request validation failed: {}", msg);
        return buildResponse(HttpStatus.BAD_REQUEST, msg, msg);
    }

    @ExceptionHandler(ActiveSessionConflictException.class)
    public ResponseEntity<ErrorResponse> handleActiveSessionConflict(ActiveSessionConflictException ex) {
        log.warn("Active impersonation session conflict: {}", ex.getMessage());
        return buildResponse(HttpStatus.CONFLICT, "Conflict", ex.getMessage());
    }

    @ExceptionHandler(QuotaExceededException.class)
    public ResponseEntity<ErrorResponse> handleQuotaExceeded(QuotaExceededException ex) {
        log.warn("Quota exceeded [{}]: {}", ex.getErrorCode(), ex.getMessage());
        ErrorResponse response = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.CONFLICT.value())
                .error(ex.getErrorCode() != null ? ex.getErrorCode() : "QUOTA_EXCEEDED")
                .message(ex.getMessage())
                .details("Current: " + ex.getCurrent() + ", Limit: " + ex.getMax())
                .build();
        return new ResponseEntity<>(response, HttpStatus.CONFLICT);
    }

    @ExceptionHandler(InvalidImpersonationSessionException.class)
    public ResponseEntity<ErrorResponse> handleInvalidImpersonationSession(InvalidImpersonationSessionException ex) {
        log.warn("Invalid impersonation session: {}", ex.getMessage());
        return buildResponse(HttpStatus.UNAUTHORIZED, "Unauthorized", ex.getMessage());
    }

    @ExceptionHandler(StepUpAuthRequiredException.class)
    public ResponseEntity<ErrorResponse> handleStepUpAuthRequired(StepUpAuthRequiredException ex) {
        log.warn("Step-up auth required: {}", ex.getMessage());
        ErrorResponse response = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.FORBIDDEN.value())
                .error("STEP_UP_AUTH_REQUIRED")
                .message("STEP_UP_AUTH_REQUIRED")
                .details(ex.getMessage())
                .build();
        return new ResponseEntity<>(response, HttpStatus.FORBIDDEN);
    }

    @ExceptionHandler(LicenseReadOnlyException.class)
    public ResponseEntity<ErrorResponse> handleLicenseReadOnly(LicenseReadOnlyException ex) {
        log.warn("🛡️ LICENSE GUARD: Read-only violation [{}]: {}", ex.getErrorCode(), ex.getMessage());
        ErrorResponse response = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.FORBIDDEN.value())
                .error(ex.getErrorCode())
                .message(ex.getMessage())
                .details("Lisensi organisasi dalam mode Hanya-Baca karena tagihan tertunggak.")
                .build();
        return new ResponseEntity<>(response, HttpStatus.FORBIDDEN);
    }

    @ExceptionHandler(SudoRequiredException.class)
    public ResponseEntity<Map<String, Object>> handleSudoRequired(SudoRequiredException ex) {
        log.warn("SUDO_REQUIRED [action={}, breakGlass={}]: {}", ex.getAction(), ex.isBreakGlassSession(), ex.getMessage());
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("timestamp", LocalDateTime.now());
        body.put("status", HttpStatus.FORBIDDEN.value());
        body.put("error", "SUDO_REQUIRED");
        body.put("code", "SUDO_REQUIRED");
        body.put("action", ex.getAction());
        body.put("isBreakGlass", ex.isBreakGlassSession());
        body.put("message", ex.getMessage());
        return new ResponseEntity<>(body, HttpStatus.FORBIDDEN);
    }

    @ExceptionHandler(org.springframework.web.server.ResponseStatusException.class)
    public ResponseEntity<ErrorResponse> handleResponseStatusException(org.springframework.web.server.ResponseStatusException ex) {
        HttpStatus resolved = HttpStatus.resolve(ex.getStatusCode().value());
        HttpStatus status = resolved != null ? resolved : HttpStatus.BAD_REQUEST;
        String cleanMessage = ex.getReason() != null && !ex.getReason().isBlank()
                ? ex.getReason()
                : status.getReasonPhrase();
        log.warn("HTTP {} response status violation: {}", status.value(), cleanMessage);
        return buildResponse(status, cleanMessage, cleanMessage);
    }

    /**
     * Handles business rule violations such as quota exceeded or geofencing violations.
     * Services throw RuntimeException directly for these cases.
     * Returns 400 Bad Request with the actual message so the frontend can display it.
     */
    @ExceptionHandler(RuntimeException.class)
    public ResponseEntity<ErrorResponse> handleRuntimeException(RuntimeException ex) {
        // Let Spring Security handle its own AccessDeniedException
        if (ex instanceof org.springframework.security.access.AccessDeniedException ade) {
            return handleAccessDenied(ade);
        }
        log.warn("Business rule violation: {}", ex.getMessage(), ex);
        return buildResponse(HttpStatus.BAD_REQUEST, ex.getMessage(), ex.getMessage());
    }

    @ExceptionHandler(org.springframework.dao.DataIntegrityViolationException.class)
    public ResponseEntity<ErrorResponse> handleDataIntegrityViolation(org.springframework.dao.DataIntegrityViolationException ex) {
        String sqlState = "23000";
        Throwable root = ex.getRootCause();
        if (root instanceof java.sql.SQLException sqlEx && sqlEx.getSQLState() != null) {
            sqlState = sqlEx.getSQLState();
        }
        String rootMsg = root != null ? root.getMessage() : ex.getMessage();
        log.warn("Database integrity violation [SQLState: {}]: {}", sqlState, ex.getMessage());

        String userFriendlyMsg = "Database constraint violation occurred.";
        if (rootMsg != null && rootMsg.contains("users_email_key")) {
            userFriendlyMsg = "An account with this email address already exists in the system.";
        }

        ErrorResponse response = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.CONFLICT.value())
                .error("DATA_INTEGRITY_VIOLATION")
                .message(userFriendlyMsg)
                .details("SQLState: " + sqlState + " - " + rootMsg)
                .build();
        return new ResponseEntity<>(response, HttpStatus.CONFLICT);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleGlobalException(Exception ex) {
        log.error("Unhandled exception occurred", ex);
        return buildResponse(HttpStatus.INTERNAL_SERVER_ERROR, "Internal server error",
                ex.getMessage() != null ? ex.getMessage() : "An unexpected error occurred.");
    }

    private ResponseEntity<ErrorResponse> buildResponse(HttpStatus status, String message, String details) {
        ErrorResponse response = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(status.value())
                .error(status.getReasonPhrase())
                .message(message)
                .details(details)
                .build();
        return new ResponseEntity<>(response, status);
    }

    @Data
    @Builder
    public static class ErrorResponse {
        private LocalDateTime timestamp;
        private int status;
        private String error;
        private String message;
        private String details;
    }
}
