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
    @Mapping(target = "oltId", source = "olt.id")
    @Mapping(target = "oltName", source = "olt.name")
    @Mapping(target = "oltCode", source = "olt.code")
    @Mapping(target = "ponPortId", source = "ponPort.id")
    @Mapping(target = "ponPortIndex", source = "ponPort.portIndex")
    @Mapping(target = "projectId", source = "project.id")
    ODCDto toODCDto(ODC odc);

    @Mapping(target = "nodeType", constant = "ODP")
    @Mapping(target = "odcId", source = "odc.id")
    @Mapping(target = "odcName", source = "odc.name")
    @Mapping(target = "odcCode", source = "odc.code")
    @Mapping(target = "projectId", source = "project.id")
    ODPDto toODPDto(ODP odp);

    @Mapping(target = "nodeType", constant = "OLT")
    @Mapping(target = "lng", expression = "java(olt.getGeom() != null ? olt.getGeom().getX() : null)")
    @Mapping(target = "lat", expression = "java(olt.getGeom() != null ? olt.getGeom().getY() : null)")
    @Mapping(target = "popId", source = "pop.id")
    @Mapping(target = "popCode", source = "pop.code")
    @Mapping(target = "popName", source = "pop.name")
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
