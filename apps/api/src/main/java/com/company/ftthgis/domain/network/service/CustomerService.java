package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.logging.AuditRequired;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.Point;
import java.util.UUID;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.config.tenant.TenantContext;
import com.company.ftthgis.domain.network.dto.CustomerDto;
import com.company.ftthgis.domain.network.entity.Customer;
import com.company.ftthgis.domain.network.entity.ODP;
import com.company.ftthgis.domain.network.repository.CustomerRepository;
import com.company.ftthgis.domain.network.repository.NetworkNodeRepository;
import com.company.ftthgis.domain.network.repository.ODPRepository;
import com.company.ftthgis.domain.tenant.entity.SubscriptionPlan;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import com.company.ftthgis.service.GeocodingService;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class CustomerService {

    private final CustomerRepository customerRepository;
    private final ODPRepository odpRepository;
    private final StatusPropagationService statusPropagationService;
    private final GeocodingService geocodingService;
    private final NetworkNodeRepository networkNodeRepository;
    private final ProjectRepository projectRepository;
    private final OrganizationRepository organizationRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.service.ProjectQuotaService projectQuotaService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository subscriberSubscriptionRepository;

    @Transactional(readOnly = true)
    public Page<CustomerDto> getCustomers(String search, String status, String name, String code, String odpCode, Pageable pageable) {
        return getCustomers(search, status, name, code, odpCode, null, pageable);
    }

    @Transactional(readOnly = true)
    public Page<CustomerDto> getCustomers(String search, String status, String name, String code, String odpCode, UUID projectId, Pageable pageable) {
        UUID orgId = OrganizationContext.getOrganizationId();
        Specification<Customer> spec = (root, query, cb) -> {
            var predicates = cb.conjunction();

            if (orgId != null) {
                predicates = cb.and(predicates, cb.equal(root.get("organization").get("id"), orgId));
            }
            if (projectId != null) {
                predicates = cb.and(predicates, cb.equal(root.get("project").get("id"), projectId));
            }
            
            if (StringUtils.hasText(search)) {
                String likePattern = "%" + search.toLowerCase() + "%";
                predicates = cb.and(predicates, cb.or(
                        cb.like(cb.lower(root.get("code")), likePattern),
                        cb.like(cb.lower(root.get("name")), likePattern)
                ));
            }
            
            if (StringUtils.hasText(status)) {
                String likePattern = "%" + status.toUpperCase() + "%";
                predicates = cb.and(predicates, cb.like(cb.upper(root.get("status")), likePattern));
            }
            
            if (StringUtils.hasText(code)) {
                String likePattern = "%" + code.toLowerCase() + "%";
                predicates = cb.and(predicates, cb.like(cb.lower(root.get("code")), likePattern));
            }

            if (StringUtils.hasText(odpCode)) {
                String likePattern = "%" + odpCode.toLowerCase() + "%";
                predicates = cb.and(predicates, cb.like(cb.lower(root.get("odp").get("code")), likePattern));
            }

            if (StringUtils.hasText(name)) {
                String likePattern = "%" + name.toLowerCase() + "%";
                predicates = cb.and(predicates, cb.like(cb.lower(root.get("name")), likePattern));
            }
            
            return predicates;
        };

        Page<Customer> page = customerRepository.findAll(spec, pageable);
        java.util.Map<UUID, com.company.ftthgis.domain.bss.entity.SubscriberSubscription> subMap = java.util.Collections.emptyMap();
        if (orgId != null && subscriberSubscriptionRepository != null && !page.isEmpty()) {
            java.util.List<UUID> ids = page.getContent().stream().map(Customer::getId).toList();
            subMap = subscriberSubscriptionRepository.findActiveOrPendingByOrgAndCustomerIds(orgId, ids).stream()
                    .collect(java.util.stream.Collectors.toMap(
                            s -> s.getCustomer().getId(),
                            s -> s,
                            (a, b) -> a
                    ));
        }
        final java.util.Map<UUID, com.company.ftthgis.domain.bss.entity.SubscriberSubscription> finalSubMap = subMap;
        return page.map(c -> toDto(c, finalSubMap.get(c.getId())));
    }

    @Transactional(readOnly = true)
    public CustomerDto getCustomerByCode(String code) {
        UUID orgId = OrganizationContext.getOrganizationId();
        Customer customer = (orgId != null
                ? customerRepository.findFirstByOrganizationIdAndCode(orgId, code)
                : customerRepository.findByCode(code))
                .orElseThrow(() -> new EntityNotFoundException("Customer not found: " + code));
        com.company.ftthgis.domain.bss.entity.SubscriberSubscription sub = (orgId != null && subscriberSubscriptionRepository != null)
                ? subscriberSubscriptionRepository.findNonTerminatedByOrgAndCustomerId(orgId, customer.getId()).orElse(null)
                : null;
        return toDto(customer, sub);
    }

    @AuditRequired(
        action = "CUSTOMER_REGISTERED",
        resourceType = "CUSTOMER",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "CUSTOMER",
        resourceIdExpression = "#dto.code"
    )
    public CustomerDto createCustomer(CustomerDto dto) {
        UUID orgId = OrganizationContext.getOrganizationId();
        UUID projectId = resolveProjectUuid(dto.getProjectId());

        boolean codeExists = (orgId != null && projectId != null)
                ? customerRepository.existsByOrganizationIdAndProjectIdAndCode(orgId, projectId, dto.getCode())
                : customerRepository.existsByCode(dto.getCode());
        if (codeExists) {
            throw new IllegalArgumentException("Customer Code already exists in this project");
        }

        // --- ABAC: Centralized Atomic Organization Quota Check (BE-05) ---
        if (orgId != null) {
            organizationRepository.findById(orgId).ifPresent(org -> {
                if (projectQuotaService != null) {
                    projectQuotaService.assertCanCreateCustomer(org);
                } else {
                    SubscriptionPlan plan = org.getSubscriptionPlan();
                    if (plan != null && plan.getMaxCustomers() != null) {
                        long currentCount = networkNodeRepository.countByOrganizationIdAndNodeType(orgId, "CUSTOMER");
                        if (currentCount >= plan.getMaxCustomers()) {
                            throw new com.company.ftthgis.api.exception.QuotaExceededException(
                                    "CUSTOMER_QUOTA_EXCEEDED",
                                    String.format("Quota exceeded: Your plan allows a maximum of %d Customers. Current count: %d.",
                                            plan.getMaxCustomers(), currentCount),
                                    (int) currentCount, plan.getMaxCustomers());
                        }
                    }
                }
            });
        }

        // --- ABAC: Geofencing Check ---
        // Geofencing is applied after coordinates are resolved (may come from geocoding)
        // so we build the point first, then validate
        UUID geofenceProjectId = projectId;

        Customer customer = new Customer();
        updateEntityFromDto(customer, dto);

        if (geofenceProjectId != null && customer.getGeom() != null) {
            projectRepository.findById(geofenceProjectId).ifPresent(project -> {
                if (project.getBoundaryGeom() != null) {
                    if (!project.getBoundaryGeom().contains(customer.getGeom())) {
                        throw new RuntimeException(
                                "Geofencing violation: Customer location is outside the project's boundary area.");
                    }
                    log.debug("✅ Customer geofencing OK for project: {}", geofenceProjectId);
                }
            });
        }

        Customer savedCustomer = customerRepository.save(customer);
        return toDto(savedCustomer);
    }

    @AuditRequired(
        action = "CUSTOMER_UPDATED",
        resourceType = "CUSTOMER",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "CUSTOMER",
        resourceIdExpression = "#id.toString()"
    )
    public CustomerDto updateCustomer(UUID id, CustomerDto dto) {
        Customer customer = customerRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Customer not found with ID: " + id));

        String oldStatus = customer.getStatus();
        String newStatus = dto.getStatus();
        String oldHealth = customer.getHealthStatus();
        String newHealth = dto.getHealthStatus();

        updateEntityFromDto(customer, dto);
        customer = customerRepository.save(customer);

        if (newStatus != null && !newStatus.equals(oldStatus)) {
            statusPropagationService.handleCustomerStatusChange(customer.getCode(), newStatus, dto.getLastNote());
        }

        if (newHealth != null && !newHealth.equals(oldHealth)) {
            statusPropagationService.handleCustomerHealthStatusChange(customer.getCode(), newHealth, dto.getLastNote());
        }

        return toDto(customer);
    }

    @AuditRequired(
        action = "CUSTOMER_DELETED",
        resourceType = "CUSTOMER",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "CUSTOMER",
        severity = "WARN",
        resourceIdExpression = "#id.toString()"
    )
    public String deleteCustomer(UUID id) {
        Customer customer = customerRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Customer not found"));
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId != null && customer.getOrganization() != null && !orgId.equals(customer.getOrganization().getId())) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.FORBIDDEN,
                    "Cross-tenant customer deletion forbidden.");
        }
        if (orgId != null && subscriberSubscriptionRepository != null
                && subscriberSubscriptionRepository.findNonTerminatedByOrgAndCustomerId(orgId, customer.getId()).isPresent()) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.CONFLICT,
                    "Cannot delete subscriber '" + customer.getCode() + "' while an active or pending broadband subscription exists. Terminate the subscription first.");
        }
        ODP parentOdp = customer.getOdp();
        if (parentOdp != null) {
            int used = parentOdp.getUsedPort() != null ? parentOdp.getUsedPort() : 0;
            parentOdp.setUsedPort(Math.max(0, used - 1));
            odpRepository.save(parentOdp);
        }
        String code = customer.getCode();
        customerRepository.delete(customer);
        return code;
    }

    private CustomerDto toDto(Customer customer) {
        return toDto(customer, null);
    }

    private CustomerDto toDto(Customer customer, com.company.ftthgis.domain.bss.entity.SubscriberSubscription sub) {
        CustomerDto dto = new CustomerDto();
        dto.setId(customer.getId());
        dto.setNodeType("CUSTOMER");
        dto.setCode(customer.getCode());
        dto.setName(customer.getName());
        dto.setPhone(customer.getPhone());
        dto.setAddress(customer.getAddress());
        dto.setStatus(customer.getStatus());
        dto.setHealthStatus(customer.getHealthStatus());
        dto.setGeom(customer.getGeom());
        if (customer.getOdp() != null) {
            String odpCode = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> customer.getOdp().getCode());
            if (odpCode != null) {
                dto.setOdpId(customer.getOdp().getId());
                dto.setOdpCode(odpCode);
            }
        }
        dto.setSplitterPortNumber(customer.getSplitterPortNumber());
        dto.setLastNote(customer.getLastNote());
        if (customer.getGeom() != null) {
            dto.setLng(customer.getGeom().getX());
            dto.setLat(customer.getGeom().getY());
        }
        if (customer.getProject() != null) {
            dto.setProjectId(customer.getProject().getId());
            dto.setProjectName(customer.getProject().getName());
        }
        if (sub != null) {
            dto.setSubscriptionId(sub.getId());
            dto.setSubscriptionStatus(sub.getStatus());
            dto.setPppoeUsername(sub.getPppoeUsername());
            dto.setOntSerialNumber(sub.getOntSerialNumber());
            if (sub.getPlan() != null) {
                dto.setActivePlanId(sub.getPlan().getId());
                dto.setActivePlanCode(sub.getPlan().getCode());
                dto.setActivePlanName(sub.getPlan().getName());
                dto.setEffectiveMonthlyPrice(
                        sub.getMonthlyPriceOverride() != null ? sub.getMonthlyPriceOverride() : sub.getPlan().getMonthlyPrice()
                );
            }
        }
        return dto;
    }

    private void updateEntityFromDto(Customer customer, CustomerDto dto) {
        customer.setCode(dto.getCode());
        customer.setName(dto.getName());
        customer.setPhone(dto.getPhone());
        customer.setAddress(dto.getAddress());

        if (dto.getStatus() != null) {
            customer.setStatus(dto.getStatus());
        } else if (customer.getId() == null) {
            customer.setStatus("ACTIVE");
        }

        if (dto.getHealthStatus() != null) {
            customer.setHealthStatus(dto.getHealthStatus());
        } else if (customer.getId() == null) {
            customer.setHealthStatus("UP");
        }

        Double lng = dto.getLng();
        Double lat = dto.getLat();
        
        if (lng == null || lat == null) {
            if (dto.getGeom() != null) {
                customer.setGeom(dto.getGeom());
            } else if (StringUtils.hasText(dto.getAddress())) {
                GeocodingService.GeocodeResult geocodeResult = geocodingService.geocode(dto.getAddress());
                if (geocodeResult != null) {
                    lng = geocodeResult.getLng();
                    lat = geocodeResult.getLat();
                }
            }
        }

        if (lng != null && lat != null) {
            GeometryFactory geometryFactory = new GeometryFactory();
            Point point = geometryFactory.createPoint(new Coordinate(lng, lat));
            point.setSRID(4326);
            customer.setGeom(point);
        }

        if (dto.getProjectId() != null) {
            projectRepository.findById(dto.getProjectId()).ifPresent(customer::setProject);
        }
        UUID targetProjectId = customer.getProject() != null ? customer.getProject().getId() : dto.getProjectId();
        UUID targetOrgId = customer.getOrganization() != null ? customer.getOrganization().getId() : OrganizationContext.getOrganizationId();

        ODP previousOdp = customer.getOdp();
        UUID prevOdpId = previousOdp != null ? previousOdp.getId() : null;
        if (dto.getOdpId() != null) {
            ODP newOdp = odpRepository.findById(dto.getOdpId())
                    .orElseThrow(() -> new EntityNotFoundException("ODP not found with ID: " + dto.getOdpId()));
            if (targetProjectId != null && newOdp.getProject() != null && !targetProjectId.equals(newOdp.getProject().getId())) {
                throw new IllegalArgumentException("Cross-project linking forbidden: ODP belongs to a different project.");
            }
            if (targetOrgId != null && newOdp.getOrganization() != null && !targetOrgId.equals(newOdp.getOrganization().getId())) {
                throw new IllegalArgumentException("Cross-tenant linking forbidden: ODP belongs to a different organization.");
            }
            int totalPort = newOdp.getTotalPort() != null ? newOdp.getTotalPort() : 16;
            int usedPort = newOdp.getUsedPort() != null ? newOdp.getUsedPort() : 0;
            if (dto.getSplitterPortNumber() != null) {
                if (dto.getSplitterPortNumber() < 1 || dto.getSplitterPortNumber() > totalPort) {
                    throw new IllegalArgumentException("Splitter port number must be between 1 and " + totalPort);
                }
                boolean occupied = customer.getId() != null
                        ? customerRepository.existsByOdpIdAndSplitterPortNumberAndIdNot(newOdp.getId(), dto.getSplitterPortNumber(), customer.getId())
                        : customerRepository.existsByOdpIdAndSplitterPortNumber(newOdp.getId(), dto.getSplitterPortNumber());
                if (occupied) {
                    throw new IllegalArgumentException("Splitter port #" + dto.getSplitterPortNumber() + " on ODP " + newOdp.getCode() + " is already occupied.");
                }
            }
            if (!newOdp.getId().equals(prevOdpId)) {
                if (usedPort >= totalPort) {
                    throw new IllegalArgumentException("ODP " + newOdp.getCode() + " has no available splitter ports (" + usedPort + "/" + totalPort + ").");
                }
                if (previousOdp != null) {
                    int prevUsed = previousOdp.getUsedPort() != null ? previousOdp.getUsedPort() : 0;
                    previousOdp.setUsedPort(Math.max(0, prevUsed - 1));
                    odpRepository.save(previousOdp);
                }
                newOdp.setUsedPort(usedPort + 1);
                odpRepository.save(newOdp);
            }
            customer.setOdp(newOdp);
            customer.setSplitterPortNumber(dto.getSplitterPortNumber());
        } else {
            if (previousOdp != null) {
                int prevUsed = previousOdp.getUsedPort() != null ? previousOdp.getUsedPort() : 0;
                previousOdp.setUsedPort(Math.max(0, prevUsed - 1));
                odpRepository.save(previousOdp);
            }
            customer.setOdp(null);
            customer.setSplitterPortNumber(null);
        }
        if (StringUtils.hasText(dto.getLastNote())) {
            customer.setLastNote(dto.getLastNote());
        }
    }

    private UUID resolveProjectUuid(UUID dtoProjectId) {
        if (dtoProjectId != null) {
            return dtoProjectId;
        }
        String raw = TenantContext.getTenantId();
        if (!StringUtils.hasText(raw)) {
            return null;
        }
        try {
            return UUID.fromString(raw.trim());
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }
}
