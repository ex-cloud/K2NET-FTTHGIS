"""Maps K2NET 10-layer GeoJSON bundles to/from QGIS memory vector layers."""

import math
import os
import tempfile
import time

from qgis.core import (
    QgsCoordinateReferenceSystem,
    QgsCoordinateTransform,
    QgsFeature,
    QgsField,
    QgsGeometry,
    QgsPointXY,
    QgsProject,
    QgsVectorLayer,
)

try:
    from qgis.PyQt.QtCore import QMetaType

    _STRING_FIELD_TYPE = QMetaType.Type.QString
except Exception:
    from qgis.PyQt.QtCore import QVariant

    _STRING_FIELD_TYPE = QVariant.String

LAYER_GEOM_TYPES = {
    "pops": "Point",
    "olts": "Point",
    "odcs": "Point",
    "odps": "Point",
    "poles": "Point",
    "closures": "Point",
    "homepasses": "Point",
    "cables": "LineString",
    "zones": "Polygon",
    "annotations": "Point",
}

LAYER_TO_DRAFT_KIND = {
    "pops": "pop",
    "odcs": "odc",
    "odps": "odp",
    "poles": "pole",
    "closures": "closure",
    "homepasses": "homepass",
    "cables": "cable",
    "zones": "zone",
    "annotations": "annotation",
}

FIELDS = ["id", "code", "name", "category", "status", "parent_code", "fiber_count", "live_asset_id"]
DRAFT_GEOM_KINDS = set(LAYER_TO_DRAFT_KIND.values())


def _attr_str(feat, name):
    val = feat[name]
    if val is None:
        return ""
    text = str(val).strip()
    return "" if text == "NULL" else text


def extract_preserved_non_geom_items(raw_draft_items):
    """Preserve non-geometry staged operations (e.g. As-Built move, split) edited in Web Studio Pro."""
    if not isinstance(raw_draft_items, list):
        return []
    return [
        dict(item)
        for item in raw_draft_items
        if isinstance(item, dict) and str(item.get("kind") or "").strip().lower() not in DRAFT_GEOM_KINDS
    ]


def _haversine_m(a, b):
    lat1, lat2 = math.radians(a[1]), math.radians(b[1])
    dlat, dlng = math.radians(b[1] - a[1]), math.radians(b[0] - a[0])
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlng / 2) ** 2
    return 2 * 6371000.0 * math.asin(min(1.0, math.sqrt(h)))


def _polyline_m(coords):
    return round(sum(_haversine_m(coords[i - 1], coords[i]) for i in range(1, len(coords))), 1)


def _polygon_area_sqm(ring):
    if len(ring) < 3:
        return 0.0
    ref_lat = sum(p[1] for p in ring) / len(ring)
    mlat = 111320.0
    mlng = mlat * max(0.05, math.cos(math.radians(ref_lat)))
    pts = ring + ([ring[0]] if ring[0] != ring[-1] else [])
    area = 0.5 * abs(sum(pts[i][0] * mlng * pts[i + 1][1] * mlat - pts[i + 1][0] * mlng * pts[i][1] * mlat for i in range(len(pts) - 1)))
    return round(area, 1)


def _geojson_to_qgs_geom(geom_dict):
    if not geom_dict:
        return None
    gtype = geom_dict.get("type")
    coords = geom_dict.get("coordinates")
    if gtype == "Point" and coords and len(coords) >= 2:
        return QgsGeometry.fromPointXY(QgsPointXY(float(coords[0]), float(coords[1])))
    if gtype == "LineString" and coords and len(coords) >= 2:
        return QgsGeometry.fromPolylineXY([QgsPointXY(float(c[0]), float(c[1])) for c in coords])
    if gtype == "Polygon" and coords and coords[0] and len(coords[0]) >= 3:
        ring = [QgsPointXY(float(c[0]), float(c[1])) for c in coords[0]]
        if ring[0] != ring[-1]:
            ring.append(ring[0])
        return QgsGeometry.fromPolygonXY([ring])
    return None


def _apply_qml(vlayer, qml_text):
    if not qml_text:
        return
    fd, path = tempfile.mkstemp(prefix="k2net_", suffix=".qml")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(qml_text)
        vlayer.loadNamedStyle(path)
        vlayer.triggerRepaint()
    finally:
        if os.path.exists(path):
            os.remove(path)


def _build_memory_layer(layer_key, display_name, features, read_only, qml_text, group):
    gtype = LAYER_GEOM_TYPES.get(layer_key, "Point")
    vlayer = QgsVectorLayer(f"{gtype}?crs=EPSG:4326", display_name, "memory")
    prov = vlayer.dataProvider()
    prov.addAttributes([QgsField(f, _STRING_FIELD_TYPE) for f in FIELDS])
    vlayer.updateFields()

    qgs_feats = []
    for feat in features:
        geom = _geojson_to_qgs_geom(feat.get("geometry"))
        if geom is None:
            continue
        props = feat.get("properties") or {}
        qf = QgsFeature(vlayer.fields())
        qf.setGeometry(geom)
        qf.setAttributes([str(props.get(f, "") or "") for f in FIELDS])
        qgs_feats.append(qf)
    if qgs_feats:
        prov.addFeatures(qgs_feats)
    vlayer.updateExtents()
    vlayer.setReadOnly(read_only)
    vlayer.setCustomProperty("k2net_layer", layer_key)
    vlayer.setCustomProperty("k2net_role", "live" if read_only else "draft")
    _apply_qml(vlayer, qml_text)
    QgsProject.instance().addMapLayer(vlayer, False)
    group.addLayer(vlayer)
    return vlayer


def load_bundle_into_qgis(bundle, qml_map):
    root = QgsProject.instance().layerTreeRoot()
    ws_code = bundle.get("workspaceCode") or "WORKSPACE"
    group_name = f"K2NET: {ws_code}"
    existing = root.findGroup(group_name)
    if existing is not None:
        root.removeChildNode(existing)
    top_group = root.insertGroup(0, group_name)
    draft_group = top_group.addGroup("Draft (Editable — Push to K2NET)")
    live_group = top_group.addGroup("Live PostGIS (Read-Only)")

    draft_layers = {}
    for layer_key in LAYER_GEOM_TYPES:
        qml = qml_map.get(layer_key)
        live_fc = (bundle.get("live") or {}).get(layer_key) or {}
        if live_fc.get("features"):
            _build_memory_layer(layer_key, f"{layer_key} [LIVE]", live_fc["features"], True, qml, live_group)
        if layer_key in LAYER_TO_DRAFT_KIND:
            draft_fc = (bundle.get("draft") or {}).get(layer_key) or {}
            vl = _build_memory_layer(layer_key, f"{layer_key} [DRAFT]", draft_fc.get("features") or [], False, qml, draft_group)
            draft_layers[layer_key] = vl
    return draft_layers


def extract_draft_items(draft_layers, preserved_items=None):
    stamp = int(time.time() * 1000)
    items = []
    idx = 0
    wgs84 = QgsCoordinateReferenceSystem("EPSG:4326")
    for layer_key, vlayer in draft_layers.items():
        if vlayer is None or not vlayer.isValid():
            continue
        if vlayer.isEditable():
            vlayer.commitChanges()
        kind = LAYER_TO_DRAFT_KIND.get(layer_key)
        if not kind:
            continue
        src_crs = vlayer.crs()
        xform = (
            QgsCoordinateTransform(src_crs, wgs84, QgsProject.instance())
            if src_crs.isValid() and src_crs.authid() != "EPSG:4326"
            else None
        )
        for feat in vlayer.getFeatures():
            raw_geom = feat.geometry()
            if not raw_geom or raw_geom.isEmpty():
                continue
            geom = QgsGeometry(raw_geom)
            if xform is not None:
                geom.transform(xform)
            idx += 1
            fid = _attr_str(feat, "id") or f"cad-{kind}-qgis-{stamp}-{idx}"
            code = _attr_str(feat, "code") or f"{kind.upper()}-QGIS-{idx:03d}"
            name = _attr_str(feat, "name") or code
            category = _attr_str(feat, "category").upper()
            live_id = _attr_str(feat, "live_asset_id")

            if kind == "cable":
                line = geom.asPolyline() if not geom.isMultipart() else (geom.asMultiPolyline()[0] if geom.asMultiPolyline() else [])
                coords = [[round(p.x(), 6), round(p.y(), 6)] for p in line]
                if len(coords) < 2:
                    continue
                tier = "feeder" if "FEEDER" in category else "drop" if "DROP" in category else "distribution"
                fc_raw = _attr_str(feat, "fiber_count")
                fibers = int(fc_raw) if fc_raw.isdigit() else (48 if tier == "feeder" else 4 if tier == "drop" else 24)
                entry = {"id": fid, "kind": "cable", "code": code, "cableTier": tier, "fiberCount": fibers, "coordinates": coords, "lengthMeters": _polyline_m(coords)}
                if live_id:
                    entry["liveAssetId"] = live_id
                items.append(entry)
            elif kind == "zone":
                poly = geom.asPolygon() if not geom.isMultipart() else (geom.asMultiPolygon()[0] if geom.asMultiPolygon() else [])
                if not poly or len(poly[0]) < 3:
                    continue
                ring = [[round(p.x(), 6), round(p.y(), 6)] for p in poly[0]]
                if len(ring) > 3 and ring[0] == ring[-1]:
                    ring = ring[:-1]
                closed = ring + [ring[0]]
                entry = {"id": fid, "kind": "zone", "code": code, "name": name, "zoneType": category or "CLUSTER_BOUNDARY", "fillColor": "#38bdf8", "coordinates": ring, "areaSqm": _polygon_area_sqm(ring), "perimeterM": _polyline_m(closed)}
                if live_id:
                    entry["liveAssetId"] = live_id
                items.append(entry)
            elif kind == "annotation":
                pt = geom.asPoint()
                items.append({"id": fid, "kind": "annotation", "code": code, "title": name, "category": category or "SURVEY_NOTE", "coordinates": [round(pt.x(), 6), round(pt.y(), 6)]})
            else:
                pt = geom.asPoint()
                entry = {"id": fid, "kind": kind, "code": code, "name": name, "coordinates": [round(pt.x(), 6), round(pt.y(), 6)]}
                if kind == "pole":
                    entry["ownershipType"] = category or "OWN"
                elif kind == "odp":
                    fc_raw = _attr_str(feat, "fiber_count")
                    entry["totalPort"] = int(fc_raw) if fc_raw.isdigit() else 8
                items.append(entry)
    if preserved_items:
        items.extend(dict(item) for item in preserved_items if isinstance(item, dict))
    return items
