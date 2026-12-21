package com.company.ftthgis.domain.common;

import jakarta.persistence.EntityNotFoundException;
import org.hibernate.ObjectNotFoundException;

import java.util.function.Supplier;

/**
 * Defensive helper for reading fields off Hibernate LAZY @ManyToOne proxies
 * whose target entities use @SQLRestriction("deleted_at IS NULL").
 * Prevents soft-deleted parents (POP, Pole, FiberCable, OLT, ODC, ODP) from
 * throwing EntityNotFoundException / ObjectNotFoundException during DTO mapping.
 */
public final class JpaProxyUtils {

    private JpaProxyUtils() {}

    public static <T> T safeGet(Supplier<T> supplier) {
        if (supplier == null) {
            return null;
        }
        try {
            return supplier.get();
        } catch (EntityNotFoundException | ObjectNotFoundException ignored) {
            return null;
        }
    }
}
