package com.company.ftthgis.domain.bss.event;

import java.util.UUID;

/**
 * Domain event published when an ISP subscriber invoice exceeds due_date + grace_days and triggers auto-isolation.
 * Consumed by Phase 5 RADIUS/CoA bridge to switch the subscriber to the isolation profile & send RFC 5176 CoA Disconnect.
 */
public record InvoiceOverdueIsolateEvent(
        UUID organizationId,
        UUID projectId,
        UUID invoiceId,
        UUID subscriptionId,
        UUID customerId,
        String invoiceNumber,
        String isolationProfileName
) {
}
