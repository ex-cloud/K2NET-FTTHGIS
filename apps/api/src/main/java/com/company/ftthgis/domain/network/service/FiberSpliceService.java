package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.domain.network.dto.FiberSpliceDto;
import com.company.ftthgis.domain.network.entity.FiberCore;
import com.company.ftthgis.domain.network.entity.FiberSplice;
import com.company.ftthgis.domain.network.entity.SplitterPort;
import com.company.ftthgis.domain.network.repository.FiberCoreRepository;
import com.company.ftthgis.domain.network.repository.FiberSpliceRepository;
import com.company.ftthgis.domain.network.repository.SplitterPortRepository;
import com.company.ftthgis.config.logging.AuditRequired;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class FiberSpliceService {

    private final FiberSpliceRepository spliceRepository;
    private final FiberCoreRepository coreRepository;
    private final SplitterPortRepository portRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.config.security.SpatialSecurityEvaluator spatialSecurityEvaluator;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.JointClosureRepository jointClosureRepository;

    private void assertCanAccessClosure(UUID closureId, String permission) {
        if (spatialSecurityEvaluator != null && !spatialSecurityEvaluator.canAccessClosure(closureId, permission)) {
            throw new org.springframework.security.access.AccessDeniedException("Access denied to joint closure: " + closureId);
        }
    }

    @Transactional(readOnly = true)
    public List<FiberSpliceDto> getSplicesByClosureId(UUID closureId) {
        assertCanAccessClosure(closureId, "network.view");
        return spliceRepository.findByJointClosureIdOrderByCreatedAtDesc(closureId)
                .stream()
                .map(this::toDto)
                .collect(Collectors.toList());
    }

    private void assertCanAccessCable(UUID cableId, String permission) {
        if (spatialSecurityEvaluator != null && !spatialSecurityEvaluator.canAccessCable(cableId, permission)) {
            throw new org.springframework.security.access.AccessDeniedException("Access denied to cable: " + cableId);
        }
    }

    private void assertCanAccessNode(UUID nodeId, String permission) {
        if (spatialSecurityEvaluator != null && !spatialSecurityEvaluator.canAccessNode(nodeId, permission)) {
            throw new org.springframework.security.access.AccessDeniedException("Access denied to node: " + nodeId);
        }
    }

    @Transactional(readOnly = true)
    public List<FiberSpliceDto> getSplicesByNodeId(UUID nodeId) {
        assertCanAccessNode(nodeId, "network.view");
        return spliceRepository.findByNodeId(nodeId)
                .stream()
                .map(this::toDto)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<FiberSpliceDto> getSplicesByPortId(UUID portId) {
        SplitterPort port = portRepository.findById(portId)
                .orElseThrow(() -> new EntityNotFoundException("Port not found: " + portId));
        assertCanAccessNode(port.getNodeId(), "network.view");
        return spliceRepository.findByPortId(portId)
                .stream()
                .map(this::toDto)
                .collect(Collectors.toList());
    }

    /**
     * Create a new splice connection.
     * This links two fiber cores through two ports, representing a physical splice point.
     */
    @AuditRequired(
            action = "FIBER_SPLICE_CREATED",
            resourceType = "NETWORK_SPLICE",
            scope = "PROJECT",
            category = "NETWORK",
            resourceIdExpression = "#result.id.toString()"
    )
    public FiberSpliceDto createSplice(FiberSpliceDto dto) {
        FiberCore fromCore = coreRepository.findById(dto.getFromCoreId())
                .orElseThrow(() -> new EntityNotFoundException("Source core not found: " + dto.getFromCoreId()));
        FiberCore toCore = coreRepository.findById(dto.getToCoreId())
                .orElseThrow(() -> new EntityNotFoundException("Target core not found: " + dto.getToCoreId()));

        // Strict Cross-Tenant & Cross-Project Ownership Verification (BUG-SEC-F4-07 & Fase 2 OSP)
        if (fromCore.getCable() != null) assertCanAccessCable(fromCore.getCable().getId(), "network.manage");
        if (toCore.getCable() != null) assertCanAccessCable(toCore.getCable().getId(), "network.manage");

        UUID fromProjectId = fromCore.getCable() != null && fromCore.getCable().getProject() != null
                ? fromCore.getCable().getProject().getId() : null;
        UUID toProjectId = toCore.getCable() != null && toCore.getCable().getProject() != null
                ? toCore.getCable().getProject().getId() : null;
        if (fromProjectId != null && toProjectId != null && !fromProjectId.equals(toProjectId)) {
            throw new org.springframework.security.access.AccessDeniedException(
                    "Cross-project splicing rejected: source and target cables belong to different projects");
        }

        if (dto.getJointClosureId() != null) {
            assertCanAccessClosure(dto.getJointClosureId(), "network.manage");
            if (jointClosureRepository != null) {
                var closure = jointClosureRepository.findById(dto.getJointClosureId())
                        .orElseThrow(() -> new EntityNotFoundException("Joint closure not found: " + dto.getJointClosureId()));
                UUID closureProjId = closure.getProject() != null ? closure.getProject().getId() : null;
                if (fromProjectId != null && closureProjId != null && !fromProjectId.equals(closureProjId)) {
                    throw new org.springframework.security.access.AccessDeniedException(
                            "Cross-project splicing rejected: joint closure belongs to a different project");
                }
            }
        }

        SplitterPort fromPort = null;
        if (dto.getFromPortId() != null) {
            fromPort = portRepository.findById(dto.getFromPortId())
                    .orElseThrow(() -> new EntityNotFoundException("Source port not found: " + dto.getFromPortId()));
            assertCanAccessNode(fromPort.getNodeId(), "network.manage");
        }
        SplitterPort toPort = null;
        if (dto.getToPortId() != null) {
            toPort = portRepository.findById(dto.getToPortId())
                    .orElseThrow(() -> new EntityNotFoundException("Target port not found: " + dto.getToPortId()));
            assertCanAccessNode(toPort.getNodeId(), "network.manage");
        }

        // Mark cores as USED
        fromCore.setStatus("USED");
        toCore.setStatus("USED");
        coreRepository.save(fromCore);
        coreRepository.save(toCore);

        // Mark ports as USED if specified
        if (fromPort != null) {
            fromPort.setStatus("USED");
            fromPort.setConnectedCore(fromCore);
            portRepository.save(fromPort);
        }
        if (toPort != null) {
            toPort.setStatus("USED");
            toPort.setConnectedCore(toCore);
            portRepository.save(toPort);
        }

        // Create splice record
        FiberSplice splice = new FiberSplice();
        splice.setFromCore(fromCore);
        splice.setToCore(toCore);
        splice.setFromPortId(dto.getFromPortId());
        splice.setToPortId(dto.getToPortId());
        splice.setJointClosureId(dto.getJointClosureId());
        splice.setSpliceType(dto.getSpliceType() != null ? dto.getSpliceType() : "FUSION");
        splice.setLossDb(dto.getLossDb());
        splice.setNotes(dto.getNotes());

        splice = spliceRepository.save(splice);
        log.info("Created splice: Core #{} ({}) → Core #{} ({})",
                fromCore.getCoreNumber(), fromCore.getCable().getCode(),
                toCore.getCoreNumber(), toCore.getCable().getCode());

        return toDto(splice);
    }

    /**
     * Delete a splice and free up the associated cores and ports.
     */
    @AuditRequired(
            action = "FIBER_SPLICE_DELETED",
            resourceType = "NETWORK_SPLICE",
            scope = "PROJECT",
            category = "NETWORK",
            resourceIdExpression = "#spliceId.toString()"
    )
    public void deleteSplice(UUID spliceId) {
        FiberSplice splice = spliceRepository.findById(spliceId)
                .orElseThrow(() -> new EntityNotFoundException("Splice not found: " + spliceId));

        if (splice.getFromCore() != null && splice.getFromCore().getCable() != null) {
            assertCanAccessCable(splice.getFromCore().getCable().getId(), "network.manage");
        }
        if (splice.getToCore() != null && splice.getToCore().getCable() != null) {
            assertCanAccessCable(splice.getToCore().getCable().getId(), "network.manage");
        }

        // Free cores
        splice.getFromCore().setStatus("AVAILABLE");
        splice.getToCore().setStatus("AVAILABLE");
        coreRepository.save(splice.getFromCore());
        coreRepository.save(splice.getToCore());

        // Free ports
        if (splice.getFromPortId() != null) {
            portRepository.findById(splice.getFromPortId()).ifPresent(port -> {
                port.setStatus("AVAILABLE");
                port.setConnectedCore(null);
                portRepository.save(port);
            });
        }
        if (splice.getToPortId() != null) {
            portRepository.findById(splice.getToPortId()).ifPresent(port -> {
                port.setStatus("AVAILABLE");
                port.setConnectedCore(null);
                portRepository.save(port);
            });
        }

        spliceRepository.delete(splice);
        log.info("Deleted splice {} and freed associated cores/ports", spliceId);
    }

    private FiberSpliceDto toDto(FiberSplice splice) {
        FiberSpliceDto dto = new FiberSpliceDto();
        dto.setId(splice.getId());
        dto.setFromCoreId(splice.getFromCore().getId());
        dto.setToCoreId(splice.getToCore().getId());
        dto.setFromPortId(splice.getFromPortId());
        dto.setToPortId(splice.getToPortId());
        dto.setJointClosureId(splice.getJointClosureId());
        if (splice.getJointClosureId() != null && jointClosureRepository != null) {
            jointClosureRepository.findById(splice.getJointClosureId())
                    .ifPresent(jc -> dto.setJointClosureCode(jc.getCode()));
        }
        dto.setSpliceType(splice.getSpliceType());
        dto.setLossDb(splice.getLossDb());
        dto.setNotes(splice.getNotes());

        // Display names (guard soft-deleted parent cables)
        String fromCableCode = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(
                () -> splice.getFromCore().getCable() != null ? splice.getFromCore().getCable().getCode() : null);
        String toCableCode = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(
                () -> splice.getToCore().getCable() != null ? splice.getToCore().getCable().getCode() : null);
        dto.setFromCoreName("Core #" + splice.getFromCore().getCoreNumber()
                + " (" + splice.getFromCore().getColor() + ") - " + (fromCableCode != null ? fromCableCode : "Deleted Cable"));
        dto.setToCoreName("Core #" + splice.getToCore().getCoreNumber()
                + " (" + splice.getToCore().getColor() + ") - " + (toCableCode != null ? toCableCode : "Deleted Cable"));

        // Port names
        if (splice.getFromPortId() != null) {
            portRepository.findById(splice.getFromPortId()).ifPresent(port ->
                dto.setFromPortName("Port " + port.getPortNumber() + " (" + port.getDirection() + ") - Node " + port.getNodeId()));
        }
        if (splice.getToPortId() != null) {
            portRepository.findById(splice.getToPortId()).ifPresent(port ->
                dto.setToPortName("Port " + port.getPortNumber() + " (" + port.getDirection() + ") - Node " + port.getNodeId()));
        }

        return dto;
    }
}
