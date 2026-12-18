export const MAX_GIS_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_GIS_EXTENSIONS = [".geojson", ".json", ".kml"];

function parseKmlCoordinates(coordText: string): number[][] {
  return coordText
    .trim()
    .split(/\s+/)
    .map((tuple) => {
      const parts = tuple.split(",").map((n) => Number(n.trim()));
      return parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])
        ? [parts[0], parts[1]]
        : null;
    })
    .filter((c): c is number[] => c !== null);
}

function getDirectChildText(parent: Element, tagName: string): string {
  for (const child of Array.from(parent.children)) {
    if (child.localName === tagName || child.tagName === tagName) {
      return (child.textContent || "").trim();
    }
  }
  return "";
}

function resolveFolderType(folderName: string, code: string, styleUrl = "", preserveAll = false): string {
  const hay = `${folderName} ${code} ${styleUrl}`.toUpperCase();
  if (hay.includes("ODC")) return "ODC";
  if (hay.includes("CLOSURE") || /\b(JC|JB)\b/.test(hay) || hay.includes("_JB")) return "CLOSURE";
  if (hay.includes("POP")) return "POP";
  if (hay.includes("ODP") || hay.includes("FAT")) return "ODP";
  if (hay.includes("HOMEPASS") || /\bHP\b/.test(hay)) return "HOMEPASS";
  if (hay.includes("TIANG") || hay.includes("POLE") || hay.includes("_EP") || hay.includes("_NP")) return preserveAll ? "POLE" : "ODP";
  return preserveAll ? "" : "ODP";
}

function readKmlExtendedData(pm: Element): Record<string, string> {
  const out: Record<string, string> = {};
  const dataEls = Array.from(pm.getElementsByTagName("Data"));
  for (const el of dataEls) {
    const key = el.getAttribute("name")?.trim();
    const val = getDirectChildText(el, "value");
    if (key && val) out[key] = val;
  }
  const simpleEls = Array.from(pm.getElementsByTagName("SimpleData"));
  for (const el of simpleEls) {
    const key = el.getAttribute("name")?.trim();
    const val = (el.textContent || "").trim();
    if (key && val) out[key] = val;
  }
  return out;
}

function extractKmlGeometries(pm: Element): Array<{ type: "Point" | "LineString" | "Polygon"; coordinates: unknown }> {
  const geoms: Array<{ type: "Point" | "LineString" | "Polygon"; coordinates: unknown }> = [];
  for (const pt of Array.from(pm.getElementsByTagName("Point"))) {
    const c = parseKmlCoordinates(pt.getElementsByTagName("coordinates")[0]?.textContent || "");
    if (c.length > 0) geoms.push({ type: "Point", coordinates: c[0] });
  }
  for (const ls of Array.from(pm.getElementsByTagName("LineString"))) {
    const c = parseKmlCoordinates(ls.getElementsByTagName("coordinates")[0]?.textContent || "");
    if (c.length >= 2) geoms.push({ type: "LineString", coordinates: c });
  }
  for (const poly of Array.from(pm.getElementsByTagName("Polygon"))) {
    const ringEl = poly.getElementsByTagName("outerBoundaryIs")[0] || poly;
    const c = parseKmlCoordinates(ringEl.getElementsByTagName("coordinates")[0]?.textContent || "");
    if (c.length >= 3) geoms.push({ type: "Polygon", coordinates: [c] });
  }
  return geoms;
}

function findEnclosingFolderName(el: Element): string {
  let cursor: Element | null = el.parentElement;
  while (cursor) {
    if (cursor.localName === "Folder" || cursor.tagName === "Folder") {
      const name = getDirectChildText(cursor, "name");
      if (name) return name;
    }
    cursor = cursor.parentElement;
  }
  return "";
}

/**
 * Converts KML Placemarks (Point, LineString, Polygon, MultiGeometry) with ExtendedData/SimpleData
 * and folder-aware detection into a GeoJSON FeatureCollection File using browser DOMParser (safe XML, zero innerHTML).
 */
export async function prepareGeoJsonUploadFile(
  file: File,
  options?: { preserveAllTypes?: boolean }
): Promise<File> {
  if (!file.name.toLowerCase().endsWith(".kml")) {
    return file;
  }

  const preserveAll = Boolean(options?.preserveAllTypes);
  const rawText = await file.text();
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(rawText, "application/xml");
  if (xmlDoc.querySelector("parsererror")) {
    throw new Error("Invalid KML XML syntax");
  }

  const placemarks = Array.from(xmlDoc.getElementsByTagName("Placemark"));
  const features: Array<Record<string, unknown>> = [];

  placemarks.forEach((pm, index) => {
    const ext = readKmlExtendedData(pm);
    const rawName = getDirectChildText(pm, "name") || ext.code || ext.name || "";
    const code = rawName || (preserveAll ? "" : `KML-NODE-${index + 1}`);
    const description = getDirectChildText(pm, "description");
    const folder = findEnclosingFolderName(pm);
    const styleUrl = getDirectChildText(pm, "styleUrl");
    const geoms = extractKmlGeometries(pm);

    for (const geom of geoms) {
      const detectedType =
        geom.type === "LineString"
          ? "CABLE"
          : geom.type === "Polygon"
            ? "ZONE"
            : ext.type || ext.layer || resolveFolderType(folder, code, styleUrl, preserveAll);
      features.push({
        type: "Feature",
        geometry: geom,
        properties: {
          ...ext,
          code,
          name: code || ext.name || "",
          description,
          folder,
          styleUrl,
          ...(detectedType ? { type: detectedType } : {}),
        },
      });
    }
  });

  const geoJsonBlob = new Blob(
    [JSON.stringify({ type: "FeatureCollection", features })],
    { type: "application/geo+json" }
  );
  return new File([geoJsonBlob], file.name.replace(/\.kml$/i, ".geojson"), {
    type: "application/geo+json",
  });
}

function triggerFileDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadSampleKml() {
  const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>K2NET FTTH Sample Import</name>
    <Folder>
      <name>ODC</name>
      <Placemark>
        <name>ODC-SMP-01</name>
        <description>Primary ODC Cabinet 48-Core</description>
        <Point><coordinates>107.612500,-6.892000,0</coordinates></Point>
      </Placemark>
    </Folder>
    <Folder>
      <name>ODP</name>
      <Placemark>
        <name>ODP-SMP-01</name>
        <description>ODP 16-Port Distribution Pole</description>
        <Point><coordinates>107.614100,-6.890200,0</coordinates></Point>
      </Placemark>
      <Placemark>
        <name>ODP-SMP-02</name>
        <description>ODP 16-Port Cluster North</description>
        <Point><coordinates>107.616400,-6.888100,0</coordinates></Point>
      </Placemark>
    </Folder>
    <Folder>
      <name>Cables</name>
      <Placemark>
        <name>CAB-DIST-SMP-01</name>
        <description>Distribution Cable 24c</description>
        <LineString>
          <coordinates>
            107.612500,-6.892000,0
            107.614100,-6.890200,0
            107.616400,-6.888100,0
          </coordinates>
        </LineString>
      </Placemark>
    </Folder>
  </Document>
</kml>`;
  triggerFileDownload(kml, "k2net-ftth-sample.kml", "application/vnd.google-earth.kml+xml");
}

export function downloadSampleGeoJson() {
  const geoJson = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [107.6125, -6.892] },
        properties: { code: "ODC-SMP-01", name: "ODC Sample 01", type: "ODC", capacity: 48 },
      },
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [107.6141, -6.8902] },
        properties: { code: "ODP-SMP-01", name: "ODP Sample 01", type: "ODP", portCapacity: 16 },
      },
      {
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: [
            [107.6125, -6.892],
            [107.6141, -6.8902],
          ],
        },
        properties: { code: "CAB-DIST-SMP-01", name: "Distribution 24c", type: "CABLE", fiberCount: 24 },
      },
    ],
  };
  triggerFileDownload(
    JSON.stringify(geoJson, null, 2),
    "k2net-ftth-sample.geojson",
    "application/geo+json"
  );
}
