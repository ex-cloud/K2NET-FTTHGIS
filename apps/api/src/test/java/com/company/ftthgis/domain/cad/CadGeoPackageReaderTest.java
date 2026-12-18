package com.company.ftthgis.domain.cad;

import com.company.ftthgis.domain.cad.service.CadGeoPackageReader;
import com.company.ftthgis.domain.cad.service.CadGeoPackageWriter;
import com.company.ftthgis.domain.cad.service.CadGeoPackageWriter.ExportFeature;
import com.company.ftthgis.domain.cad.service.CadGeoPackageWriter.LayerSpec;
import org.junit.jupiter.api.Test;
import org.locationtech.jts.geom.*;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CadGeoPackageReaderTest {

    private static final GeometryFactory GF = new GeometryFactory(new PrecisionModel(), 4326);

    @Test
    @SuppressWarnings("unchecked")
    void roundTripsPointLineAndPolygonLayers() throws Exception {
        Point odp = GF.createPoint(new Coordinate(107.6376, -6.9038));
        LineString cable = GF.createLineString(new Coordinate[]{
                new Coordinate(107.6376, -6.9038),
                new Coordinate(107.6380, -6.9041)
        });
        Polygon zone = GF.createPolygon(new Coordinate[]{
                new Coordinate(107.63, -6.90),
                new Coordinate(107.64, -6.90),
                new Coordinate(107.64, -6.91),
                new Coordinate(107.63, -6.91),
                new Coordinate(107.63, -6.90)
        });

        byte[] gpkg = CadGeoPackageWriter.write(List.of(
                new LayerSpec("odps", "POINT", List.of(
                        new ExportFeature("1", "odps", "LIVE", "ODP-01", "ODP 01", "ACTIVE", "ODP", null, 8, null, null, odp, "{}")
                )),
                new LayerSpec("cables", "LINESTRING", List.of(
                        new ExportFeature("2", "cables", "LIVE", "CAB-01", "CAB 01", "ACTIVE", "DISTRIBUTION", null, 24, 52.0, null, cable, "{}")
                )),
                new LayerSpec("zones", "POLYGON", List.of(
                        new ExportFeature("3", "zones", "LIVE", "ZN-01", "Zone 1", "ACTIVE", "CLUSTER", null, null, null, 120000.0, zone, "{}")
                ))
        ));

        Map<String, Object> fc = CadGeoPackageReader.readToGeoJson(gpkg, 100);
        assertThat(fc.get("type")).isEqualTo("FeatureCollection");
        List<Map<String, Object>> features = (List<Map<String, Object>>) fc.get("features");
        assertThat(features).hasSize(3);
        assertThat(features).extracting(f -> ((Map<String, Object>) f.get("properties")).get("layer"))
                .containsExactlyInAnyOrder("odps", "cables", "zones");
        assertThat(features).extracting(f -> ((Map<String, Object>) f.get("geometry")).get("type"))
                .containsExactlyInAnyOrder("Point", "LineString", "Polygon");
    }

    @Test
    void rejectsNonSqlitePayload() {
        byte[] garbage = "not a sqlite file at all".getBytes(StandardCharsets.UTF_8);
        assertThatThrownBy(() -> CadGeoPackageReader.readToGeoJson(garbage, 100))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("SQLite");
    }
}
