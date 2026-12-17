package com.company.ftthgis.domain.cad.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CadAnnotationDto {
    private UUID id;
    private UUID projectId;
    private UUID workspaceId;
    private String code;
    private String title;
    private String body;
    /** SURVEY_NOTE | OBSTACLE | PERMIT | PHOTO_PIN */
    private String category;
    private String photoObjectKey;
    private String photoPreviewUrl;
    private Double lng;
    private Double lat;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    private String createdBy;
}
