package com.company.ftthgis.domain.analytics.service;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.analytics.dto.ExecutiveIspAnalyticsDto;
import com.company.ftthgis.domain.bss.entity.SubscriberInvoice;
import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.bss.repository.SubscriberInvoiceRepository;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.iot.repository.IotTelemetryDeviceRepository;
import com.company.ftthgis.domain.network.entity.ODP;
import com.company.ftthgis.domain.network.repository.HomepassRepository;
import com.company.ftthgis.domain.network.repository.NetworkPopRepository;
import com.company.ftthgis.domain.network.repository.ODPRepository;
import com.company.ftthgis.domain.outage.entity.NetworkOutage;
import com.company.ftthgis.domain.outage.repository.NetworkOutageRepository;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.upstream.entity.UpstreamBgpPeer;
import com.company.ftthgis.domain.upstream.repository.UpstreamBgpPeerRepository;
import com.company.ftthgis.domain.warehouse.entity.CpeOntAsset;
import com.company.ftthgis.domain.warehouse.entity.WarehouseItem;
import com.company.ftthgis.domain.warehouse.repository.CpeOntAssetRepository;
import com.company.ftthgis.domain.warehouse.repository.WarehouseItemRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.YearMonth;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ExecutiveIspAnalyticsService {

    private final ProjectRepository projectRepository;
    private final SubscriberSubscriptionRepository subscriptionRepository;
    private final SubscriberInvoiceRepository invoiceRepository;
    private final HomepassRepository homepassRepository;
    private final NetworkPopRepository popRepository;
    private final ODPRepository odpRepository;
    private final NetworkOutageRepository outageRepository;
    private final IotTelemetryDeviceRepository iotDeviceRepository;
    private final UpstreamBgpPeerRepository upstreamBgpPeerRepository;
    private final WarehouseItemRepository warehouseItemRepository;
    private final CpeOntAssetRepository ontAssetRepository;

    public ExecutiveIspAnalyticsDto getExecutiveSummary(String billingPeriod) {
        UUID orgId = requireOrgId();
        YearMonth ym = parsePeriod(billingPeriod);
        String periodStr = ym.toString();

        List<Project> projects = projectRepository.findByOrganizationId(orgId);
        List<SubscriberSubscription> allSubs = new ArrayList<>();
        for (Project p : projects) {
            allSubs.addAll(subscriptionRepository.findAllWithPlanByScope(orgId, p.getId()));
        }

        int activeSubs = 0;
        int isolatedSubs = 0;
        int terminatedSubs = 0;
        BigDecimal totalMrr = BigDecimal.ZERO;
        Map<UUID, Integer> activeSubsByProj = new HashMap<>();
        Map<UUID, BigDecimal> mrrByProj = new HashMap<>();

        for (SubscriberSubscription s : allSubs) {
            String st = s.getStatus() != null ? s.getStatus().toUpperCase(Locale.ROOT) : "";
            UUID projId = s.getProject() != null ? s.getProject().getId() : null;
            if ("ACTIVE".equals(st)) {
                activeSubs++;
                BigDecimal price = s.getMonthlyPriceOverride() != null
                        ? s.getMonthlyPriceOverride()
                        : (s.getPlan() != null && s.getPlan().getMonthlyPrice() != null ? s.getPlan().getMonthlyPrice() : BigDecimal.ZERO);
                totalMrr = totalMrr.add(price);
                if (projId != null) {
                    activeSubsByProj.merge(projId, 1, Integer::sum);
                    mrrByProj.merge(projId, price, BigDecimal::add);
                }
            } else if ("ISOLATED".equals(st) || "SUSPENDED".equals(st)) {
                isolatedSubs++;
            } else if ("TERMINATED".equals(st)) {
                terminatedSubs++;
            }
        }

        int totalSubs = allSubs.size();
        BigDecimal arpu = activeSubs > 0
                ? totalMrr.divide(BigDecimal.valueOf(activeSubs), 2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;
        BigDecimal churnRate = totalSubs > 0
                ? BigDecimal.valueOf(terminatedSubs * 100.0 / totalSubs).setScale(2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;

        // Billing & Collection across org invoices (real DB numbers)
        List<SubscriberInvoice> allInvoices = invoiceRepository.findByOrganizationId(orgId).stream()
                .filter(i -> i.getDeletedAt() == null && !"VOID".equalsIgnoreCase(i.getStatus()))
                .toList();

        int periodInvCount = 0;
        BigDecimal periodInvoiced = BigDecimal.ZERO;
        BigDecimal periodCollected = BigDecimal.ZERO;
        BigDecimal overdueExposure = BigDecimal.ZERO;

        Map<String, BigDecimal> invoicedByMonth = new HashMap<>();
        Map<String, BigDecimal> collectedByMonth = new HashMap<>();

        for (SubscriberInvoice inv : allInvoices) {
            BigDecimal total = inv.getTotalAmount() != null ? inv.getTotalAmount() : BigDecimal.ZERO;
            BigDecimal paid = inv.getPaidAmount() != null ? inv.getPaidAmount() : BigDecimal.ZERO;
            String invPeriod = inv.getBillingPeriod() != null ? inv.getBillingPeriod() : "";
            invoicedByMonth.merge(invPeriod, total, BigDecimal::add);
            collectedByMonth.merge(invPeriod, paid, BigDecimal::add);

            if (periodStr.equals(invPeriod)) {
                periodInvCount++;
                periodInvoiced = periodInvoiced.add(total);
                periodCollected = periodCollected.add(paid);
            }
            if ("OVERDUE".equalsIgnoreCase(inv.getStatus()) || "UNPAID".equalsIgnoreCase(inv.getStatus()) || "PARTIAL".equalsIgnoreCase(inv.getStatus())) {
                BigDecimal outstanding = total.subtract(paid).max(BigDecimal.ZERO);
                overdueExposure = overdueExposure.add(outstanding);
            }
        }

        BigDecimal collectionRatio = periodInvoiced.compareTo(BigDecimal.ZERO) > 0
                ? periodCollected.multiply(BigDecimal.valueOf(100)).divide(periodInvoiced, 2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;

        // Last 6 months trend ending at selected billingPeriod
        List<ExecutiveIspAnalyticsDto.MonthlyRevenuePoint> trend = new ArrayList<>();
        for (int i = 5; i >= 0; i--) {
            String m = ym.minusMonths(i).toString();
            BigDecimal inv = invoicedByMonth.getOrDefault(m, BigDecimal.ZERO);
            BigDecimal col = collectedByMonth.getOrDefault(m, BigDecimal.ZERO);
            BigDecimal ratio = inv.compareTo(BigDecimal.ZERO) > 0
                    ? col.multiply(BigDecimal.valueOf(100)).divide(inv, 2, RoundingMode.HALF_UP)
                    : BigDecimal.ZERO;
            trend.add(ExecutiveIspAnalyticsDto.MonthlyRevenuePoint.builder()
                    .period(m)
                    .invoicedIdr(inv)
                    .collectedIdr(col)
                    .collectionRatioPercent(ratio)
                    .build());
        }

        // ODP utilization & active outages per project
        Map<UUID, Integer> odpUsedByProj = new HashMap<>();
        Map<UUID, Integer> odpTotalByProj = new HashMap<>();
        int totalOdpUsed = 0;
        int totalOdpTotal = 0;
        for (ODP odp : odpRepository.findAll()) {
            UUID projId = odp.getProject() != null ? odp.getProject().getId() : null;
            UUID odpOrg = odp.getOrganizationIdValue() != null
                    ? odp.getOrganizationIdValue()
                    : (odp.getProject() != null && odp.getProject().getOrganization() != null ? odp.getProject().getOrganization().getId() : null);
            if (!orgId.equals(odpOrg) || projId == null) continue;
            int used = odp.getUsedPort() != null ? odp.getUsedPort() : 0;
            int tot = odp.getTotalPort() != null ? odp.getTotalPort() : 8;
            odpUsedByProj.merge(projId, used, Integer::sum);
            odpTotalByProj.merge(projId, tot, Integer::sum);
            totalOdpUsed += used;
            totalOdpTotal += tot;
        }

        Specification<NetworkOutage> activeOutageSpec = (root, query, cb) -> cb.and(
                cb.equal(root.get("organization").get("id"), orgId),
                cb.notEqual(cb.upper(root.get("status")), "RESOLVED")
        );
        List<NetworkOutage> activeOutageList = outageRepository.findAll(activeOutageSpec);
        Map<UUID, Integer> outagesByProj = new HashMap<>();
        for (NetworkOutage o : activeOutageList) {
            if (o.getProject() != null) {
                outagesByProj.merge(o.getProject().getId(), 1, Integer::sum);
            }
        }

        long totalHomepasses = 0;
        int totalIotAlarms = 0;
        List<ExecutiveIspAnalyticsDto.ProjectBreakdownRow> breakdown = new ArrayList<>();
        for (Project p : projects) {
            long hp = homepassRepository.countByProjectId(p.getId());
            totalHomepasses += hp;
            int popCount = popRepository.findByOrganizationIdAndProjectIdOrderByCodeAsc(orgId, p.getId()).size();
            int pActive = activeSubsByProj.getOrDefault(p.getId(), 0);
            BigDecimal takeUp = hp > 0
                    ? BigDecimal.valueOf(pActive * 100.0 / hp).setScale(2, RoundingMode.HALF_UP)
                    : BigDecimal.ZERO;
            int used = odpUsedByProj.getOrDefault(p.getId(), 0);
            int tot = odpTotalByProj.getOrDefault(p.getId(), 0);
            BigDecimal odpUtil = tot > 0
                    ? BigDecimal.valueOf(used * 100.0 / tot).setScale(2, RoundingMode.HALF_UP)
                    : BigDecimal.ZERO;
            int iotAlarms = (int) iotDeviceRepository.countByOrganizationIdAndProjectIdAndStatusIgnoreCase(orgId, p.getId(), "ALARM");
            totalIotAlarms += iotAlarms;

            breakdown.add(ExecutiveIspAnalyticsDto.ProjectBreakdownRow.builder()
                    .projectId(p.getId())
                    .projectName(p.getName())
                    .popCount(popCount)
                    .homepassCount(hp)
                    .activeSubscribers(pActive)
                    .takeUpRatePercent(takeUp)
                    .odpUsedPorts(used)
                    .odpTotalPorts(tot)
                    .odpUtilizationPercent(odpUtil)
                    .mrrIdr(mrrByProj.getOrDefault(p.getId(), BigDecimal.ZERO))
                    .activeOutages(outagesByProj.getOrDefault(p.getId(), 0))
                    .activeIotAlarms(iotAlarms)
                    .build());
        }

        BigDecimal globalTakeUp = totalHomepasses > 0
                ? BigDecimal.valueOf(activeSubs * 100.0 / totalHomepasses).setScale(2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;
        BigDecimal globalOdpUtil = totalOdpTotal > 0
                ? BigDecimal.valueOf(totalOdpUsed * 100.0 / totalOdpTotal).setScale(2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;

        // Upstream BGP backbone capacity & transit cost
        List<UpstreamBgpPeer> peers = upstreamBgpPeerRepository.findByOrganizationIdOrderByProviderNameAsc(orgId);
        long upstreamCap = peers.stream().mapToLong(p -> p.getCommittedCapacityMbps() != null ? p.getCommittedCapacityMbps() : 0).sum();
        int establishedPeers = (int) peers.stream().filter(p -> "ESTABLISHED".equalsIgnoreCase(p.getBgpState())).count();
        BigDecimal upstreamCost = peers.stream()
                .map(p -> p.getMonthlyCostIdr() != null ? p.getMonthlyCostIdr() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        // Warehouse valuation & installed ONTs
        List<WarehouseItem> whItems = warehouseItemRepository.findByOrganizationIdOrderByNameAsc(orgId);
        BigDecimal whValuation = whItems.stream()
                .map(i -> (i.getUnitCostIdr() != null ? i.getUnitCostIdr() : BigDecimal.ZERO)
                        .multiply(BigDecimal.valueOf(i.getQuantityOnHand() != null ? i.getQuantityOnHand() : 0)))
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        List<CpeOntAsset> onts = ontAssetRepository.findByOrganizationIdOrderByCreatedAtDesc(orgId);
        int installedOnts = (int) onts.stream().filter(o -> "INSTALLED_SUBSCRIBER".equalsIgnoreCase(o.getStatus())).count();

        return ExecutiveIspAnalyticsDto.builder()
                .billingPeriod(periodStr)
                .activeSubscribers(activeSubs)
                .isolatedSubscribers(isolatedSubs)
                .terminatedSubscribers(terminatedSubs)
                .totalSubscriptions(totalSubs)
                .mrrIdr(totalMrr)
                .arpuIdr(arpu)
                .churnRatePercent(churnRate)
                .periodInvoiceCount(periodInvCount)
                .periodInvoicedIdr(periodInvoiced)
                .periodCollectedIdr(periodCollected)
                .overdueExposureIdr(overdueExposure)
                .collectionRatioPercent(collectionRatio)
                .totalHomepasses(totalHomepasses)
                .totalOdpUsedPorts(totalOdpUsed)
                .totalOdpTotalPorts(totalOdpTotal)
                .takeUpRatePercent(globalTakeUp)
                .odpUtilizationPercent(globalOdpUtil)
                .activeOutages(activeOutageList.size())
                .activeIotAlarms(totalIotAlarms)
                .totalUpstreamCapacityMbps(upstreamCap)
                .establishedUpstreamPeers(establishedPeers)
                .totalUpstreamPeers(peers.size())
                .monthlyUpstreamCostIdr(upstreamCost)
                .estimatedGrossMarginIdr(totalMrr.subtract(upstreamCost))
                .warehouseValuationIdr(whValuation)
                .installedOntCount(installedOnts)
                .revenueTrend(trend)
                .projectBreakdown(breakdown)
                .build();
    }

    private YearMonth parsePeriod(String period) {
        if (!StringUtils.hasText(period)) return YearMonth.now();
        try {
            return YearMonth.parse(period.trim());
        } catch (Exception ex) {
            throw new IllegalArgumentException("Period must follow YYYY-MM format.");
        }
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization context is required.");
        return orgId;
    }
}
