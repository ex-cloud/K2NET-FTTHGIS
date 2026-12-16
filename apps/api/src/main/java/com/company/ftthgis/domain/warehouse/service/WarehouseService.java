package com.company.ftthgis.domain.warehouse.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.warehouse.dto.CpeOntAssetDto;
import com.company.ftthgis.domain.warehouse.dto.CpeStockMovementDto;
import com.company.ftthgis.domain.warehouse.dto.WarehouseItemDto;
import com.company.ftthgis.domain.warehouse.entity.CpeOntAsset;
import com.company.ftthgis.domain.warehouse.entity.CpeStockMovement;
import com.company.ftthgis.domain.warehouse.entity.WarehouseItem;
import com.company.ftthgis.domain.warehouse.repository.CpeOntAssetRepository;
import com.company.ftthgis.domain.warehouse.repository.CpeStockMovementRepository;
import com.company.ftthgis.domain.warehouse.repository.WarehouseItemRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.criteria.Predicate;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class WarehouseService {

    public static final String WAREHOUSE_FEATURE_KEY = "feature.inventory.warehouse_ont";

    private static final Set<String> VALID_CATEGORIES = Set.of(
            "ONT_CPE", "SPLITTER", "ODP_BOX", "DROP_CABLE", "PATCHCORD", "CONNECTOR", "POLE", "CLOSURE", "OTHER");
    private static final Set<String> VALID_ONT_STATUSES = Set.of(
            "IN_WAREHOUSE", "ASSIGNED_TECH", "INSTALLED_SUBSCRIBER", "RMA", "RETIRED");

    private final WarehouseItemRepository itemRepository;
    private final CpeOntAssetRepository ontAssetRepository;
    private final CpeStockMovementRepository movementRepository;
    private final OrganizationRepository organizationRepository;
    private final ProjectRepository projectRepository;
    private final SubscriberSubscriptionRepository subscriptionRepository;
    private final TenantPackageSubscriptionService packageSubscriptionService;

    @Transactional(readOnly = true)
    public Map<String, Object> getSummary() {
        UUID orgId = requireOrgId();
        boolean unlocked = hasWarehouseEntitlement(orgId);
        List<WarehouseItem> items = itemRepository.findByOrganizationIdOrderByNameAsc(orgId);
        List<CpeOntAsset> onts = ontAssetRepository.findByOrganizationIdOrderByCreatedAtDesc(orgId);

        long lowStockCount = items.stream()
                .filter(i -> (i.getQuantityOnHand() != null ? i.getQuantityOnHand() : 0) <= (i.getMinStockThreshold() != null ? i.getMinStockThreshold() : 0))
                .count();
        BigDecimal totalValuation = items.stream()
                .map(i -> {
                    BigDecimal cost = i.getUnitCostIdr() != null ? i.getUnitCostIdr() : BigDecimal.ZERO;
                    int qty = i.getQuantityOnHand() != null ? i.getQuantityOnHand() : 0;
                    return cost.multiply(BigDecimal.valueOf(qty));
                })
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        long inWarehouseOnt = onts.stream().filter(o -> "IN_WAREHOUSE".equalsIgnoreCase(o.getStatus())).count();
        long assignedTechOnt = onts.stream().filter(o -> "ASSIGNED_TECH".equalsIgnoreCase(o.getStatus())).count();
        long installedOnt = onts.stream().filter(o -> "INSTALLED_SUBSCRIBER".equalsIgnoreCase(o.getStatus())).count();
        long rmaOnt = onts.stream().filter(o -> "RMA".equalsIgnoreCase(o.getStatus())).count();

        Map<String, Object> map = new LinkedHashMap<>();
        map.put("hasWarehouseEntitlement", unlocked);
        map.put("totalSkus", items.size());
        map.put("lowStockSkus", lowStockCount);
        map.put("totalStockValuationIdr", totalValuation);
        map.put("totalOntAssets", onts.size());
        map.put("inWarehouseOnts", inWarehouseOnt);
        map.put("assignedTechOnts", assignedTechOnt);
        map.put("installedOnts", installedOnt);
        map.put("rmaOnts", rmaOnt);
        return map;
    }

    // ── Material Inventory Items ──────────────────────────────────────────────

    @Transactional(readOnly = true)
    public Page<WarehouseItemDto> listItems(String category, String search, Pageable pageable) {
        UUID orgId = requireOrgId();
        String cat = StringUtils.hasText(category) && !"ALL".equalsIgnoreCase(category)
                ? category.trim().toUpperCase(Locale.ROOT)
                : null;
        String q = StringUtils.hasText(search) ? search.trim().toLowerCase(Locale.ROOT) : null;
        Specification<WarehouseItem> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("organization").get("id"), orgId));
            if (cat != null) {
                predicates.add(cb.equal(cb.upper(root.get("category")), cat));
            }
            if (q != null) {
                String pattern = "%" + q + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("sku")), pattern),
                        cb.like(cb.lower(root.get("name")), pattern)
                ));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
        Pageable effectivePage = withDefaultSort(pageable, Sort.by(Sort.Direction.ASC, "name"));
        return itemRepository.findAll(spec, effectivePage).map(this::toItemDto);
    }

    @AuditRequired(action = "WAREHOUSE_ITEM_CREATED", resourceType = "WAREHOUSE_ITEM", logGroup = "INVENTORY", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public WarehouseItemDto createItem(WarehouseItemDto dto) {
        UUID orgId = requireOrgId();
        assertWarehouseEntitlement(orgId);
        if (dto == null || !StringUtils.hasText(dto.getSku()) || !StringUtils.hasText(dto.getName())) {
            throw new IllegalArgumentException("SKU and item name are required.");
        }
        String sku = dto.getSku().trim().toUpperCase(Locale.ROOT);
        if (itemRepository.existsByOrganizationIdAndSkuIgnoreCase(orgId, sku)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Warehouse SKU '" + sku + "' already exists in this organization.");
        }
        String cat = normalizeCategory(dto.getCategory());
        int initQty = dto.getQuantityOnHand() != null ? dto.getQuantityOnHand() : 0;
        if (initQty < 0) {
            throw new IllegalArgumentException("Initial quantity cannot be negative.");
        }

        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        Project project = resolveOptionalProject(orgId, dto.getProjectId());

        WarehouseItem saved = itemRepository.save(WarehouseItem.builder()
                .organization(org)
                .project(project)
                .sku(sku)
                .name(dto.getName().trim())
                .category(cat)
                .unit(StringUtils.hasText(dto.getUnit()) ? dto.getUnit().trim().toUpperCase(Locale.ROOT) : "PCS")
                .quantityOnHand(initQty)
                .minStockThreshold(dto.getMinStockThreshold() != null && dto.getMinStockThreshold() >= 0 ? dto.getMinStockThreshold() : 10)
                .unitCostIdr(dto.getUnitCostIdr() != null && dto.getUnitCostIdr().compareTo(BigDecimal.ZERO) >= 0 ? dto.getUnitCostIdr() : BigDecimal.ZERO)
                .warehouseLocation(dto.getWarehouseLocation())
                .notes(dto.getNotes())
                .build());

        if (initQty > 0) {
            movementRepository.save(CpeStockMovement.builder()
                    .organization(org)
                    .project(project)
                    .item(saved)
                    .movementType("STOCK_IN")
                    .quantityDelta(initQty)
                    .referenceCode("INIT-" + sku)
                    .actorName(resolveActorName())
                    .notes("Initial warehouse stock registration")
                    .createdAt(LocalDateTime.now())
                    .build());
        }
        return toItemDto(saved);
    }

    @AuditRequired(action = "WAREHOUSE_ITEM_UPDATED", resourceType = "WAREHOUSE_ITEM", logGroup = "INVENTORY", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public WarehouseItemDto updateItem(UUID id, WarehouseItemDto dto) {
        UUID orgId = requireOrgId();
        assertWarehouseEntitlement(orgId);
        WarehouseItem item = itemRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Warehouse item not found."));
        if (StringUtils.hasText(dto.getSku())) {
            String nextSku = dto.getSku().trim().toUpperCase(Locale.ROOT);
            if (itemRepository.existsByOrganizationIdAndSkuIgnoreCaseAndIdNot(orgId, nextSku, id)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Warehouse SKU '" + nextSku + "' already exists.");
            }
            item.setSku(nextSku);
        }
        if (StringUtils.hasText(dto.getName())) item.setName(dto.getName().trim());
        if (StringUtils.hasText(dto.getCategory())) item.setCategory(normalizeCategory(dto.getCategory()));
        if (StringUtils.hasText(dto.getUnit())) item.setUnit(dto.getUnit().trim().toUpperCase(Locale.ROOT));
        if (dto.getMinStockThreshold() != null && dto.getMinStockThreshold() >= 0) item.setMinStockThreshold(dto.getMinStockThreshold());
        if (dto.getUnitCostIdr() != null && dto.getUnitCostIdr().compareTo(BigDecimal.ZERO) >= 0) item.setUnitCostIdr(dto.getUnitCostIdr());
        item.setProject(resolveOptionalProject(orgId, dto.getProjectId()));
        item.setWarehouseLocation(dto.getWarehouseLocation());
        item.setNotes(dto.getNotes());
        return toItemDto(itemRepository.save(item));
    }

    @AuditRequired(action = "WAREHOUSE_STOCK_ADJUSTED", resourceType = "WAREHOUSE_ITEM", logGroup = "INVENTORY", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public WarehouseItemDto adjustStock(UUID itemId, int quantityDelta, String referenceCode, String notes) {
        UUID orgId = requireOrgId();
        assertWarehouseEntitlement(orgId);
        if (quantityDelta == 0) {
            throw new IllegalArgumentException("Quantity delta must be non-zero.");
        }
        WarehouseItem item = itemRepository.findByIdAndOrganizationId(itemId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Warehouse item not found."));

        int nextQty = (item.getQuantityOnHand() != null ? item.getQuantityOnHand() : 0) + quantityDelta;
        if (nextQty < 0) {
            throw new IllegalArgumentException("Insufficient stock for SKU '" + item.getSku() + "'. Available: " + item.getQuantityOnHand());
        }
        item.setQuantityOnHand(nextQty);
        WarehouseItem saved = itemRepository.save(item);

        movementRepository.save(CpeStockMovement.builder()
                .organization(item.getOrganization())
                .project(item.getProject())
                .item(saved)
                .movementType(quantityDelta > 0 ? "STOCK_IN" : "STOCK_OUT")
                .quantityDelta(quantityDelta)
                .referenceCode(StringUtils.hasText(referenceCode) ? referenceCode.trim() : item.getSku())
                .actorName(resolveActorName())
                .notes(notes)
                .createdAt(LocalDateTime.now())
                .build());
        return toItemDto(saved);
    }

    @AuditRequired(action = "WAREHOUSE_ITEM_DELETED", resourceType = "WAREHOUSE_ITEM", logGroup = "INVENTORY", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public void deleteItem(UUID id) {
        UUID orgId = requireOrgId();
        assertWarehouseEntitlement(orgId);
        WarehouseItem item = itemRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Warehouse item not found."));
        long linkedOnts = ontAssetRepository.countByOrganizationIdAndItemId(orgId, id);
        if (linkedOnts > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Cannot delete SKU '" + item.getSku() + "' while " + linkedOnts + " serialized ONT/CPE unit(s) reference it.");
        }
        itemRepository.delete(item);
    }

    // ── Serialized ONT / CPE Assets ───────────────────────────────────────────

    @Transactional(readOnly = true)
    public Page<CpeOntAssetDto> listOntAssets(String status, String search, Pageable pageable) {
        UUID orgId = requireOrgId();
        String st = StringUtils.hasText(status) && !"ALL".equalsIgnoreCase(status)
                ? status.trim().toUpperCase(Locale.ROOT)
                : null;
        String q = StringUtils.hasText(search) ? search.trim().toLowerCase(Locale.ROOT) : null;
        Specification<CpeOntAsset> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("organization").get("id"), orgId));
            if (st != null) {
                predicates.add(cb.equal(cb.upper(root.get("status")), st));
            }
            if (q != null) {
                String pattern = "%" + q + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("serialNumber")), pattern),
                        cb.like(cb.lower(root.get("model")), pattern),
                        cb.like(cb.lower(cb.coalesce(root.get("assignedTechnician"), "")), pattern)
                ));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
        Pageable effectivePage = withDefaultSort(pageable, Sort.by(Sort.Direction.DESC, "updatedAt"));
        return ontAssetRepository.findAll(spec, effectivePage).map(this::toOntDto);
    }

    @AuditRequired(action = "CPE_ONT_REGISTERED", resourceType = "CPE_ONT_ASSET", logGroup = "INVENTORY", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public CpeOntAssetDto registerOntAsset(CpeOntAssetDto dto) {
        UUID orgId = requireOrgId();
        assertWarehouseEntitlement(orgId);
        if (dto == null || !StringUtils.hasText(dto.getSerialNumber()) || !StringUtils.hasText(dto.getModel())) {
            throw new IllegalArgumentException("ONT serial number and model are required.");
        }
        String sn = dto.getSerialNumber().trim().toUpperCase(Locale.ROOT);
        if (ontAssetRepository.existsByOrganizationIdAndSerialNumberIgnoreCase(orgId, sn)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "ONT Serial Number '" + sn + "' is already registered in this organization.");
        }
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        WarehouseItem item = dto.getItemId() != null
                ? itemRepository.findByIdAndOrganizationId(dto.getItemId(), orgId)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Warehouse SKU item not found."))
                : null;
        Project project = resolveOptionalProject(orgId, dto.getProjectId());

        CpeOntAsset saved = ontAssetRepository.save(CpeOntAsset.builder()
                .organization(org)
                .item(item)
                .project(project)
                .serialNumber(sn)
                .macAddress(StringUtils.hasText(dto.getMacAddress()) ? dto.getMacAddress().trim().toUpperCase(Locale.ROOT) : null)
                .vendor(StringUtils.hasText(dto.getVendor()) ? dto.getVendor().trim().toUpperCase(Locale.ROOT) : "HUAWEI")
                .model(dto.getModel().trim())
                .status("IN_WAREHOUSE")
                .warehouseLocation(dto.getWarehouseLocation())
                .purchaseDate(dto.getPurchaseDate())
                .warrantyUntil(dto.getWarrantyUntil())
                .notes(dto.getNotes())
                .build());

        // Increment linked ONT_CPE warehouse SKU quantity cleanly when inbound
        if (item != null) {
            item.setQuantityOnHand((item.getQuantityOnHand() != null ? item.getQuantityOnHand() : 0) + 1);
            itemRepository.save(item);
        }

        movementRepository.save(CpeStockMovement.builder()
                .organization(org)
                .project(project)
                .item(item)
                .ontAsset(saved)
                .movementType("ONT_INBOUND")
                .quantityDelta(1)
                .fromStatus(null)
                .toStatus("IN_WAREHOUSE")
                .referenceCode(sn)
                .actorName(resolveActorName())
                .notes(dto.getNotes() != null ? dto.getNotes() : "Inbound ONT serial registration")
                .createdAt(LocalDateTime.now())
                .build());
        return toOntDto(saved);
    }

    @AuditRequired(action = "CPE_ONT_UPDATED", resourceType = "CPE_ONT_ASSET", logGroup = "INVENTORY", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public CpeOntAssetDto updateOntAsset(UUID id, CpeOntAssetDto dto) {
        UUID orgId = requireOrgId();
        assertWarehouseEntitlement(orgId);
        CpeOntAsset asset = ontAssetRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "ONT asset not found."));

        if (dto == null) {
            throw new IllegalArgumentException("ONT update payload is required.");
        }

        if (StringUtils.hasText(dto.getSerialNumber())) {
            String nextSn = dto.getSerialNumber().trim().toUpperCase(Locale.ROOT);
            if (!nextSn.equalsIgnoreCase(asset.getSerialNumber())) {
                if (ontAssetRepository.existsByOrganizationIdAndSerialNumberIgnoreCase(orgId, nextSn)) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                            "ONT Serial Number '" + nextSn + "' is already registered in this organization.");
                }
                String oldSn = asset.getSerialNumber();
                asset.setSerialNumber(nextSn);
                if (asset.getSubscription() != null && oldSn.equalsIgnoreCase(asset.getSubscription().getOntSerialNumber())) {
                    SubscriberSubscription sub = asset.getSubscription();
                    sub.setOntSerialNumber(nextSn);
                    subscriptionRepository.save(sub);
                }
            }
        }

        if (StringUtils.hasText(dto.getVendor())) {
            asset.setVendor(dto.getVendor().trim().toUpperCase(Locale.ROOT));
        }
        if (StringUtils.hasText(dto.getModel())) {
            asset.setModel(dto.getModel().trim());
        }
        asset.setMacAddress(StringUtils.hasText(dto.getMacAddress()) ? dto.getMacAddress().trim().toUpperCase(Locale.ROOT) : null);
        asset.setWarehouseLocation(StringUtils.hasText(dto.getWarehouseLocation()) ? dto.getWarehouseLocation().trim() : null);
        asset.setPurchaseDate(dto.getPurchaseDate());
        asset.setWarrantyUntil(dto.getWarrantyUntil());
        asset.setNotes(StringUtils.hasText(dto.getNotes()) ? dto.getNotes().trim() : null);

        if (dto.getProjectId() != null) {
            asset.setProject(resolveOptionalProject(orgId, dto.getProjectId()));
        }

        // Safely update linked SKU while keeping IN_WAREHOUSE stock totals accurate
        UUID prevItemId = asset.getItem() != null ? asset.getItem().getId() : null;
        UUID nextItemId = dto.getItemId();
        if (!Objects.equals(prevItemId, nextItemId)) {
            WarehouseItem prevItem = asset.getItem();
            WarehouseItem nextItem = nextItemId != null
                    ? itemRepository.findByIdAndOrganizationId(nextItemId, orgId)
                            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Warehouse SKU item not found."))
                    : null;
            if ("IN_WAREHOUSE".equalsIgnoreCase(asset.getStatus())) {
                if (prevItem != null) {
                    prevItem.setQuantityOnHand(Math.max(0, (prevItem.getQuantityOnHand() != null ? prevItem.getQuantityOnHand() : 0) - 1));
                    itemRepository.save(prevItem);
                }
                if (nextItem != null) {
                    nextItem.setQuantityOnHand((nextItem.getQuantityOnHand() != null ? nextItem.getQuantityOnHand() : 0) + 1);
                    itemRepository.save(nextItem);
                }
            }
            asset.setItem(nextItem);
        }

        return toOntDto(ontAssetRepository.save(asset));
    }

    @AuditRequired(action = "CPE_ONT_LIFECYCLE_TRANSITION", resourceType = "CPE_ONT_ASSET", logGroup = "INVENTORY", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public CpeOntAssetDto transitionOntLifecycle(
            UUID ontId,
            String targetStatus,
            String assignedTechnician,
            UUID projectId,
            UUID subscriptionId,
            String notes) {
        UUID orgId = requireOrgId();
        assertWarehouseEntitlement(orgId);
        CpeOntAsset asset = ontAssetRepository.findByIdAndOrganizationId(ontId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "ONT asset not found."));

        String nextStatus = StringUtils.hasText(targetStatus) ? targetStatus.trim().toUpperCase(Locale.ROOT) : "";
        if (!VALID_ONT_STATUSES.contains(nextStatus)) {
            throw new IllegalArgumentException("Invalid target ONT status: " + targetStatus);
        }
        String prevStatus = asset.getStatus();
        if (nextStatus.equals(prevStatus)) {
            throw new IllegalArgumentException("ONT is already in status " + nextStatus + ".");
        }

        String movementType;
        int qtyDelta = 0;
        String refCode = asset.getSerialNumber();

        switch (nextStatus) {
            case "ASSIGNED_TECH" -> {
                if (!StringUtils.hasText(assignedTechnician)) {
                    throw new IllegalArgumentException("Assigned technician name/email is required.");
                }
                asset.setAssignedTechnician(assignedTechnician.trim());
                if (projectId != null) asset.setProject(resolveOptionalProject(orgId, projectId));
                asset.setCustomer(null);
                asset.setSubscription(null);
                movementType = "ASSIGN_TECH";
                if ("IN_WAREHOUSE".equals(prevStatus)) qtyDelta = -1;
            }
            case "INSTALLED_SUBSCRIBER" -> {
                if (subscriptionId == null) {
                    throw new IllegalArgumentException("Subscriber subscription is required to install an ONT.");
                }
                SubscriberSubscription sub = subscriptionRepository.findByIdAndOrganizationId(subscriptionId, orgId)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Subscriber contract not found."));
                asset.setSubscription(sub);
                asset.setCustomer(sub.getCustomer());
                asset.setProject(sub.getProject());
                if (StringUtils.hasText(assignedTechnician)) {
                    asset.setAssignedTechnician(assignedTechnician.trim());
                }
                // Sync ONT Serial Number directly onto live subscriber contract (Zero desync!)
                sub.setOntSerialNumber(asset.getSerialNumber());
                subscriptionRepository.save(sub);
                refCode = sub.getContractNumber();
                movementType = "INSTALL_SUBSCRIBER";
                if ("IN_WAREHOUSE".equals(prevStatus)) qtyDelta = -1;
            }
            case "IN_WAREHOUSE" -> {
                // Return from technician or churned subscriber
                clearSubscriberOntIfMatches(asset);
                asset.setCustomer(null);
                asset.setSubscription(null);
                asset.setAssignedTechnician(null);
                movementType = "RETURN_WAREHOUSE";
                qtyDelta = 1;
            }
            case "RMA" -> {
                clearSubscriberOntIfMatches(asset);
                asset.setCustomer(null);
                asset.setSubscription(null);
                movementType = "RMA";
                if ("IN_WAREHOUSE".equals(prevStatus)) qtyDelta = -1;
            }
            case "RETIRED" -> {
                clearSubscriberOntIfMatches(asset);
                asset.setCustomer(null);
                asset.setSubscription(null);
                asset.setAssignedTechnician(null);
                movementType = "RETIRE";
                if ("IN_WAREHOUSE".equals(prevStatus)) qtyDelta = -1;
            }
            default -> throw new IllegalArgumentException("Unsupported ONT status transition: " + nextStatus);
        }

        asset.setStatus(nextStatus);
        if (StringUtils.hasText(notes)) asset.setNotes(notes.trim());
        CpeOntAsset saved = ontAssetRepository.save(asset);

        // Keep linked warehouse SKU quantity synchronized when units leave or return to warehouse
        if (asset.getItem() != null && qtyDelta != 0) {
            WarehouseItem item = asset.getItem();
            int nextQty = Math.max(0, (item.getQuantityOnHand() != null ? item.getQuantityOnHand() : 0) + qtyDelta);
            item.setQuantityOnHand(nextQty);
            itemRepository.save(item);
        }

        movementRepository.save(CpeStockMovement.builder()
                .organization(asset.getOrganization())
                .project(asset.getProject())
                .item(asset.getItem())
                .ontAsset(saved)
                .movementType(movementType)
                .quantityDelta(qtyDelta)
                .fromStatus(prevStatus)
                .toStatus(nextStatus)
                .referenceCode(refCode)
                .actorName(resolveActorName())
                .notes(notes)
                .createdAt(LocalDateTime.now())
                .build());

        return toOntDto(saved);
    }

    @AuditRequired(action = "CPE_ONT_DELETED", resourceType = "CPE_ONT_ASSET", logGroup = "INVENTORY", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public void deleteOntAsset(UUID id) {
        UUID orgId = requireOrgId();
        assertWarehouseEntitlement(orgId);
        CpeOntAsset asset = ontAssetRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "ONT asset not found."));
        if ("INSTALLED_SUBSCRIBER".equalsIgnoreCase(asset.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Cannot delete ONT '" + asset.getSerialNumber() + "' while installed at a subscriber. Return to warehouse or mark RMA first.");
        }
        if ("IN_WAREHOUSE".equalsIgnoreCase(asset.getStatus()) && asset.getItem() != null) {
            WarehouseItem item = asset.getItem();
            item.setQuantityOnHand(Math.max(0, (item.getQuantityOnHand() != null ? item.getQuantityOnHand() : 0) - 1));
            itemRepository.save(item);
        }
        ontAssetRepository.delete(asset);
    }

    @Transactional(readOnly = true)
    public Page<CpeStockMovementDto> listMovements(String movementType, Pageable pageable) {
        UUID orgId = requireOrgId();
        String type = StringUtils.hasText(movementType) && !"ALL".equalsIgnoreCase(movementType)
                ? movementType.trim().toUpperCase(Locale.ROOT)
                : null;
        Specification<CpeStockMovement> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("organization").get("id"), orgId));
            if (type != null) {
                predicates.add(cb.equal(cb.upper(root.get("movementType")), type));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
        Pageable effectivePage = withDefaultSort(pageable, Sort.by(Sort.Direction.DESC, "createdAt"));
        return movementRepository.findAll(spec, effectivePage).map(this::toMovementDto);
    }

    private void clearSubscriberOntIfMatches(CpeOntAsset asset) {
        if (asset.getSubscription() != null
                && asset.getSerialNumber().equalsIgnoreCase(asset.getSubscription().getOntSerialNumber())) {
            SubscriberSubscription sub = asset.getSubscription();
            sub.setOntSerialNumber(null);
            subscriptionRepository.save(sub);
        }
    }

    private boolean hasWarehouseEntitlement(UUID orgId) {
        return packageSubscriptionService == null || packageSubscriptionService.hasActiveFeature(orgId, WAREHOUSE_FEATURE_KEY);
    }

    private void assertWarehouseEntitlement(UUID orgId) {
        if (!hasWarehouseEntitlement(orgId)) {
            throw new ResponseStatusException(HttpStatus.PAYMENT_REQUIRED,
                    "Warehouse & ONT Serial Lifecycle requires active PKG_WAREHOUSE_ONT_LIFECYCLE package or Enterprise plan.");
        }
    }

    private Project resolveOptionalProject(UUID orgId, UUID projectId) {
        if (projectId == null) return null;
        Project p = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        UUID projOrgId = p.getOrganization() != null ? p.getOrganization().getId() : null;
        if (!orgId.equals(projOrgId)) {
            throw new AccessDeniedException("Cross-tenant project reference denied.");
        }
        return p;
    }

    private String normalizeCategory(String raw) {
        String cat = StringUtils.hasText(raw) ? raw.trim().toUpperCase(Locale.ROOT) : "OTHER";
        return VALID_CATEGORIES.contains(cat) ? cat : "OTHER";
    }

    private WarehouseItemDto toItemDto(WarehouseItem i) {
        int qty = i.getQuantityOnHand() != null ? i.getQuantityOnHand() : 0;
        int min = i.getMinStockThreshold() != null ? i.getMinStockThreshold() : 0;
        BigDecimal unitCost = i.getUnitCostIdr() != null ? i.getUnitCostIdr() : BigDecimal.ZERO;
        return WarehouseItemDto.builder()
                .id(i.getId())
                .projectId(i.getProject() != null ? i.getProject().getId() : null)
                .projectName(i.getProject() != null ? i.getProject().getName() : null)
                .sku(i.getSku())
                .name(i.getName())
                .category(i.getCategory())
                .unit(i.getUnit())
                .quantityOnHand(qty)
                .minStockThreshold(min)
                .lowStock(qty <= min)
                .unitCostIdr(unitCost)
                .totalValuationIdr(unitCost.multiply(BigDecimal.valueOf(qty)))
                .warehouseLocation(i.getWarehouseLocation())
                .notes(i.getNotes())
                .updatedAt(i.getUpdatedAt())
                .build();
    }

    private CpeOntAssetDto toOntDto(CpeOntAsset a) {
        return CpeOntAssetDto.builder()
                .id(a.getId())
                .itemId(a.getItem() != null ? a.getItem().getId() : null)
                .itemSku(a.getItem() != null ? a.getItem().getSku() : null)
                .projectId(a.getProject() != null ? a.getProject().getId() : null)
                .projectName(a.getProject() != null ? a.getProject().getName() : null)
                .customerId(a.getCustomer() != null ? a.getCustomer().getId() : null)
                .customerCode(a.getCustomer() != null ? a.getCustomer().getCode() : null)
                .customerName(a.getCustomer() != null ? a.getCustomer().getName() : null)
                .subscriptionId(a.getSubscription() != null ? a.getSubscription().getId() : null)
                .contractNumber(a.getSubscription() != null ? a.getSubscription().getContractNumber() : null)
                .serialNumber(a.getSerialNumber())
                .macAddress(a.getMacAddress())
                .vendor(a.getVendor())
                .model(a.getModel())
                .status(a.getStatus())
                .assignedTechnician(a.getAssignedTechnician())
                .warehouseLocation(a.getWarehouseLocation())
                .purchaseDate(a.getPurchaseDate())
                .warrantyUntil(a.getWarrantyUntil())
                .notes(a.getNotes())
                .updatedAt(a.getUpdatedAt())
                .build();
    }

    private CpeStockMovementDto toMovementDto(CpeStockMovement m) {
        return CpeStockMovementDto.builder()
                .id(m.getId())
                .projectId(m.getProject() != null ? m.getProject().getId() : null)
                .projectName(m.getProject() != null ? m.getProject().getName() : null)
                .itemId(m.getItem() != null ? m.getItem().getId() : null)
                .itemSku(m.getItem() != null ? m.getItem().getSku() : null)
                .itemName(m.getItem() != null ? m.getItem().getName() : null)
                .ontAssetId(m.getOntAsset() != null ? m.getOntAsset().getId() : null)
                .ontSerialNumber(m.getOntAsset() != null ? m.getOntAsset().getSerialNumber() : null)
                .movementType(m.getMovementType())
                .quantityDelta(m.getQuantityDelta())
                .fromStatus(m.getFromStatus())
                .toStatus(m.getToStatus())
                .referenceCode(m.getReferenceCode())
                .actorName(m.getActorName())
                .notes(m.getNotes())
                .createdAt(m.getCreatedAt())
                .build();
    }

    private String resolveActorName() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null) return "system";
        if (auth.getPrincipal() instanceof Jwt jwt) {
            String email = jwt.getClaimAsString("email");
            if (StringUtils.hasText(email)) return email.trim();
            String username = jwt.getClaimAsString("preferred_username");
            if (StringUtils.hasText(username)) return username.trim();
        }
        return StringUtils.hasText(auth.getName()) ? auth.getName() : "system";
    }

    private Pageable withDefaultSort(Pageable pageable, Sort defaultSort) {
        if (pageable == null || pageable.isUnpaged()) {
            return PageRequest.of(0, 50, defaultSort);
        }
        if (pageable.getSort().isUnsorted()) {
            return PageRequest.of(pageable.getPageNumber(), pageable.getPageSize(), defaultSort);
        }
        return pageable;
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization context is required.");
        }
        return orgId;
    }
}
