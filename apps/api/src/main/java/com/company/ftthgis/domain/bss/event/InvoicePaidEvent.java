package com.company.ftthgis.domain.bss.event;

import java.math.BigDecimal;
import java.util.UUID;

/**
 * Domain event published when an ISP subscriber invoice is settled (via BYO PG webhook or manual receipt).
 * Consumed by Phase 5 RADIUS/CoA bridge to immediately restore PPPoE speed profile & CoA disconnect isolated sessions.
 */
public record InvoicePaidEvent(
        UUID organizationId,
        UUID projectId,
        UUID invoiceId,
        UUID subscriptionId,
        UUID customerId,
        String invoiceNumber,
        BigDecimal amountPaid,
        String paymentMethod
) {
}
