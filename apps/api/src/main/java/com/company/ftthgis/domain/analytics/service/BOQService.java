package com.company.ftthgis.domain.analytics.service;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.analytics.entity.MaterialPrice;
import com.company.ftthgis.domain.analytics.repository.MaterialPriceRepository;
import com.company.ftthgis.domain.network.repository.FiberCableRepository;
import com.company.ftthgis.domain.network.repository.NetworkNodeRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class BOQService {

    private final FiberCableRepository cableRepository;
    private final NetworkNodeRepository nodeRepository;
    private final MaterialPriceRepository priceRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.NetworkPopRepository popRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.NetworkPoleRepository poleRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.JointClosureRepository closureRepository;

    public List<MaterialPrice> getAllMaterialPrices() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            return priceRepository.findByOrganizationIdIsNull();
        }
        Map<String, MaterialPrice> merged = new LinkedHashMap<>();
        for (MaterialPrice mp : priceRepository.findByOrganizationIdOrOrganizationIdIsNull(orgId)) {
            MaterialPrice existing = merged.get(mp.getMaterialName());
            if (existing == null || mp.getOrganizationId() != null) {
                merged.put(mp.getMaterialName(), mp);
            }
        }
        return new ArrayList<>(merged.values());
    }

    private Optional<MaterialPrice> resolveMaterialPrice(String materialName) {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId != null) {
            Optional<MaterialPrice> override = priceRepository.findByOrganizationIdAndMaterialName(orgId, materialName);
            if (override.isPresent()) {
                return override;
            }
        }
        return priceRepository.findByOrganizationIdIsNullAndMaterialName(materialName);
    }

    public Map<String, Object> generateProjectBOQ(UUID projectId) {
        log.info("Generating BOQ for project: {}", projectId);

        // 1. Calculate Cable Lengths (Spatial Data)
        // Using native queries or sum in repo
        Double totalLength = cableRepository.sumLengthByProjectId(projectId);
        if (totalLength == null) totalLength = 0.0;

        // 2. Count Nodes by Type
        Map<String, Long> nodeCounts = new HashMap<>();
        // In reality, we'd query this efficiently
        nodeCounts.put("ODP", nodeRepository.countByTypeAndProjectId("ODP", projectId));
        nodeCounts.put("ODC", nodeRepository.countByTypeAndProjectId("ODC", projectId));
        nodeCounts.put("OLT", nodeRepository.countByTypeAndProjectId("OLT", projectId));
        if (popRepository != null) {
            long popCount = popRepository.count((root, q, cb) -> cb.equal(root.get("project").get("id"), projectId));
            nodeCounts.put("POP", popCount);
        }
        if (poleRepository != null) {
            long poleCount = poleRepository.countByProjectId(projectId);
            nodeCounts.put("Pole", poleCount);
        }
        if (closureRepository != null) {
            long closureCount = closureRepository.countByProjectId(projectId);
            nodeCounts.put("Joint Closure", closureCount);
        }

        // 3. Match with Prices
        List<Map<String, Object>> lineItems = new ArrayList<>();
        double grandTotal = 0.0;

        // Cable Item
        MaterialPrice cablePrice = resolveMaterialPrice("Fiber Cable Standard")
                .orElse(MaterialPrice.builder().price(15000.0).unit("METER").build()); // Fallback
        
        double cableTotal = totalLength * cablePrice.getPrice();
        lineItems.add(createItem("CBL-FO-STD", "Fiber Optic Cable", "CABLE", totalLength, cablePrice.getUnit(), cablePrice.getPrice(), cableTotal));
        grandTotal += cableTotal;

        // Node Items
        for (Map.Entry<String, Long> entry : nodeCounts.entrySet()) {
            if (entry.getValue() == 0) continue;
            
            MaterialPrice price = resolveMaterialPrice(entry.getKey() + " Standard")
                    .orElse(MaterialPrice.builder().price(500000.0).unit("UNIT").build());
            
            double itemTotal = entry.getValue() * price.getPrice();
            String codeSlug = entry.getKey().toUpperCase(Locale.ROOT).replace(' ', '_');
            lineItems.add(createItem("DEV-" + codeSlug + "-STD", entry.getKey() + " Device", "HARDWARE", entry.getValue().doubleValue(), price.getUnit(), price.getPrice(), itemTotal));
            grandTotal += itemTotal;
        }

        Map<String, Object> metadata = new HashMap<>();
        metadata.put("totalCableLengthKm", Math.round((totalLength / 1000.0) * 100.0) / 100.0);
        metadata.put("totalOdc", nodeCounts.getOrDefault("ODC", 0L));
        metadata.put("totalOdp", nodeCounts.getOrDefault("ODP", 0L));
        metadata.put("totalOlt", nodeCounts.getOrDefault("OLT", 0L));
        metadata.put("totalPop", nodeCounts.getOrDefault("POP", 0L));
        metadata.put("totalPoles", nodeCounts.getOrDefault("Pole", 0L));
        metadata.put("totalClosures", nodeCounts.getOrDefault("Joint Closure", 0L));

        Map<String, Object> result = new HashMap<>();
        result.put("projectId", projectId);
        result.put("generatedAt", new Date());
        result.put("items", lineItems);
        result.put("grandTotal", grandTotal);
        result.put("totalEstimatedCost", grandTotal);
        result.put("metadata", metadata);
        result.put("currency", "IDR");

        return result;
    }

    private Map<String, Object> createItem(String code, String name, String category, Double qty, String unit, Double unitPrice, Double total) {
        Map<String, Object> item = new HashMap<>();
        item.put("id", code);
        item.put("materialCode", code);
        item.put("materialName", name);
        item.put("category", category);
        item.put("description", name);
        item.put("quantity", qty);
        item.put("unit", unit);
        item.put("unitPrice", unitPrice);
        item.put("totalPrice", total);
        return item;
    }
}
