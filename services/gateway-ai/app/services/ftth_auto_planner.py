"""
K2NET FTTH GIS — Pure-Python Spatial Auto-Planner Engine (PKG_AI_FTTH_DESIGNER)

Zero heavy third-party scientific bloat (pure Python stdlib math/heapq):
- Balanced Capacitated ODP Clustering (1:8 / 1:16 + spare ports + max drop radius)
- Synthetic residential cluster generator (point-in-polygon ray casting)
- Prim's Minimum Spanning Tree (MST) for Distribution Cable routing
- Automatic Pole Interpolation (40–50m spacing along MST segments)
- ITU-T G.984 Optical Link Budget (Class B+ / Class C+) & Capex BOQ (IDR)
- Side-by-side 1:8 vs 1:16 Scenario Comparator
- 100% CAD Studio Pro draft_json compatible output (CadDraftItem[])
"""
from __future__ import annotations

from dataclasses import dataclass
import heapq
import math
from typing import Any, Dict, List, Optional, Sequence, Tuple
import uuid

EARTH_RADIUS_M = 6_371_000.0
MAX_HOMEPASS_LIMIT = 2_000


@dataclass(frozen=True)
class GeoPoint:
    lng: float
    lat: float
    code: Optional[str] = None
    existing_id: Optional[str] = None
    address: Optional[str] = None


@dataclass(frozen=True)
class UnitCostsIdr:
    odc_unit: float = 8_500_000.0
    odp_unit: float = 950_000.0
    pole_unit: float = 1_450_000.0
    distribution_per_m: float = 12_500.0
    drop_per_m: float = 3_500.0


@dataclass(frozen=True)
class PlannerConfig:
    splitter_ratio: int = 8  # 8 or 16
    spare_ports: int = 2
    max_drop_meters: float = 150.0
    pole_spacing_m: float = 45.0
    optical_budget_class: str = "CLASS_B_PLUS"  # CLASS_B_PLUS or CLASS_C_PLUS
    code_prefix: str = "AI"
    include_existing_homepasses_as_draft: bool = False
    unit_costs: UnitCostsIdr = UnitCostsIdr()


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in meters between two WGS84 coordinates."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2.0) ** 2
    return 2.0 * EARTH_RADIUS_M * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def point_in_polygon(lng: float, lat: float, ring: Sequence[Tuple[float, float]]) -> bool:
    """Standard ray-casting point-in-polygon test on WGS84 [lng, lat] exterior ring."""
    n = len(ring)
    if n < 3:
        return False
    inside = False
    j = n - 1
    for i in range(n):
        xi, yi = ring[i]
        xj, yj = ring[j]
        intersects = ((yi > lat) != (yj > lat)) and (
            lng < (xj - xi) * (lat - yi) / ((yj - yi) if abs(yj - yi) > 1e-12 else 1e-12) + xi
        )
        if intersects:
            inside = not inside
        j = i
    return inside


def polygon_centroid(ring: Sequence[Tuple[float, float]]) -> Tuple[float, float]:
    """Compute centroid of exterior ring (falls back to vertex average)."""
    pts = list(ring)
    if len(pts) >= 2 and pts[0] == pts[-1]:
        pts = pts[:-1]
    if not pts:
        return (107.6191, -6.9175)
    area2 = 0.0
    cx = 0.0
    cy = 0.0
    n = len(pts)
    for i in range(n):
        x0, y0 = pts[i]
        x1, y1 = pts[(i + 1) % n]
        cross = x0 * y1 - x1 * y0
        area2 += cross
        cx += (x0 + x1) * cross
        cy += (y0 + y1) * cross
    if abs(area2) < 1e-12:
        return (sum(p[0] for p in pts) / n, sum(p[1] for p in pts) / n)
    return (cx / (3.0 * area2), cy / (3.0 * area2))


def generate_homepasses_in_polygon(
    ring: Sequence[Tuple[float, float]],
    target_count: int,
    prefix: str = "AI",
) -> List[GeoPoint]:
    """
    Generate realistic evenly spaced synthetic residential homepasses strictly
    inside a survey/cluster polygon ring.
    """
    clamped = max(1, min(target_count, MAX_HOMEPASS_LIMIT))
    lngs = [p[0] for p in ring]
    lats = [p[1] for p in ring]
    min_lng, max_lng = min(lngs), max(lngs)
    min_lat, max_lat = min(lats), max(lats)

    width_m = max(10.0, haversine_m(min_lat, min_lng, min_lat, max_lng))
    height_m = max(10.0, haversine_m(min_lat, min_lng, max_lat, min_lng))
    aspect = max(0.25, min(4.0, width_m / height_m))

    # Over-sample grid slightly because irregular polygons cover ~50-75% of bbox
    est_cells = max(clamped * 2, clamped + 16)
    cols = max(2, int(math.ceil(math.sqrt(est_cells * aspect))))
    rows = max(2, int(math.ceil(est_cells / cols)))

    candidates: List[Tuple[float, float]] = []
    for attempt in range(4):
        scale = 1 + attempt
        r_count = rows * scale
        c_count = cols * scale
        candidates = []
        d_lat = (max_lat - min_lat) / max(1, r_count + 1)
        d_lng = (max_lng - min_lng) / max(1, c_count + 1)
        for r in range(1, r_count + 1):
            lat = min_lat + r * d_lat
            stagger = (0.25 * d_lng) if (r % 2 == 1) else (-0.25 * d_lng)
            for c in range(1, c_count + 1):
                lng = min_lng + c * d_lng + stagger
                if point_in_polygon(lng, lat, ring):
                    candidates.append((lng, lat))
        if len(candidates) >= clamped:
            break

    if not candidates:
        cx, cy = polygon_centroid(ring)
        candidates = [(cx, cy)]

    # Deterministic stride selection to distribute evenly across the entire polygon
    selected: List[Tuple[float, float]] = []
    if len(candidates) <= clamped:
        selected = candidates
    else:
        step = len(candidates) / float(clamped)
        for idx in range(clamped):
            selected.append(candidates[min(len(candidates) - 1, int(idx * step))])

    return [
        GeoPoint(
            lng=round(lng, 6),
            lat=round(lat, 6),
            code=f"HP-{prefix}-{i + 1:03d}",
            address=f"Cluster {prefix} Lot #{i + 1:03d}",
        )
        for i, (lng, lat) in enumerate(selected)
    ]


def _capacitated_clusters(
    points: Sequence[GeoPoint],
    effective_capacity: int,
    max_drop_meters: float,
) -> Tuple[List[Tuple[float, float]], List[List[int]]]:
    """
    Deterministic Balanced Capacitated Clustering:
    1. Initialize K = ceil(N / effective_capacity) centers via deterministic K-Means++
    2. Capacitated assignment (assign hardest/nearest points respecting port capacity)
    3. Recompute centroids (4 Lloyd iterations)
    4. Enforce max_drop_meters by splitting any cluster exceeding max drop radius
    """
    n = len(points)
    if n == 0:
        return [], []

    cap = max(1, effective_capacity)
    k = max(1, int(math.ceil(n / float(cap))))

    # Deterministic K-Means++ seeding starting from northernmost/westernmost sorted order
    sorted_indices = sorted(range(n), key=lambda i: (points[i].lng, points[i].lat))
    centers: List[Tuple[float, float]] = [
        (points[sorted_indices[0]].lng, points[sorted_indices[0]].lat)
    ]

    while len(centers) < k:
        best_idx = sorted_indices[0]
        best_dist = -1.0
        for idx in sorted_indices:
            p = points[idx]
            min_d = min(haversine_m(p.lat, p.lng, cy, cx) for cx, cy in centers)
            if min_d > best_dist:
                best_dist = min_d
                best_idx = idx
        centers.append((points[best_idx].lng, points[best_idx].lat))

    def assign_all(ctrs: List[Tuple[float, float]]) -> List[List[int]]:
        clusters: List[List[int]] = [[] for _ in ctrs]
        # Compute distances for each point to all centers; prioritize points with largest
        # regret (2nd-closest minus 1st-closest) so balanced clustering stays compact.
        point_prefs: List[Tuple[float, int, List[Tuple[float, int]]]] = []
        for idx, p in enumerate(points):
            dists = sorted(
                (haversine_m(p.lat, p.lng, cy, cx), c_idx)
                for c_idx, (cx, cy) in enumerate(ctrs)
            )
            regret = (dists[1][0] - dists[0][0]) if len(dists) > 1 else dists[0][0]
            point_prefs.append((regret, idx, dists))

        point_prefs.sort(key=lambda item: (-item[0], item[1]))
        for _, idx, dists in point_prefs:
            placed = False
            for _, c_idx in dists:
                if len(clusters[c_idx]) < cap:
                    clusters[c_idx].append(idx)
                    placed = True
                    break
            if not placed:
                # Should not happen when len(ctrs) * cap >= n, fallback to closest
                clusters[dists[0][1]].append(idx)
        return clusters

    clusters = assign_all(centers)
    for _ in range(4):
        new_centers: List[Tuple[float, float]] = []
        for c_idx, members in enumerate(clusters):
            if not members:
                new_centers.append(centers[c_idx])
            else:
                mx = sum(points[m].lng for m in members) / len(members)
                my = sum(points[m].lat for m in members) / len(members)
                new_centers.append((mx, my))
        centers = new_centers
        clusters = assign_all(centers)

    # Enforce max_drop_meters by adding extra ODP centers for far outliers (capped safely)
    max_extra_splits = min(n, max(4, k * 2))
    splits = 0
    while splits < max_extra_splits:
        worst_dist = 0.0
        worst_pt_idx = -1
        for c_idx, members in enumerate(clusters):
            cx, cy = centers[c_idx]
            for m in members:
                d = haversine_m(points[m].lat, points[m].lng, cy, cx)
                if d > worst_dist:
                    worst_dist = d
                    worst_pt_idx = m
        if worst_dist <= max_drop_meters or worst_pt_idx < 0:
            break
        centers.append((points[worst_pt_idx].lng, points[worst_pt_idx].lat))
        clusters = assign_all(centers)
        for c_idx, members in enumerate(clusters):
            if members:
                centers[c_idx] = (
                    sum(points[m].lng for m in members) / len(members),
                    sum(points[m].lat for m in members) / len(members),
                )
        splits += 1

    # Prune any empty clusters
    non_empty_centers: List[Tuple[float, float]] = []
    non_empty_clusters: List[List[int]] = []
    for ctr, members in zip(centers, clusters):
        if members:
            non_empty_centers.append((round(ctr[0], 6), round(ctr[1], 6)))
            non_empty_clusters.append(sorted(members))

    return non_empty_centers, non_empty_clusters


def _prim_mst(nodes: Sequence[Tuple[float, float]]) -> List[Tuple[int, int, float]]:
    """
    Prim's Minimum Spanning Tree rooted at index 0 (ODC anchor).
    Returns directed edges (parent_idx, child_idx, distance_m).
    """
    n = len(nodes)
    if n <= 1:
        return []
    visited = [False] * n
    visited[0] = True
    heap: List[Tuple[float, int, int]] = []
    for j in range(1, n):
        d = haversine_m(nodes[0][1], nodes[0][0], nodes[j][1], nodes[j][0])
        heapq.heappush(heap, (d, 0, j))

    edges: List[Tuple[int, int, float]] = []
    while heap and len(edges) < n - 1:
        d, u, v = heapq.heappop(heap)
        if visited[v]:
            continue
        visited[v] = True
        edges.append((u, v, d))
        for w in range(n):
            if not visited[w]:
                dw = haversine_m(nodes[v][1], nodes[v][0], nodes[w][1], nodes[w][0])
                heapq.heappush(heap, (dw, v, w))
    return edges


def _interpolate_poles(
    start: Tuple[float, float],
    end: Tuple[float, float],
    length_m: float,
    spacing_m: float,
) -> List[Tuple[float, float]]:
    """Interpolate intermediate pole coordinates along a cable span."""
    if length_m <= spacing_m * 1.15:
        return []
    segments = max(2, int(math.ceil(length_m / max(20.0, spacing_m))))
    poles: List[Tuple[float, float]] = []
    for step in range(1, segments):
        t = step / float(segments)
        lng = round(start[0] + (end[0] - start[0]) * t, 6)
        lat = round(start[1] + (end[1] - start[1]) * t, 6)
        poles.append((lng, lat))
    return poles


def _evaluate_link_budget(
    splitter_ratio: int,
    max_dist_km: float,
    max_drop_km: float,
    optical_class: str,
) -> Tuple[float, float, str]:
    """
    ITU-T G.984 GPON optical power budget calculation (1310nm/1490nm worst-case).
    Returns (worst_total_loss_db, worst_ont_rx_dbm, status).
    """
    is_c_plus = (optical_class or "").upper() == "CLASS_C_PLUS"
    tx_dbm = 5.0 if is_c_plus else 3.0
    max_budget_db = 32.0 if is_c_plus else 28.0
    rx_fail_dbm = -30.0 if is_c_plus else -26.5
    rx_warn_dbm = -27.5 if is_c_plus else -24.5

    primary_split_db = 7.2  # 1:4 at ODC
    secondary_split_db = 13.8 if splitter_ratio >= 16 else 10.5
    fiber_loss_db = (max_dist_km + max_drop_km) * 0.35
    connectors_splices_db = 2.0  # 4 connectors + fusion splices margin
    total_loss_db = round(primary_split_db + secondary_split_db + fiber_loss_db + connectors_splices_db, 2)
    rx_dbm = round(tx_dbm - total_loss_db, 2)

    if total_loss_db > max_budget_db or rx_dbm < rx_fail_dbm:
        status = "FAIL"
    elif rx_dbm < rx_warn_dbm:
        status = "WARNING"
    else:
        status = "PASS"
    return total_loss_db, rx_dbm, status


def _compute_scenario(
    points: Sequence[GeoPoint],
    odc_anchor: Optional[Tuple[float, float]],
    odc_anchor_id: Optional[str],
    odc_anchor_code: Optional[str],
    splitter_ratio: int,
    config: PlannerConfig,
    emit_draft_items: bool,
) -> Dict[str, Any]:
    effective_cap = max(1, splitter_ratio - max(0, min(config.spare_ports, splitter_ratio - 1)))
    odp_centers, clusters = _capacitated_clusters(points, effective_cap, config.max_drop_meters)

    if odc_anchor is not None:
        odc_coords = (round(odc_anchor[0], 6), round(odc_anchor[1], 6))
        create_new_odc = False
    else:
        avg_lng = sum(c[0] for c in odp_centers) / max(1, len(odp_centers))
        avg_lat = sum(c[1] for c in odp_centers) / max(1, len(odp_centers))
        odc_coords = (round(avg_lng, 6), round(avg_lat, 6))
        create_new_odc = True

    mst_nodes = [odc_coords] + list(odp_centers)
    mst_edges = _prim_mst(mst_nodes)

    # Compute shortest cumulative distance along MST from ODC (index 0) to each ODP
    adj: Dict[int, List[Tuple[int, float]]] = {i: [] for i in range(len(mst_nodes))}
    for u, v, d in mst_edges:
        adj[u].append((v, d))
        adj[v].append((u, d))
    dist_from_odc = [0.0] * len(mst_nodes)
    stack = [(0, -1)]
    while stack:
        curr, parent = stack.pop()
        for nxt, w in adj[curr]:
            if nxt != parent:
                dist_from_odc[nxt] = dist_from_odc[curr] + w
                stack.append((nxt, curr))

    total_dist_m = sum(d for _, _, d in mst_edges)
    max_dist_m = max(dist_from_odc) if dist_from_odc else 0.0

    # Auto-poles along MST distribution spans
    all_poles: List[Tuple[float, float]] = []
    edge_polylines: List[Tuple[int, int, float, List[Tuple[float, float]]]] = []
    for u, v, d in mst_edges:
        p_pts = _interpolate_poles(mst_nodes[u], mst_nodes[v], d, config.pole_spacing_m)
        all_poles.extend(p_pts)
        polyline = [mst_nodes[u]] + p_pts + [mst_nodes[v]]
        edge_polylines.append((u, v, d, polyline))

    # Drop cables ODP -> Homepass
    total_drop_m = 0.0
    max_drop_m = 0.0
    for c_idx, members in enumerate(clusters):
        ox, oy = odp_centers[c_idx]
        for m in members:
            d = haversine_m(oy, ox, points[m].lat, points[m].lng)
            total_drop_m += d
            if d > max_drop_m:
                max_drop_m = d

    odc_count = 1 if create_new_odc else 0
    odp_count = len(odp_centers)
    pole_count = len(all_poles)
    hp_count = len(points)

    costs = config.unit_costs
    capex_odc = odc_count * costs.odc_unit
    capex_odp = odp_count * costs.odp_unit
    capex_poles = pole_count * costs.pole_unit
    capex_dist = total_dist_m * costs.distribution_per_m
    capex_drop = total_drop_m * costs.drop_per_m
    total_capex_idr = round(capex_odc + capex_odp + capex_poles + capex_dist + capex_drop, 0)
    capex_per_hp = round(total_capex_idr / max(1, hp_count), 0)

    worst_loss_db, worst_rx_dbm, link_status = _evaluate_link_budget(
        splitter_ratio=splitter_ratio,
        max_dist_km=max_dist_m / 1000.0,
        max_drop_km=max_drop_m / 1000.0,
        optical_class=config.optical_budget_class,
    )

    summary = {
        "splitterRatio": f"1:{splitter_ratio}",
        "splitterPorts": splitter_ratio,
        "effectiveCapacityPerOdp": effective_cap,
        "homepassCount": hp_count,
        "odcCount": odc_count,
        "odpCount": odp_count,
        "poleCount": pole_count,
        "distributionCableMeters": round(total_dist_m, 1),
        "dropCableMeters": round(total_drop_m, 1),
        "totalCableMeters": round(total_dist_m + total_drop_m, 1),
        "maxDropMeters": round(max_drop_m, 1),
        "avgHomepassPerOdp": round(hp_count / max(1, odp_count), 2),
        "worstAttenuationDb": worst_loss_db,
        "worstOntRxDbm": worst_rx_dbm,
        "linkBudgetStatus": link_status,
        "estimatedCapexIdr": total_capex_idr,
        "capexPerHomepassIdr": capex_per_hp,
        "boqBreakdown": {
            "odcIdr": round(capex_odc, 0),
            "odpIdr": round(capex_odp, 0),
            "polesIdr": round(capex_poles, 0),
            "distributionCableIdr": round(capex_dist, 0),
            "dropCableIdr": round(capex_drop, 0),
        },
    }

    if not emit_draft_items:
        return {"summary": summary, "draftItems": []}

    prefix = config.code_prefix
    draft_items: List[Dict[str, Any]] = []

    # 1. ODC Node (if created)
    if create_new_odc:
        odc_id = f"ai-odc-{uuid.uuid4().hex[:8]}"
        odc_code = f"ODC-{prefix}-001"
        draft_items.append(
            {
                "id": odc_id,
                "kind": "odc",
                "code": odc_code,
                "name": f"AI Planned ODC ({prefix})",
                "coordinates": [odc_coords[0], odc_coords[1]],
                "capacity": max(48, odp_count * 4),
                "notes": f"Auto-planned ODC for {hp_count} homepasses ({summary['splitterRatio']})",
            }
        )
    else:
        odc_id = odc_anchor_id or ""
        odc_code = odc_anchor_code or "LIVE-ODC"

    # 2. ODP Nodes (linked logically to ODC!)
    odp_meta: List[Tuple[str, str]] = []
    for idx, (ox, oy) in enumerate(odp_centers):
        odp_id = f"ai-odp-{idx + 1:03d}-{uuid.uuid4().hex[:6]}"
        odp_code = f"ODP-{prefix}-{idx + 1:03d}"
        odp_meta.append((odp_id, odp_code))
        node_obj: Dict[str, Any] = {
            "id": odp_id,
            "kind": "odp",
            "code": odp_code,
            "name": f"AI ODP #{idx + 1:02d} ({len(clusters[idx])}/{splitter_ratio} ports)",
            "coordinates": [ox, oy],
            "totalPort": splitter_ratio,
            "notes": f"AI Clustered {len(clusters[idx])} HP · Splitter {summary['splitterRatio']}",
        }
        if odc_id:
            node_obj["parentRefId"] = odc_id
            node_obj["parentRefCode"] = odc_code
        draft_items.append(node_obj)

    # 3. Auto-Poles along MST distribution spans
    for p_idx, (px, py) in enumerate(all_poles):
        draft_items.append(
            {
                "id": f"ai-pole-{p_idx + 1:03d}-{uuid.uuid4().hex[:6]}",
                "kind": "pole",
                "code": f"POLE-{prefix}-{p_idx + 1:03d}",
                "name": f"Auto Pole #{p_idx + 1:03d}",
                "coordinates": [px, py],
                "ownershipType": "OWN",
                "heightMeters": 7,
                "notes": f"Auto-spaced every {int(config.pole_spacing_m)}m along MST distribution route",
            }
        )

    # 4. Distribution Cables (MST segments)
    dist_fiber_count = 24 if odp_count <= 12 else 48
    for e_idx, (u, v, length_m, polyline) in enumerate(edge_polylines):
        from_id, from_code = (odc_id, odc_code) if u == 0 else odp_meta[u - 1]
        to_id, to_code = (odc_id, odc_code) if v == 0 else odp_meta[v - 1]
        cable_obj: Dict[str, Any] = {
            "id": f"ai-dist-{e_idx + 1:03d}-{uuid.uuid4().hex[:6]}",
            "kind": "cable",
            "code": f"CAB-DIST-{prefix}-{e_idx + 1:03d}",
            "cableTier": "distribution",
            "fiberCount": dist_fiber_count,
            "coordinates": [[pt[0], pt[1]] for pt in polyline],
            "lengthMeters": round(length_m, 1),
            "fromRefCode": from_code,
            "toRefCode": to_code,
            "notes": f"AI MST Distribution Span ({from_code} -> {to_code})",
        }
        if from_id:
            cable_obj["fromRefId"] = from_id
        if to_id:
            cable_obj["toRefId"] = to_id
        draft_items.append(cable_obj)

    # 5. Homepasses (when synthetic or requested) + Drop Cables (ODP -> Homepass)
    drop_seq = 0
    for c_idx, members in enumerate(clusters):
        odp_id, odp_code = odp_meta[c_idx]
        ox, oy = odp_centers[c_idx]
        for m in members:
            pt = points[m]
            hp_code = pt.code or f"HP-{prefix}-{m + 1:03d}"
            is_synthetic = pt.existing_id is None
            hp_ref_id = pt.existing_id or f"ai-hp-{m + 1:03d}-{uuid.uuid4().hex[:6]}"
            if is_synthetic or config.include_existing_homepasses_as_draft:
                draft_items.append(
                    {
                        "id": hp_ref_id,
                        "kind": "homepass",
                        "code": hp_code,
                        "name": hp_code,
                        "coordinates": [pt.lng, pt.lat],
                        "parentRefId": odp_id,
                        "parentRefCode": odp_code,
                        "buildingType": "RESIDENTIAL",
                        "address": pt.address or f"Auto-Planned {hp_code}",
                        "notes": f"Assigned to {odp_code}",
                    }
                )
            drop_seq += 1
            drop_len = round(haversine_m(oy, ox, pt.lat, pt.lng), 1)
            draft_items.append(
                {
                    "id": f"ai-drop-{drop_seq:04d}-{uuid.uuid4().hex[:6]}",
                    "kind": "cable",
                    "code": f"DROP-{prefix}-{drop_seq:04d}",
                    "cableTier": "drop",
                    "fiberCount": 2,
                    "coordinates": [[ox, oy], [pt.lng, pt.lat]],
                    "lengthMeters": drop_len,
                    "fromRefId": odp_id,
                    "fromRefCode": odp_code,
                    "toRefId": hp_ref_id,
                    "toRefCode": hp_code,
                    "notes": f"AI Auto-Drop ({odp_code} -> {hp_code}, {drop_len}m)",
                }
            )

    return {"summary": summary, "draftItems": draft_items}


def run_ftth_auto_planner(
    homepasses: Sequence[GeoPoint],
    polygon_ring: Optional[Sequence[Tuple[float, float]]],
    synthetic_homepass_count: int,
    odc_anchor: Optional[Tuple[float, float]],
    odc_anchor_id: Optional[str],
    odc_anchor_code: Optional[str],
    config: PlannerConfig,
) -> Dict[str, Any]:
    """
    Top-level deterministic spatial FTTH planner orchestrator.
    Evaluates both 1:8 and 1:16 scenarios and produces CAD Studio draftItems
    for the requested primary splitter ratio.
    """
    pts: List[GeoPoint] = list(homepasses)
    input_mode = "EXISTING_HOMEPASSES"

    if not pts and polygon_ring and len(polygon_ring) >= 3 and synthetic_homepass_count > 0:
        pts = generate_homepasses_in_polygon(
            ring=polygon_ring,
            target_count=synthetic_homepass_count,
            prefix=config.code_prefix,
        )
        input_mode = "SYNTHETIC_POLYGON_GRID"

    if not pts:
        raise ValueError("No homepasses available to plan. Provide live homepasses or a polygon with synthetic count.")
    if len(pts) > MAX_HOMEPASS_LIMIT:
        raise ValueError(f"Homepass limit exceeded ({len(pts)} > {MAX_HOMEPASS_LIMIT}). Split into smaller zones.")

    primary_ratio = 16 if config.splitter_ratio >= 16 else 8
    alt_ratio = 8 if primary_ratio == 16 else 16

    primary_result = _compute_scenario(
        points=pts,
        odc_anchor=odc_anchor,
        odc_anchor_id=odc_anchor_id,
        odc_anchor_code=odc_anchor_code,
        splitter_ratio=primary_ratio,
        config=config,
        emit_draft_items=True,
    )
    alt_result = _compute_scenario(
        points=pts,
        odc_anchor=odc_anchor,
        odc_anchor_id=odc_anchor_id,
        odc_anchor_code=odc_anchor_code,
        splitter_ratio=alt_ratio,
        config=config,
        emit_draft_items=False,
    )

    s8 = primary_result["summary"] if primary_ratio == 8 else alt_result["summary"]
    s16 = primary_result["summary"] if primary_ratio == 16 else alt_result["summary"]

    # Recommend the cheaper PASS scenario (if 1:16 passes link budget & saves Capex, recommend 1:16)
    if s16["linkBudgetStatus"] == "PASS" and s16["estimatedCapexIdr"] < s8["estimatedCapexIdr"]:
        recommended_ratio = "1:16"
        savings = round(s8["estimatedCapexIdr"] - s16["estimatedCapexIdr"], 0)
        recommendation_reason = (
            f"1:16 passes {config.optical_budget_class} ({s16['worstOntRxDbm']} dBm) "
            f"and reduces Capex by IDR {int(savings):,} ({s16['odpCount']} vs {s8['odpCount']} ODPs)."
        )
    else:
        recommended_ratio = "1:8"
        recommendation_reason = (
            f"1:8 provides stronger optical headroom ({s8['worstOntRxDbm']} dBm vs {s16['worstOntRxDbm']} dBm) "
            f"with optimal port density ({s8['odpCount']} ODPs)."
        )

    return {
        "inputMode": input_mode,
        "selectedRatio": f"1:{primary_ratio}",
        "recommendedRatio": recommended_ratio,
        "recommendationReason": recommendation_reason,
        "primary": primary_result["summary"],
        "scenarios": {
            "ratio_1_8": s8,
            "ratio_1_16": s16,
        },
        "draftItems": primary_result["draftItems"],
    }
