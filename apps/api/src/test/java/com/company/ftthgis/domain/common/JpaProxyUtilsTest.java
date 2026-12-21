package com.company.ftthgis.domain.common;

import jakarta.persistence.EntityNotFoundException;
import org.hibernate.ObjectNotFoundException;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class JpaProxyUtilsTest {

    @Test
    void safeGet_returnsValueWhenSupplierSucceeds() {
        String code = JpaProxyUtils.safeGet(() -> "POP-DGO-01");
        assertThat(code).isEqualTo("POP-DGO-01");
    }

    @Test
    void safeGet_returnsNullWhenSupplierIsNull() {
        assertThat(JpaProxyUtils.<String>safeGet(null)).isNull();
    }

    @Test
    void safeGet_returnsNullOnEntityNotFoundException() {
        String result = JpaProxyUtils.safeGet(() -> {
            throw new EntityNotFoundException("Unable to find NetworkPop with id " + UUID.randomUUID());
        });
        assertThat(result).isNull();
    }

    @Test
    void safeGet_returnsNullOnHibernateObjectNotFoundException() {
        UUID missingId = UUID.randomUUID();
        String result = JpaProxyUtils.safeGet(() -> {
            throw new ObjectNotFoundException(missingId, "com.company.ftthgis.domain.network.entity.NetworkPole");
        });
        assertThat(result).isNull();
    }
}
