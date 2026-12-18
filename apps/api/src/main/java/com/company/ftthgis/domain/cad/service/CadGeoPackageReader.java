package com.company.ftthgis.domain.cad.service;

import org.locationtech.jts.geom.*;
import org.locationtech.jts.io.ParseException;
import org.locationtech.jts.io.WKBReader;
import org.sqlite.SQLiteConfig;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.*;
import java.util.*;

/**
 * Read-only OGC GeoPackage 1.2 (.gpkg) multi-layer reader backed by SQLite JDBC.
 * Validates SQLite magic header, opens strictly read-only, enforces feature caps,
 * converts Web Mercator (EPSG:3857) to WGS84 (EPSG:4326) when encountered,
 * and always deletes its temporary file in {@code finally}.
 */
public final class CadGeoPackageReader {

    public static final int MAX_FEATURES = 2500;
    private static final byte[] SQLITE_MAGIC = "SQLite format 3\0".getBytes(StandardCharsets.US_ASCII);
    private static final double WEB_MERCATOR_HALF = 20037508.342789244;

    private CadGeoPackageReader() {}

    public static Map<String, Object> readToGeoJson(byte[] bytes, int maxFeatures) throws IOException, SQLException {
        if (bytes == null || bytes.length < SQLITE_MAGIC.length) {
            throw new IllegalArgumentException("Invalid GeoPackage file: too small.");
        }
        for (int i = 0; i < SQLITE_MAGIC.length; i++) {
            if (bytes[i] != SQLITE_MAGIC[i]) {
                throw new IllegalArgumentException("Invalid GeoPackage file: not a SQLite database.");
            }
        }
        int cap = Math.max(1, Math.min(maxFeatures, MAX_FEATURES));
        Path tmp = Files.createTempFile("k2net-import-", ".gpkg");
        try {
            Files.write(tmp, bytes);
            SQLiteConfig cfg = new SQLiteConfig();
            cfg.setReadOnly(true);
            String jdbcUrl = "jdbc:sqlite:" + tmp.toAbsolutePath();
            List<Map<String, Object>> features = new ArrayList<>();
            boolean truncated = false;
            try (Connection conn = DriverManager.getConnection(jdbcUrl, cfg.toProperties())) {
                try (Statement st = conn.createStatement()) {
                    st.execute("PRAGMA query_only = ON");
                }
                List<LayerColumn> layers = discoverFeatureLayers(conn);
                WKBReader wkbReader = new WKBReader();
                for (LayerColumn layer : layers) {
                    int remaining = cap - features.size();
                    if (remaining <= 0) {
                        truncated = true;
                        break;
                    }
                    boolean hitCap = readLayer(conn, wkbReader, layer, remaining, features);
                    if (hitCap && features.size() >= cap) {
                        truncated = true;
                    }
                }
            }
            Map<String, Object> fc = new LinkedHashMap<>();
            fc.put("type", "FeatureCollection");
            fc.put("features", features);
            fc.put("truncated", truncated);
            return fc;
        } finally {
            Files.deleteIfExists(tmp);
        }
    }

    private record LayerColumn(String tableName, String geomColumn, int srsId) {}

    private static List<LayerColumn> discoverFeatureLayers(Connection conn) throws SQLException {
        if (!tableExists(conn, "gpkg_contents") || !tableExists(conn, "gpkg_geometry_columns")) {
            throw new IllegalArgumentException("Invalid GeoPackage: missing gpkg_contents or gpkg_geometry_columns.");
        }
        String sql = "SELECT c.table_name, g.column_name, COALESCE(g.srs_id, c.srs_id, 4326) " +
                "FROM gpkg_contents c " +
                "JOIN gpkg_geometry_columns g ON c.table_name = g.table_name " +
                "JOIN sqlite_master m ON m.type = 'table' AND m.name = c.table_name " +
                "WHERE LOWER(c.data_type) = 'features' " +
                "ORDER BY c.table_name";
        List<LayerColumn> result = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql);
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                String tbl = rs.getString(1);
                String col = rs.getString(2);
                int srs = rs.getInt(3);
                if (tbl != null && !tbl.isBlank() && col != null && !col.isBlank()) {
                    result.add(new LayerColumn(tbl, col, srs));
                }
            }
        }
        return result;
    }

    private static boolean tableExists(Connection conn, String name) throws SQLException {
        try (PreparedStatement ps = conn.prepareStatement(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")) {
            ps.setString(1, name);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    private static boolean readLayer(
            Connection conn,
            WKBReader wkbReader,
            LayerColumn layer,
            int remaining,
            List<Map<String, Object>> out) throws SQLException {
        String quotedTable = quoteIdent(layer.tableName());
        String sql = "SELECT * FROM " + quotedTable + " LIMIT " + (remaining + 1);
        int added = 0;
        try (Statement st = conn.createStatement();
             ResultSet rs = st.executeQuery(sql)) {
            ResultSetMetaData meta = rs.getMetaData();
            int colCount = meta.getColumnCount();
            while (rs.next()) {
                byte[] blob = null;
                Map<String, Object> props = new LinkedHashMap<>();
                props.put("layer", layer.tableName());
                for (int i = 1; i <= colCount; i++) {
                    String colName = meta.getColumnName(i);
                    if (colName.equalsIgnoreCase(layer.geomColumn())) {
                        blob = rs.getBytes(i);
                    } else {
                        Object val = rs.getObject(i);
                        if (val != null && !(val instanceof byte[])) {
                            props.put(colName, val);
                        }
                    }
                }
                if (blob == null) continue;
                Geometry geom = parseGpkgGeometry(wkbReader, blob);
                if (geom == null || geom.isEmpty()) continue;
                Map<String, Object> geoJsonGeom = toGeoJsonGeometry(geom, layer.srsId());
                if (geoJsonGeom == null) continue;
                if (added >= remaining) {
                    return true;
                }
                Map<String, Object> feat = new LinkedHashMap<>();
                feat.put("type", "Feature");
                feat.put("geometry", geoJsonGeom);
                feat.put("properties", props);
                out.add(feat);
                added++;
            }
        }
        return false;
    }

    private static Geometry parseGpkgGeometry(WKBReader reader, byte[] blob) {
        if (blob.length < 8) return null;
        int wkbOffset = 0;
        if (blob[0] == 'G' && blob[1] == 'P') {
            int flags = blob[3] & 0xFF;
            if ((flags & 0x10) != 0) return null; // empty geometry flag
            int envCode = (flags >> 1) & 0x07;
            int envBytes = switch (envCode) {
                case 0 -> 0;
                case 1 -> 32;
                case 2, 3 -> 48;
                case 4 -> 64;
                default -> -1;
            };
            if (envBytes < 0 || blob.length <= 8 + envBytes) return null;
            wkbOffset = 8 + envBytes;
        }
        byte[] wkb = (wkbOffset == 0) ? blob : Arrays.copyOfRange(blob, wkbOffset, blob.length);
        try {
            return reader.read(wkb);
        } catch (ParseException | RuntimeException ex) {
            return null;
        }
    }

    private static double[] toLonLat(Coordinate c, int srsId) {
        double x = c.x;
        double y = c.y;
        if (srsId == 3857 || srsId == 900913) {
            double lon = (x / WEB_MERCATOR_HALF) * 180.0;
            double lat = (Math.atan(Math.exp((y / WEB_MERCATOR_HALF) * Math.PI)) * 360.0 / Math.PI) - 90.0;
            return validLonLat(lon, lat) ? new double[]{round6(lon), round6(lat)} : null;
        }
        return validLonLat(x, y) ? new double[]{round6(x), round6(y)} : null;
    }

    private static boolean validLonLat(double lon, double lat) {
        return Double.isFinite(lon) && Double.isFinite(lat)
                && lon >= -180.0 && lon <= 180.0 && lat >= -90.0 && lat <= 90.0;
    }

    private static double round6(double v) {
        return Math.round(v * 1_000_000.0) / 1_000_000.0;
    }

    private static Map<String, Object> toGeoJsonGeometry(Geometry g, int srsId) {
        if (g instanceof Point p) {
            double[] ll = toLonLat(p.getCoordinate(), srsId);
            return ll == null ? null : Map.of("type", "Point", "coordinates", ll);
        }
        if (g instanceof LineString ls) {
            List<double[]> pts = coordsToList(ls.getCoordinates(), srsId);
            return pts.size() >= 2 ? Map.of("type", "LineString", "coordinates", pts) : null;
        }
        if (g instanceof Polygon poly) {
            List<double[]> ring = coordsToList(poly.getExteriorRing().getCoordinates(), srsId);
            return ring.size() >= 3 ? Map.of("type", "Polygon", "coordinates", List.of(ring)) : null;
        }
        if (g instanceof GeometryCollection gc && gc.getNumGeometries() > 0) {
            return toGeoJsonGeometry(gc.getGeometryN(0), srsId);
        }
        return null;
    }

    private static List<double[]> coordsToList(Coordinate[] coords, int srsId) {
        List<double[]> list = new ArrayList<>(coords.length);
        for (Coordinate c : coords) {
            double[] ll = toLonLat(c, srsId);
            if (ll != null) list.add(ll);
        }
        return list;
    }

    private static String quoteIdent(String raw) {
        return "\"" + raw.replace("\"", "\"\"") + "\"";
    }
}
