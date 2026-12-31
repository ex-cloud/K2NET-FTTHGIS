package com.company.ftthgis.domain.field.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

public final class FieldOpsDtos {

    private FieldOpsDtos() {}

    public record FieldOfflineProjectItem(
            UUID id,
            String name,
            String code,
            String status
    ) {}

    public record FieldOfflineTaskItem(
            UUID id,
            UUID projectId,
            String title,
            String description,
            String status,
            String priority,
            String ticketSource,
            String assigneeId,
            Double latitude,
            Double longitude,
            LocalDateTime dueDate,
            LocalDateTime createdAt
    ) {}

    public record FieldOfflineOdpItem(
            UUID id,
            UUID projectId,
            String code,
            String status,
            String address,
            Integer totalPort,
            Integer usedPort,
            Integer availablePort,
            Double latitude,
            Double longitude
    ) {}

    public record FieldOfflineOntItem(
            UUID id,
            String serialNumber,
            String macAddress,
            String vendor,
            String model,
            String status,
            String assignedTechnician,
            UUID projectId,
            String warehouseLocation
    ) {}

    public record FieldOfflineSubscriptionItem(
            UUID id,
            UUID projectId,
            String contractNumber,
            String customerName,
            String planName,
            String status,
            String ontSerialNumber
    ) {}

    public record FieldOfflinePackDto(
            UUID organizationId,
            String organizationSlug,
            String organizationName,
            UUID selectedProjectId,
            OffsetDateTime generatedAt,
            double geofenceWarningMeters,
            List<FieldOfflineProjectItem> projects,
            List<FieldOfflineTaskItem> tasks,
            List<FieldOfflineOdpItem> odps,
            List<FieldOfflineOntItem> onts,
            List<FieldOfflineSubscriptionItem> subscriptions
    ) {}

    public record FieldSyncMutationRequest(
            @NotNull UUID clientMutationId,
            @NotNull UUID projectId,
            UUID taskId,
            @NotBlank String actionType,
            Double latitude,
            Double longitude,
            Double gpsAccuracyMeters,
            Double targetLatitude,
            Double targetLongitude,
            Double opticalRxDbm,
            String targetStatus,
            String ontSerialNumber,
            String ontTargetStatus,
            UUID subscriptionId,
            String photoObjectKey,
            String surveyCategory,
            String surveyTitle,
            String notes,
            OffsetDateTime deviceRecordedAt
    ) {}

    public record FieldSyncBatchRequest(
            @NotEmpty @Size(max = 100) List<@Valid FieldSyncMutationRequest> mutations
    ) {}

    public record FieldSyncMutationResult(
            UUID clientMutationId,
            String actionType,
            String status,
            boolean duplicate,
            UUID workLogId,
            UUID targetResourceId,
            Double distanceToTargetMeters,
            boolean geofenceWarning,
            String message
    ) {}

    public record FieldSyncBatchResponse(
            int totalReceived,
            int appliedCount,
            int conflictPreservedCount,
            int duplicateCount,
            int rejectedCount,
            OffsetDateTime serverTime,
            List<FieldSyncMutationResult> results
    ) {}

    public record FieldWorkLogDto(
            UUID id,
            UUID projectId,
            UUID taskId,
            UUID technicianUserId,
            String actionType,
            Double latitude,
            Double longitude,
            Double gpsAccuracyMeters,
            Double distanceToTargetMeters,
            boolean geofenceWarning,
            Double opticalRxDbm,
            String ontSerialNumber,
            String photoObjectKey,
            String notes,
            OffsetDateTime deviceRecordedAt,
            OffsetDateTime syncedAt,
            String syncStatus,
            UUID clientMutationId
    ) {}

    public record FieldOntLookupDto(
            boolean found,
            UUID id,
            String serialNumber,
            String macAddress,
            String vendor,
            String model,
            String status,
            String assignedTechnician,
            UUID projectId,
            UUID customerId,
            UUID subscriptionId,
            String warehouseLocation,
            String notes
    ) {}
}
