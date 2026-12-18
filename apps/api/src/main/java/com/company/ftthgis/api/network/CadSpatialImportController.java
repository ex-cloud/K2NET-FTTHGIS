package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.cad.service.CadGeoPackageReader;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Read-only spatial file parser for CAD Studio import/overlay (.gpkg, .kmz, and helpful .qgz inspection).
 * Does not persist any uploaded files or write to the database.
 */
@RestController
@RequestMapping("/api/v1/network/cad/import")
public class CadSpatialImportController {

    private static final long MAX_UPLOAD_BYTES = 15L * 1024 * 1024; // 15 MB
    private static final Pattern QGS_DATASOURCE_PATTERN =
            Pattern.compile("<datasource>([^<]+)</datasource>", Pattern.CASE_INSENSITIVE);

    @PostMapping(value = "/parse", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> parseSpatialFile(@RequestParam("file") MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Uploaded file is empty.");
        }
        if (file.getSize() > MAX_UPLOAD_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "File exceeds maximum allowed size of 15 MB.");
        }
        String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().trim();
        String lower = originalName.toLowerCase(Locale.ROOT);

        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to read uploaded file.");
        }
        if (bytes.length > MAX_UPLOAD_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "File exceeds maximum allowed size of 15 MB.");
        }

        if (lower.endsWith(".gpkg")) {
            return parseGeoPackage(bytes);
        }
        if (lower.endsWith(".kmz")) {
            return parseKmz(bytes);
        }
        if (lower.endsWith(".qgz")) {
            return inspectQgzProject(bytes);
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported format for server parse. Use .gpkg or .kmz.");
    }

    private ResponseEntity<Map<String, Object>> parseGeoPackage(byte[] bytes) {
        try {
            Map<String, Object> fc = CadGeoPackageReader.readToGeoJson(bytes, CadGeoPackageReader.MAX_FEATURES);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("format", "geojson");
            body.put("featureCollection", fc);
            return ResponseEntity.ok(body);
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, ex.getMessage());
        } catch (IOException | SQLException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Could not parse GeoPackage file.");
        }
    }

    private ResponseEntity<Map<String, Object>> parseKmz(byte[] bytes) {
        verifyZipMagic(bytes);
        String kml = extractZipTextEntry(bytes, "doc.kml", ".kml");
        if (kml == null || kml.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "KMZ archive does not contain a KML file.");
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("format", "kml");
        body.put("kmlText", kml);
        return ResponseEntity.ok(body);
    }

    private ResponseEntity<Map<String, Object>> inspectQgzProject(byte[] bytes) {
        verifyZipMagic(bytes);
        String qgs = extractZipTextEntry(bytes, null, ".qgs");
        Set<String> refs = new LinkedHashSet<>();
        if (qgs != null) {
            Matcher m = QGS_DATASOURCE_PATTERN.matcher(qgs);
            while (m.find() && refs.size() < 10) {
                String raw = m.group(1).trim();
                int pipe = raw.indexOf('|');
                String pathOnly = (pipe >= 0 ? raw.substring(0, pipe) : raw).trim();
                if (pathOnly.isEmpty() || pathOnly.contains("type=xyz") || pathOnly.startsWith("http")) continue;
                int slash = Math.max(pathOnly.lastIndexOf('/'), pathOnly.lastIndexOf('\\'));
                String base = slash >= 0 ? pathOnly.substring(slash + 1) : pathOnly;
                if (!base.isBlank()) refs.add(base);
            }
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("format", "qgz_project");
        body.put("referencedFiles", refs);
        return ResponseEntity.ok(body);
    }

    private void verifyZipMagic(byte[] bytes) {
        if (bytes.length < 4 || bytes[0] != 'P' || bytes[1] != 'K' || bytes[2] != 0x03 || bytes[3] != 0x04) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid ZIP archive header.");
        }
    }

    private String extractZipTextEntry(byte[] zipBytes, String preferredName, String suffix) {
        String fallback = null;
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
            ZipEntry entry;
            int entryCount = 0;
            while ((entry = zis.getNextEntry()) != null && entryCount < 200) {
                entryCount++;
                String name = entry.getName();
                if (entry.isDirectory() || name == null || name.contains("..") || name.startsWith("/") || name.startsWith("\\")) {
                    continue;
                }
                String lower = name.toLowerCase(Locale.ROOT);
                boolean isPreferred = preferredName != null && lower.equals(preferredName);
                boolean isMatch = lower.endsWith(suffix);
                if (!isPreferred && !isMatch) continue;

                String text = readBounded(zis);
                if (isPreferred) return text;
                if (fallback == null) fallback = text;
            }
        } catch (ResponseStatusException ex) {
            throw ex;
        } catch (IOException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Could not extract compressed archive.");
        }
        return fallback;
    }

    private String readBounded(ZipInputStream zis) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(8192);
        byte[] buf = new byte[8192];
        long total = 0;
        int n;
        while ((n = zis.read(buf)) != -1) {
            total += n;
            if (total > MAX_UPLOAD_BYTES) {
                throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Extracted archive entry exceeds 15 MB limit.");
            }
            out.write(buf, 0, n);
        }
        return out.toString(StandardCharsets.UTF_8);
    }
}
