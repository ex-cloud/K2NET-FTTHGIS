package com.company.ftthgis.domain.field.entity;

import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.util.UUID;

@Entity
@Table(name = "field_offline_tile_bundles")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class FieldOfflineTileBundle extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "project_id", nullable = false)
    private UUID projectId;

    @Column(name = "name", nullable = false, length = 160)
    private String name;

    @Column(name = "pmtiles_object_key", nullable = false, length = 512)
    private String pmtilesObjectKey;

    @Column(name = "bbox_geojson", columnDefinition = "TEXT")
    private String bboxGeojson;

    @Builder.Default
    @Column(name = "size_bytes", nullable = false)
    private Long sizeBytes = 0L;

    @Builder.Default
    @Column(name = "min_zoom", nullable = false)
    private Integer minZoom = 10;

    @Builder.Default
    @Column(name = "max_zoom", nullable = false)
    private Integer maxZoom = 18;

    @Builder.Default
    @Column(name = "bundle_version", nullable = false, length = 32)
    private String bundleVersion = "1.0.0";

    @Column(name = "sha256_checksum", length = 64)
    private String sha256Checksum;

    @Version
    @Builder.Default
    @Column(name = "version", nullable = false)
    private Long version = 0L;
}
