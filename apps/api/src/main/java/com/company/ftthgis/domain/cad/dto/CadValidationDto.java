package com.company.ftthgis.domain.cad.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.ArrayList;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CadValidationDto {
    private boolean valid;
    private int errorCount;
    private int warningCount;
    @Builder.Default
    private List<ValidationIssue> issues = new ArrayList<>();

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ValidationIssue {
        /** ERROR | WARNING */
        private String severity;
        /** DUPLICATE_IN_BATCH | EXISTS_IN_DB | MISSING_PARENT | INVALID_GEOMETRY */
        private String category;
        private String clientTempId;
        private String kind;
        private String code;
        private String message;
    }
}
