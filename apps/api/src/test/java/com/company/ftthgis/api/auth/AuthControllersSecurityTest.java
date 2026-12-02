package com.company.ftthgis.api.auth;

import com.company.ftthgis.controller.auth.AuthController;
import org.junit.jupiter.api.Test;
import org.springframework.core.annotation.AnnotationUtils;
import org.springframework.security.access.prepost.PreAuthorize;

import java.lang.reflect.Method;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AuthControllersSecurityTest {

    @Test
    void authPasswordVerificationEndpointRequiresAuthentication() throws NoSuchMethodException {
        Method method = AuthController.class.getDeclaredMethod("verifyPassword", org.springframework.security.oauth2.jwt.Jwt.class, java.util.Map.class);
        PreAuthorize annotation = AnnotationUtils.findAnnotation(method, PreAuthorize.class);
        assertNotNull(annotation, "Password verification endpoint should require authentication");
    }

    @Test
    void legacyOAuthGateControllerMustNotExist() {
        assertThrows(
                ClassNotFoundException.class,
                () -> Class.forName("com.company.ftthgis.api.auth.OAuthGateController"),
                "Deprecated legacy NextAuth OAuthGateController must remain removed (BUG-SEC-F3-01)"
        );
    }
}
