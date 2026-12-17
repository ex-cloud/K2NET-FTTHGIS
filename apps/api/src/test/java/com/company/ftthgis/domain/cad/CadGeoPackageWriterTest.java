package com.company.ftthgis.domain.cad;

import com.company.ftthgis.domain.cad.service.CadGeoPackageWriter;
import com.company.ftthgis.domain.cad.service.CadGeoPackageWriter.ExportFeature;
import com.company.ftthgis.domain.cad.service.CadGeoPackageWriter.LayerSpec;
import org.junit.jupiter.api.Test;
import org.locationtech.jts.geom.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class CadGeoPackageWriterTest {

    private static final GeometryFactory GF = new GeometryFactory(new PrecisionModel(), 4326);

    @Test
    void write_producesValidOgc12GeoPackageWithGpBinaryHeader() throws Exception {
        Point pt = GF.createPoint(new Coordinate(107.6191, -6.9175));
        LineString ls = GF.createLineString(new Coordinate[]{
                new Coordinate(107.619, -6.917),
                new Coordinate(107.620, -6.918)
        });
        List<LayerSpec> layers = List.of(
                new LayerSpec("odps", "POINT", List.of(
                        new ExportFeature("1", "odps", "LIVE", "ODP-01", "ODP-01", "ACTIVE", "ODP", "ODC-01", 16, null, null, pt, null)
                )),
                new LayerSpec("cables", "LINESTRING", List.of(
                        new ExportFeature("2", "cables", "DRAFT", "CAB-01", "CAB-01", "DRAFT", "DISTRIBUTION", "ODC-01", 24, 150.0, null, ls, null)
                ))
        );

        byte[] bytes = CadGeoPackageWriter.write(layers);
        assertThat(bytes).hasSizeGreaterThan(4096);
        assertThat(new String(bytes, 0, 15)).isEqualTo("SQLite format 3");

        Path tmp = Files.createTempFile("verify-gpkg-", ".gpkg");
        try {
            Files.write(tmp, bytes);
            try (Connection conn = DriverManager.getConnection("jdbc:sqlite:" + tmp);
                 Statement st = conn.createStatement()) {
                try (ResultSet rs = st.executeQuery("PRAGMA application_id")) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(0x47504B47);
                }
                try (ResultSet rs = st.executeQuery("PRAGMA user_version")) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(10200);
                }
                try (ResultSet rs = st.executeQuery("SELECT COUNT(*) FROM gpkg_contents WHERE table_name IN ('odps','cables')")) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(2);
                }
                try (ResultSet rs = st.executeQuery("SELECT code, source, geom FROM odps")) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getString("code")).isEqualTo("ODP-01");
                    assertThat(rs.getString("source")).isEqualTo("LIVE");
                    byte[] gp = rs.getBytes("geom");
                    assertThat(gp[0]).isEqualTo((byte) 'G');
                    assertThat(gp[1]).isEqualTo((byte) 'P');
                }
            }
        } finally {
            Files.deleteIfExists(tmp);
        }
    }
}
