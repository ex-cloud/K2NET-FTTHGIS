package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.domain.network.dto.OltCardDto;
import com.company.ftthgis.domain.network.dto.OltPonPortDto;
import com.company.ftthgis.domain.network.entity.OLT;
import com.company.ftthgis.domain.network.entity.OltCard;
import com.company.ftthgis.domain.network.entity.OltPonPort;
import com.company.ftthgis.domain.network.repository.ODCRepository;
import com.company.ftthgis.domain.network.repository.OLTRepository;
import com.company.ftthgis.domain.network.repository.OltCardRepository;
import com.company.ftthgis.domain.network.repository.OltPonPortRepository;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional
public class OltHardwareHierarchyService {

    private final OLTRepository oltRepository;
    private final OltCardRepository oltCardRepository;
    private final OltPonPortRepository oltPonPortRepository;
    private final ODCRepository odcRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.CustomerRepository customerRepository;

    @Transactional(readOnly = true)
    public List<OltCardDto> getCardsForOlt(UUID oltId) {
        List<OltCard> cards = oltCardRepository.findByOltIdOrderBySlotNumberAsc(oltId);
        return cards.stream().map(this::toCardDtoWithPorts).toList();
    }

    @Transactional(readOnly = true)
    public List<OltPonPortDto> getPonPortsForOlt(UUID oltId) {
        return oltPonPortRepository.findByOltIdOrderByPortIndexAsc(oltId)
                .stream()
                .map(this::toPonPortDto)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<OltPonPortDto> getPonPortsForProject(UUID orgId, UUID projectId) {
        if (orgId == null || projectId == null) return List.of();
        return oltPonPortRepository.findByOrganizationIdAndProjectIdOrderByPortIndexAsc(orgId, projectId)
                .stream()
                .map(this::toPonPortDto)
                .toList();
    }

    @AuditRequired(
        action = "OLT_CARD_CREATED",
        resourceType = "OLT_CARD",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "NETWORK_ASSET",
        resourceIdExpression = "#oltId.toString()"
    )
    public OltCardDto createCardWithPorts(UUID oltId, OltCardDto dto) {
        OLT olt = oltRepository.findById(oltId)
                .orElseThrow(() -> new EntityNotFoundException("OLT not found: " + oltId));
        if (dto.getSlotNumber() == null || dto.getSlotNumber() < 0 || dto.getSlotNumber() > 32) {
            throw new IllegalArgumentException("Slot number must be between 0 and 32");
        }
        if (oltCardRepository.existsByOltIdAndSlotNumber(oltId, dto.getSlotNumber())) {
            throw new IllegalArgumentException("Slot " + dto.getSlotNumber() + " already exists on OLT " + olt.getCode());
        }

        int portCount = (dto.getPortCount() != null && dto.getPortCount() >= 1 && dto.getPortCount() <= 32)
                ? dto.getPortCount()
                : 16;
        int defaultMaxOnt = (dto.getDefaultMaxOntPerPort() != null && dto.getDefaultMaxOntPerPort() >= 16 && dto.getDefaultMaxOntPerPort() <= 256)
                ? dto.getDefaultMaxOntPerPort()
                : 64;

        OltCard card = new OltCard();
        card.setOlt(olt);
        card.setOrganization(olt.getOrganization());
        card.setProject(olt.getProject());
        card.setSlotNumber(dto.getSlotNumber());
        card.setCardModel(StringUtils.hasText(dto.getCardModel()) ? dto.getCardModel().trim() : "GPFD");
        card.setPonTechnology(StringUtils.hasText(dto.getPonTechnology()) ? dto.getPonTechnology().trim().toUpperCase() : "GPON");
        card.setPortCount(portCount);
        card.setStatus(StringUtils.hasText(dto.getStatus()) ? dto.getStatus().trim().toUpperCase() : "ACTIVE");
        card = oltCardRepository.save(card);

        List<OltPonPort> ports = new ArrayList<>(portCount);
        for (int p = 1; p <= portCount; p++) {
            String index = "0/" + dto.getSlotNumber() + "/" + p;
            OltPonPort port = new OltPonPort();
            port.setOlt(olt);
            port.setCard(card);
            port.setOrganization(olt.getOrganization());
            port.setProject(olt.getProject());
            port.setPortIndex(index);
            port.setPortNumber(p);
            port.setMaxOntCapacity(defaultMaxOnt);
            port.setActiveOntCount(0);
            port.setStatus("ACTIVE");
            ports.add(port);
        }
        oltPonPortRepository.saveAll(ports);
        return toCardDtoWithPorts(card);
    }

    @AuditRequired(
        action = "OLT_CARD_DELETED",
        resourceType = "OLT_CARD",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "NETWORK_ASSET",
        severity = "WARN",
        resourceIdExpression = "#cardId.toString()"
    )
    public void deleteCard(UUID oltId, UUID cardId) {
        OltCard card = oltCardRepository.findByIdAndOltId(cardId, oltId)
                .orElseThrow(() -> new EntityNotFoundException("OLT card not found"));
        oltCardRepository.delete(card);
    }

    @AuditRequired(
        action = "OLT_PON_PORT_UPDATED",
        resourceType = "OLT_PON_PORT",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "NETWORK_ASSET",
        resourceIdExpression = "#portId.toString()"
    )
    public OltPonPortDto updatePonPort(UUID oltId, UUID portId, OltPonPortDto dto) {
        OltPonPort port = oltPonPortRepository.findByIdAndOltId(portId, oltId)
                .orElseThrow(() -> new EntityNotFoundException("PON port not found"));
        if (dto.getMaxOntCapacity() != null && dto.getMaxOntCapacity() >= 1 && dto.getMaxOntCapacity() <= 256) {
            port.setMaxOntCapacity(dto.getMaxOntCapacity());
        }
        if (dto.getActiveOntCount() != null && dto.getActiveOntCount() >= 0) {
            port.setActiveOntCount(dto.getActiveOntCount());
        }
        if (dto.getTxPowerDbm() != null) {
            port.setTxPowerDbm(dto.getTxPowerDbm());
        }
        if (dto.getVlanTag() != null) {
            port.setVlanTag(dto.getVlanTag());
        }
        if (dto.getDescription() != null) {
            port.setDescription(dto.getDescription().trim());
        }
        if (StringUtils.hasText(dto.getStatus())) {
            port.setStatus(dto.getStatus().trim().toUpperCase());
        }
        port = oltPonPortRepository.save(port);
        return toPonPortDto(port);
    }

    private OltCardDto toCardDtoWithPorts(OltCard card) {
        List<OltPonPortDto> ports = oltPonPortRepository.findByCardIdOrderByPortNumberAsc(card.getId())
                .stream()
                .map(this::toPonPortDto)
                .toList();
        return OltCardDto.builder()
                .id(card.getId())
                .oltId(card.getOlt() != null ? card.getOlt().getId() : null)
                .projectId(card.getProject() != null ? card.getProject().getId() : null)
                .slotNumber(card.getSlotNumber())
                .cardModel(card.getCardModel())
                .ponTechnology(card.getPonTechnology())
                .portCount(card.getPortCount())
                .status(card.getStatus())
                .ponPorts(ports)
                .build();
    }

    private OltPonPortDto toPonPortDto(OltPonPort port) {
        List<String> linkedCodes = odcRepository != null && port.getId() != null
                ? odcRepository.findByPonPortId(port.getId()).stream()
                    .map(com.company.ftthgis.domain.network.entity.ODC::getCode)
                    .toList()
                : List.of();
        long liveCustomerCount = customerRepository != null && port.getId() != null
                ? customerRepository.countByPonPortId(port.getId())
                : 0L;
        int effectiveActiveOnts = (int) Math.max(
                port.getActiveOntCount() != null ? port.getActiveOntCount() : 0,
                liveCustomerCount
        );
        String oltCode = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(
                () -> port.getOlt() != null ? port.getOlt().getCode() : null);
        Integer slotNumber = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(
                () -> port.getCard() != null ? port.getCard().getSlotNumber() : null);
        return OltPonPortDto.builder()
                .id(port.getId())
                .oltId(oltCode != null ? port.getOlt().getId() : null)
                .oltCode(oltCode)
                .cardId(slotNumber != null ? port.getCard().getId() : null)
                .slotNumber(slotNumber)
                .projectId(port.getProject() != null ? port.getProject().getId() : null)
                .portIndex(port.getPortIndex())
                .portNumber(port.getPortNumber())
                .maxOntCapacity(port.getMaxOntCapacity())
                .activeOntCount(effectiveActiveOnts)
                .txPowerDbm(port.getTxPowerDbm())
                .vlanTag(port.getVlanTag())
                .description(port.getDescription())
                .status(port.getStatus())
                .linkedOdcCount((long) linkedCodes.size())
                .linkedOdcCodes(linkedCodes)
                .build();
    }
}
