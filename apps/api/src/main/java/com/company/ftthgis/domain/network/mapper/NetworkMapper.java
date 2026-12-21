package com.company.ftthgis.domain.network.mapper;

/**
 * Build Trigger Comment - v2
 */

import com.company.ftthgis.domain.network.dto.AssetDto;
import com.company.ftthgis.domain.network.dto.FiberCableDto;
import com.company.ftthgis.domain.network.dto.ODCDto;
import com.company.ftthgis.domain.network.dto.ODPDto;
import com.company.ftthgis.domain.network.dto.OLTDto;
import com.company.ftthgis.domain.network.entity.Asset;
import com.company.ftthgis.domain.network.entity.FiberCable;
import com.company.ftthgis.domain.network.entity.ODC;
import com.company.ftthgis.domain.network.entity.ODP;
import com.company.ftthgis.domain.network.entity.OLT;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;
import org.mapstruct.ReportingPolicy;

@Mapper(componentModel = "spring", unmappedTargetPolicy = ReportingPolicy.IGNORE)
public interface NetworkMapper {

    @Mapping(target = "nodeType", constant = "ODC")
    @Mapping(target = "oltId", expression = "java(com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> odc.getOlt() != null && odc.getOlt().getCode() != null ? odc.getOlt().getId() : null))")
    @Mapping(target = "oltName", expression = "java(com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> odc.getOlt() != null ? odc.getOlt().getName() : null))")
    @Mapping(target = "oltCode", expression = "java(com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> odc.getOlt() != null ? odc.getOlt().getCode() : null))")
    @Mapping(target = "ponPortId", expression = "java(com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> odc.getPonPort() != null ? odc.getPonPort().getId() : null))")
    @Mapping(target = "ponPortIndex", expression = "java(com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> odc.getPonPort() != null ? odc.getPonPort().getPortIndex() : null))")
    @Mapping(target = "projectId", source = "project.id")
    ODCDto toODCDto(ODC odc);

    @Mapping(target = "nodeType", constant = "ODP")
    @Mapping(target = "odcId", expression = "java(com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> odp.getOdc() != null && odp.getOdc().getCode() != null ? odp.getOdc().getId() : null))")
    @Mapping(target = "odcName", expression = "java(com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> odp.getOdc() != null ? odp.getOdc().getName() : null))")
    @Mapping(target = "odcCode", expression = "java(com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> odp.getOdc() != null ? odp.getOdc().getCode() : null))")
    @Mapping(target = "projectId", source = "project.id")
    ODPDto toODPDto(ODP odp);

    @Mapping(target = "nodeType", constant = "OLT")
    @Mapping(target = "lng", expression = "java(olt.getGeom() != null ? olt.getGeom().getX() : null)")
    @Mapping(target = "lat", expression = "java(olt.getGeom() != null ? olt.getGeom().getY() : null)")
    @Mapping(target = "popId", expression = "java(com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> olt.getPop() != null && olt.getPop().getCode() != null ? olt.getPop().getId() : null))")
    @Mapping(target = "popCode", expression = "java(com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> olt.getPop() != null ? olt.getPop().getCode() : null))")
    @Mapping(target = "popName", expression = "java(com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> olt.getPop() != null ? olt.getPop().getName() : null))")
    @Mapping(target = "projectId", source = "project.id")
    OLTDto toOLTDto(OLT olt);

    @Mapping(target = "geom", source = "geometry")
    @Mapping(target = "cableType", source = "roadType")
    @Mapping(target = "projectId", source = "project.id")
    FiberCableDto toFiberCableDto(FiberCable cable);

    @Mapping(target = "geometry", source = "geom")
    FiberCable toEntity(FiberCableDto dto);

    @Mapping(target = "categoryName", source = "category.name")
    AssetDto toAssetDto(Asset asset);
}
