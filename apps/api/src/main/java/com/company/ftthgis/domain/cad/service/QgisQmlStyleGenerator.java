package com.company.ftthgis.domain.cad.service;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Generates QGIS 3.x (.qml) symbology files matching K2NET's {@code MAP_COLORS} palette.
 */
public final class QgisQmlStyleGenerator {

    private static final Map<String, String> LAYER_RGB = new LinkedHashMap<>();
    private static final Map<String, String> LAYER_TYPE = new LinkedHashMap<>();

    static {
        LAYER_RGB.put("pops", "139,92,246,255");        // #8b5cf6 Violet
        LAYER_RGB.put("olts", "99,102,241,255");        // #6366f1 Indigo
        LAYER_RGB.put("odcs", "245,158,11,255");        // #f59e0b Amber
        LAYER_RGB.put("odps", "6,182,212,255");         // #06b6d4 Cyan
        LAYER_RGB.put("poles", "113,113,122,255");      // #71717a Zinc
        LAYER_RGB.put("closures", "249,115,22,255");    // #f97316 Orange
        LAYER_RGB.put("homepasses", "34,197,94,255");   // #22c55e Green
        LAYER_RGB.put("cables", "16,185,129,255");      // #10b981 Emerald
        LAYER_RGB.put("zones", "56,189,248,48");        // #38bdf8 Sky (translucent)
        LAYER_RGB.put("annotations", "225,29,72,255");  // #e11d48 Rose

        LAYER_TYPE.put("pops", "marker");
        LAYER_TYPE.put("olts", "marker");
        LAYER_TYPE.put("odcs", "marker");
        LAYER_TYPE.put("odps", "marker");
        LAYER_TYPE.put("poles", "marker");
        LAYER_TYPE.put("closures", "marker");
        LAYER_TYPE.put("homepasses", "marker");
        LAYER_TYPE.put("annotations", "marker");
        LAYER_TYPE.put("cables", "line");
        LAYER_TYPE.put("zones", "fill");
    }

    private QgisQmlStyleGenerator() {}

    public static boolean isKnownLayer(String layer) {
        return layer != null && LAYER_RGB.containsKey(layer.toLowerCase(Locale.ROOT));
    }

    public static String generateQml(String rawLayer) {
        String layer = rawLayer == null ? "" : rawLayer.trim().toLowerCase(Locale.ROOT);
        String color = LAYER_RGB.getOrDefault(layer, "56,189,248,255");
        String symType = LAYER_TYPE.getOrDefault(layer, "marker");

        String symbolLayer = switch (symType) {
            case "line" -> """
                    <layer class="SimpleLine" enabled="1" locked="0" pass="0">
                      <Option type="Map">
                        <Option name="line_color" type="QString" value="%s"/>
                        <Option name="line_style" type="QString" value="solid"/>
                        <Option name="line_width" type="QString" value="0.7"/>
                        <Option name="line_width_unit" type="QString" value="MM"/>
                      </Option>
                    </layer>""".formatted(color);
            case "fill" -> """
                    <layer class="SimpleFill" enabled="1" locked="0" pass="0">
                      <Option type="Map">
                        <Option name="color" type="QString" value="%s"/>
                        <Option name="outline_color" type="QString" value="56,189,248,255"/>
                        <Option name="outline_width" type="QString" value="0.5"/>
                        <Option name="style" type="QString" value="solid"/>
                      </Option>
                    </layer>""".formatted(color);
            default -> {
                String size = ("pops".equals(layer) || "olts".equals(layer)) ? "3.8"
                        : ("odcs".equals(layer) || "odps".equals(layer) || "closures".equals(layer)) ? "3.2" : "2.6";
                yield """
                    <layer class="SimpleMarker" enabled="1" locked="0" pass="0">
                      <Option type="Map">
                        <Option name="color" type="QString" value="%s"/>
                        <Option name="name" type="QString" value="circle"/>
                        <Option name="outline_color" type="QString" value="255,255,255,255"/>
                        <Option name="outline_width" type="QString" value="0.4"/>
                        <Option name="size" type="QString" value="%s"/>
                        <Option name="size_unit" type="QString" value="MM"/>
                      </Option>
                    </layer>""".formatted(color, size);
            }
        };

        return """
                <!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
                <qgis version="3.34.0" styleCategories="Symbology|Labeling">
                  <renderer-v2 type="singleSymbol" enableorderby="0" forceraster="0">
                    <symbols>
                      <symbol type="%s" name="0" alpha="1" clip_to_extent="1">
                %s
                      </symbol>
                    </symbols>
                  </renderer-v2>
                </qgis>
                """.formatted(symType, symbolLayer);
    }
}
