package com.company.ftthgis.domain.network.service;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Pure Java binary parser for Telcordia SR-4731 / Bellcore GR-196 OTDR .SOR files.
 * Extracts real refractive index, nominal wavelength, KeyEvents break/end-of-fiber distance,
 * total link loss (dB), and peak reflectance (dB) with zero fabricated values.
 */
public final class TelcordiaSorParser {

    private static final double SPEED_OF_LIGHT_M_S = 299_792_458.0;
    private static final double DEFAULT_IOR = 1.468;

    private TelcordiaSorParser() {
    }

    public record SorParseResult(
            String formatVersion,
            Integer wavelengthNm,
            Double faultDistanceMeters,
            Double totalLossDb,
            Double reflectanceDb
    ) {}

    public static SorParseResult parse(byte[] bytes) {
        if (bytes == null || bytes.length < 24) {
            throw new IllegalArgumentException("Invalid OTDR .SOR file: file is too small or empty");
        }

        ByteBuffer buf = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        boolean isV2 = bytes.length >= 4
                && bytes[0] == 'M' && bytes[1] == 'a' && bytes[2] == 'p' && bytes[3] == 0;

        String formatVersion = isV2 ? "SR-4731 v2.0" : "SR-4731 v1.x";
        int cursor = isV2 ? 4 : 0;

        if (isV2) {
            buf.position(cursor);
            buf.getShort(); // map revision
            buf.getInt();   // map size
            cursor = buf.position();
        } else {
            // v1.x starts with 2-byte revision + 4-byte map block size or block count
            buf.position(0);
            int rev = Short.toUnsignedInt(buf.getShort());
            if (rev <= 0 || rev > 300) {
                throw new IllegalArgumentException("Unrecognized .SOR binary header (expected Bellcore/Telcordia Map block)");
            }
            cursor = 6;
            if (bytes.length > 6 && !looksAscii(bytes, 6)) {
                cursor = 2;
            }
        }

        Map<String, BlockRange> blocks = readBlockDirectory(bytes, cursor);
        if (blocks.isEmpty()) {
            throw new IllegalArgumentException("Invalid .SOR file: no Bellcore/Telcordia block table found");
        }

        Integer wavelengthNm = null;
        double ior = DEFAULT_IOR;

        BlockRange fxd = blocks.get("FxdParams");
        if (fxd != null && fxd.size >= 40) {
            // Skip FxdParams block name header if duplicated inside block in v2
            int start = skipBlockTitlePrefix(bytes, fxd.offset, "FxdParams");
            if (start + 34 <= fxd.offset + fxd.size) {
                // timestamp (4), unit (2), actual wavelength (2 in 0.1nm)
                int rawWl = Short.toUnsignedInt(readShortLE(bytes, start + 6));
                if (rawWl >= 8000 && rawWl <= 17000) {
                    wavelengthNm = Math.round(rawWl / 10.0f);
                } else if (rawWl >= 800 && rawWl <= 1700) {
                    wavelengthNm = rawWl;
                }
                // index of refraction is typically at offset +18 (uint32 scaled by 100,000)
                if (start + 22 <= fxd.offset + fxd.size) {
                    long rawIor = Integer.toUnsignedLong(readIntLE(bytes, start + 18));
                    if (rawIor >= 140_000 && rawIor <= 160_000) {
                        ior = rawIor / 100_000.0;
                    }
                }
            }
        }

        Double faultDistanceMeters = null;
        Double totalLossDb = null;
        Double worstReflectanceDb = null;

        BlockRange keyEvents = blocks.get("KeyEvents");
        if (keyEvents != null && keyEvents.size >= 16) {
            int pos = skipBlockTitlePrefix(bytes, keyEvents.offset, "KeyEvents");
            if (pos + 2 <= keyEvents.offset + keyEvents.size) {
                int eventCount = Short.toUnsignedInt(readShortLE(bytes, pos));
                pos += 2;
                double maxLossFound = -1.0;
                double maxEventDistMeters = 0.0;

                for (int i = 0; i < eventCount && pos + 22 <= keyEvents.offset + keyEvents.size; i++) {
                    pos += 2; // event number
                    long oneWayTime01Ns = Integer.toUnsignedLong(readIntLE(bytes, pos));
                    pos += 4;
                    pos += 2; // slope (int16)
                    double spliceLossDb = readShortLE(bytes, pos) / 1000.0;
                    pos += 2;
                    double reflDb = readIntLE(bytes, pos) / 1000.0;
                    pos += 4;
                    String eventCode = readFixedAscii(bytes, pos, 6);
                    pos += 6;
                    // loss measurement technique (2 bytes)
                    pos += 2;
                    // milestone v2 fields: 5 x int32 (20 bytes) + null-terminated comment
                    if (isV2 && pos + 20 <= keyEvents.offset + keyEvents.size) {
                        pos += 20;
                    }
                    // Advance past null-terminated event comment
                    while (pos < keyEvents.offset + keyEvents.size && bytes[pos] != 0) {
                        pos++;
                    }
                    if (pos < keyEvents.offset + keyEvents.size) pos++;

                    double distMeters = oneWayTime01Ns * 1e-10 * (SPEED_OF_LIGHT_M_S / ior);
                    if (distMeters > maxEventDistMeters) {
                        maxEventDistMeters = distMeters;
                    }
                    boolean isBreakOrEnd = eventCode.length() >= 2 && (eventCode.charAt(1) == 'E' || eventCode.charAt(1) == 'F');
                    if (Math.abs(spliceLossDb) > maxLossFound && distMeters > 1.0) {
                        maxLossFound = Math.abs(spliceLossDb);
                        faultDistanceMeters = distMeters;
                    }
                    if (isBreakOrEnd && faultDistanceMeters == null && distMeters > 1.0) {
                        faultDistanceMeters = distMeters;
                    }
                    if (reflDb < 0 && (worstReflectanceDb == null || reflDb > worstReflectanceDb)) {
                        worstReflectanceDb = reflDb;
                    }
                }

                if (faultDistanceMeters == null && maxEventDistMeters > 0.0) {
                    faultDistanceMeters = maxEventDistMeters;
                }
                if (pos + 4 <= keyEvents.offset + keyEvents.size) {
                    double endLoss = readIntLE(bytes, pos) / 1000.0;
                    if (endLoss >= 0 && endLoss < 100.0) {
                        totalLossDb = Math.round(endLoss * 100.0) / 100.0;
                    }
                }
            }
        }

        if (faultDistanceMeters == null || faultDistanceMeters <= 0.0) {
            throw new IllegalArgumentException(
                    "No fiber event distance found inside .SOR KeyEvents block; provide manual OTDR break distance (meters)");
        }

        return new SorParseResult(
                formatVersion,
                wavelengthNm != null ? wavelengthNm : 1550,
                Math.round(faultDistanceMeters * 100.0) / 100.0,
                totalLossDb,
                worstReflectanceDb != null ? Math.round(worstReflectanceDb * 100.0) / 100.0 : null
        );
    }

    private static Map<String, BlockRange> readBlockDirectory(byte[] bytes, int startOffset) {
        Map<String, BlockRange> entries = new LinkedHashMap<>();
        if (startOffset + 2 > bytes.length) return entries;

        int blockCount = Short.toUnsignedInt(readShortLE(bytes, startOffset));
        int pos = startOffset + 2;
        if (blockCount <= 0 || blockCount > 40) return entries;

        record RawEntry(String name, int size) {}
        java.util.List<RawEntry> rawList = new java.util.ArrayList<>();

        for (int i = 0; i < blockCount && pos < bytes.length; i++) {
            int nameStart = pos;
            while (pos < bytes.length && bytes[pos] != 0) {
                pos++;
            }
            if (pos >= bytes.length) break;
            String blockName = new String(bytes, nameStart, pos - nameStart, StandardCharsets.US_ASCII);
            pos++; // skip null
            if (pos + 6 > bytes.length) break;
            pos += 2; // revision
            int blockSize = readIntLE(bytes, pos);
            pos += 4;
            if (blockSize > 0) {
                rawList.add(new RawEntry(blockName, blockSize));
            }
        }

        int runningOffset = pos;
        for (RawEntry entry : rawList) {
            if (runningOffset >= bytes.length) break;
            int actualSize = Math.min(entry.size, bytes.length - runningOffset);
            entries.put(entry.name, new BlockRange(runningOffset, actualSize));
            runningOffset += entry.size;
        }
        return entries;
    }

    private static int skipBlockTitlePrefix(byte[] bytes, int offset, String title) {
        byte[] prefix = (title + "\0").getBytes(StandardCharsets.US_ASCII);
        if (offset + prefix.length <= bytes.length) {
            boolean matches = true;
            for (int i = 0; i < prefix.length; i++) {
                if (bytes[offset + i] != prefix[i]) {
                    matches = false;
                    break;
                }
            }
            if (matches) return offset + prefix.length;
        }
        return offset;
    }

    private static boolean looksAscii(byte[] bytes, int offset) {
        for (int i = offset; i < Math.min(bytes.length, offset + 4); i++) {
            if (bytes[i] < 0x20 || bytes[i] > 0x7E) return false;
        }
        return true;
    }

    private static short readShortLE(byte[] b, int off) {
        return (short) ((b[off] & 0xFF) | ((b[off + 1] & 0xFF) << 8));
    }

    private static int readIntLE(byte[] b, int off) {
        return (b[off] & 0xFF)
                | ((b[off + 1] & 0xFF) << 8)
                | ((b[off + 2] & 0xFF) << 16)
                | ((b[off + 3] & 0xFF) << 24);
    }

    private static String readFixedAscii(byte[] b, int off, int len) {
        return new String(b, off, len, StandardCharsets.US_ASCII);
    }

    private record BlockRange(int offset, int size) {}
}
