package com.company.ftthgis.domain.cad.service;

import org.locationtech.jts.geom.Envelope;
import org.locationtech.jts.geom.Geometry;
import org.locationtech.jts.io.ByteOrderValues;
import org.locationtech.jts.io.WKBWriter;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.*;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * Lightweight OGC GeoPackage 1.2 (.gpkg) multi-layer writer backed by SQLite JDBC.
 * Always writes to an isolated temp file and deletes it immediately in {@code finally}.
 */
public final class CadGeoPackageWriter {

    private static final int GPKG_APPLICATION_ID = 0x47504B47; // "GPKG"
    private static final int GPKG_USER_VERSION = 10200;        // OGC GeoPackage 1.2
    private static final String WGS84_WKT =
            "GEOGCS[\"WGS 84\",DATUM[\"WGS_1984\",SPHEROID[\"WGS 84\",6378137,298.257223563]]," +
            "PRIMEM[\"Greenwich\",0],UNIT[\"degree\",0.0174532925199433]]";

    private CadGeoPackageWriter() {}

    public record ExportFeature(
            String id,
            String layer,
            String source,
            String code,
            String name,
            String status,
            String category,
            String parentCode,
            Integer fiberCount,
            Double lengthMeters,
            Double areaSqm,
            Geometry geometry,
            String propsJson
    ) {}

    public record LayerSpec(String tableName, String geometryType, List<ExportFeature> features) {}

    public static byte[] write(List<LayerSpec> layers) throws IOException, SQLException {
        Path tmp = Files.createTempFile("k2net-export-", ".gpkg");
        try {
            String jdbcUrl = "jdbc:sqlite:" + tmp.toAbsolutePath();
            try (Connection conn = DriverManager.getConnection(jdbcUrl)) {
                conn.setAutoCommit(false);
                initMetadataTables(conn);
                WKBWriter wkbWriter = new WKBWriter(2, ByteOrderValues.LITTLE_ENDIAN);
                String nowIso = Instant.now().toString();
                for (LayerSpec layer : layers) {
                    writeLayer(conn, wkbWriter, layer, nowIso);
                }
                conn.commit();
            }
            return Files.readAllBytes(tmp);
        } finally {
            Files.deleteIfExists(tmp);
        }
    }

    private static void initMetadataTables(Connection conn) throws SQLException {
        try (Statement st = conn.createStatement()) {
            st.execute("PRAGMA application_id = " + GPKG_APPLICATION_ID);
            st.execute("PRAGMA user_version = " + GPKG_USER_VERSION);
            st.execute("CREATE TABLE gpkg_spatial_ref_sys (" +
                    "srs_name TEXT NOT NULL, srs_id INTEGER NOT NULL PRIMARY KEY, " +
                    "organization TEXT NOT NULL, organization_coordsys_id INTEGER NOT NULL, " +
                    "definition TEXT NOT NULL, description TEXT)");
            st.execute("CREATE TABLE gpkg_contents (" +
                    "table_name TEXT NOT NULL PRIMARY KEY, data_type TEXT NOT NULL, " +
                    "identifier TEXT UNIQUE, description TEXT DEFAULT '', " +
                    "last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), " +
                    "min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE, srs_id INTEGER, " +
                    "CONSTRAINT fk_gc_r_srs_id FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id))");
            st.execute("CREATE TABLE gpkg_geometry_columns (" +
                    "table_name TEXT NOT NULL, column_name TEXT NOT NULL, " +
                    "geometry_type_name TEXT NOT NULL, srs_id INTEGER NOT NULL, " +
                    "z TINYINT NOT NULL, m TINYINT NOT NULL, " +
                    "CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name), " +
                    "CONSTRAINT uk_gc_table_name UNIQUE (table_name))");
            st.execute("INSERT INTO gpkg_spatial_ref_sys VALUES ('Undefined cartesian SRS', -1, 'NONE', -1, 'undefined', '')");
            st.execute("INSERT INTO gpkg_spatial_ref_sys VALUES ('Undefined geographic SRS', 0, 'NONE', 0, 'undefined', '')");
        }
        try (PreparedStatement ps = conn.prepareStatement(
                "INSERT INTO gpkg_spatial_ref_sys VALUES (?, ?, ?, ?, ?, ?)")) {
            ps.setString(1, "WGS 84 geodetic");
            ps.setInt(2, 4326);
            ps.setString(3, "EPSG");
            ps.setInt(4, 4326);
            ps.setString(5, WGS84_WKT);
            ps.setString(6, "longitude/latitude coordinates in decimal degrees on the WGS 84 spheroid");
            ps.executeUpdate();
        }
    }

    private static void writeLayer(Connection conn, WKBWriter wkbWriter, LayerSpec layer, String nowIso) throws SQLException {
        String tbl = sanitizeIdentifier(layer.tableName());
        String geomType = sanitizeIdentifier(layer.geometryType());
        try (Statement st = conn.createStatement()) {
            st.execute("CREATE TABLE \"" + tbl + "\" (" +
                    "fid INTEGER PRIMARY KEY AUTOINCREMENT, " +
                    "geom " + geomType + ", " +
                    "feature_id TEXT, source TEXT, code TEXT, name TEXT, status TEXT, " +
                    "category TEXT, parent_code TEXT, fiber_count INTEGER, " +
                    "length_meters REAL, area_sqm REAL, props_json TEXT)");
        }
        Envelope env = new Envelope();
        String insertSql = "INSERT INTO \"" + tbl + "\" " +
                "(geom, feature_id, source, code, name, status, category, parent_code, fiber_count, length_meters, area_sqm, props_json) " +
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";
        try (PreparedStatement ps = conn.prepareStatement(insertSql)) {
            for (ExportFeature f : layer.features()) {
                if (f.geometry() != null && !f.geometry().isEmpty()) {
                    ps.setBytes(1, toGpkgBinary(wkbWriter, f.geometry()));
                    env.expandToInclude(f.geometry().getEnvelopeInternal());
                } else {
                    ps.setNull(1, Types.BLOB);
                }
                ps.setString(2, f.id());
                ps.setString(3, f.source());
                ps.setString(4, f.code());
                ps.setString(5, f.name());
                ps.setString(6, f.status());
                ps.setString(7, f.category());
                ps.setString(8, f.parentCode());
                if (f.fiberCount() != null) ps.setInt(9, f.fiberCount()); else ps.setNull(9, Types.INTEGER);
                if (f.lengthMeters() != null) ps.setDouble(10, f.lengthMeters()); else ps.setNull(10, Types.REAL);
                if (f.areaSqm() != null) ps.setDouble(11, f.areaSqm()); else ps.setNull(11, Types.REAL);
                ps.setString(12, f.propsJson());
                ps.addBatch();
            }
            ps.executeBatch();
        }
        try (PreparedStatement ps = conn.prepareStatement(
                "INSERT INTO gpkg_contents (table_name, data_type, identifier, description, last_change, min_x, min_y, max_x, max_y, srs_id) " +
                "VALUES (?, 'features', ?, ?, ?, ?, ?, ?, ?, 4326)")) {
            ps.setString(1, tbl);
            ps.setString(2, tbl);
            ps.setString(3, "K2NET FTTH GIS layer: " + tbl);
            ps.setString(4, nowIso);
            if (!env.isNull()) {
                ps.setDouble(5, env.getMinX());
                ps.setDouble(6, env.getMinY());
                ps.setDouble(7, env.getMaxX());
                ps.setDouble(8, env.getMaxY());
            } else {
                ps.setDouble(5, -180.0);
                ps.setDouble(6, -90.0);
                ps.setDouble(7, 180.0);
                ps.setDouble(8, 90.0);
            }
            ps.executeUpdate();
        }
        try (PreparedStatement ps = conn.prepareStatement(
                "INSERT INTO gpkg_geometry_columns VALUES (?, 'geom', ?, 4326, 0, 0)")) {
            ps.setString(1, tbl);
            ps.setString(2, geomType);
            ps.executeUpdate();
        }
    }

    public static byte[] toGpkgBinary(WKBWriter writer, Geometry geom) {
        byte[] wkb = writer.write(geom);
        ByteBuffer buf = ByteBuffer.allocate(8 + wkb.length).order(ByteOrder.LITTLE_ENDIAN);
        buf.put((byte) 'G');
        buf.put((byte) 'P');
        buf.put((byte) 0x00); // version 0
        buf.put((byte) 0x01); // little-endian, no envelope, standard binary
        buf.putInt(4326);     // SRID
        buf.put(wkb);
        return buf.array();
    }

    private static String sanitizeIdentifier(String raw) {
        return raw.replaceAll("[^a-zA-Z0-9_]", "");
    }

    public static Map<String, String> layerGeometryTypes() {
        return Map.of(
                "pops", "POINT",
                "olts", "POINT",
                "odcs", "POINT",
                "odps", "POINT",
                "poles", "POINT",
                "closures", "POINT",
                "homepasses", "POINT",
                "cables", "LINESTRING",
                "zones", "POLYGON",
                "annotations", "POINT"
        );
    }
}
