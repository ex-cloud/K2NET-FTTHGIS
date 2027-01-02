package com.company.ftthgis.api.user.dto;

import lombok.*;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PersonalSecuritySummaryDto {
    private String fullName;
    private String email;
    private String username;
    private String phone;
    private String avatarUrl;
    private boolean mfaEnabled;
    private boolean totpEnabled;
    private boolean passkeyEnabled;
    private boolean emailOtpEnabled;
    private boolean emailVerified;
    private boolean mfaEnforced;
    private String mfaEnforcementSource;
    private int trustedDevicesCount;
    private int activeSessionsCount;
    private List<String> linkedProviders;
    private boolean backupCodesConfigured;
    private int backupCodesRemaining;
    private int backupCodesTotal;
}

