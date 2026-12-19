"""Unit tests for K2NET FTTH Spatial Auto-Planner Engine (PKG_AI_FTTH_DESIGNER)."""
from __future__ import annotations

import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.services.ftth_auto_planner import (  # noqa: E402
    GeoPoint,
    MAX_HOMEPASS_LIMIT,
    PlannerConfig,
    generate_homepasses_in_polygon,
    haversine_m,
    point_in_polygon,
    run_ftth_auto_planner,
)


BANDUNG_CLUSTER_RING = [
    (107.6300, -6.9040),
    (107.6330, -6.9040),
    (107.6330, -6.9015),
    (107.6300, -6.9015),
    (107.6300, -6.9040),
]


class TestFtthAutoPlanner(unittest.TestCase):
    def test_synthetic_polygon_grid_stays_inside_polygon(self):
        pts = generate_homepasses_in_polygon(BANDUNG_CLUSTER_RING, target_count=32, prefix="DGO")
        self.assertEqual(len(pts), 32)
        for pt in pts:
            self.assertTrue(point_in_polygon(pt.lng, pt.lat, BANDUNG_CLUSTER_RING))
            self.assertTrue(pt.code.startswith("HP-DGO-"))

    def test_balanced_clustering_1_8_vs_1_16_and_draft_items_valid(self):
        cfg = PlannerConfig(
            splitter_ratio=8,
            spare_ports=2,
            max_drop_meters=150.0,
            pole_spacing_m=45.0,
            optical_budget_class="CLASS_B_PLUS",
            code_prefix="ZN01",
        )
        res = run_ftth_auto_planner(
            homepasses=[],
            polygon_ring=BANDUNG_CLUSTER_RING,
            synthetic_homepass_count=24,
            odc_anchor=None,
            odc_anchor_id=None,
            odc_anchor_code=None,
            config=cfg,
        )
        self.assertEqual(res["inputMode"], "SYNTHETIC_POLYGON_GRID")
        self.assertEqual(res["selectedRatio"], "1:8")
        self.assertIn(res["recommendedRatio"], ("1:8", "1:16"))

        s8 = res["scenarios"]["ratio_1_8"]
        s16 = res["scenarios"]["ratio_1_16"]
        self.assertEqual(s8["homepassCount"], 24)
        self.assertEqual(s16["homepassCount"], 24)
        self.assertGreaterEqual(s8["odpCount"], 4)  # 24 / (8-2) = 4 ODPs
        self.assertLessEqual(s16["odpCount"], s8["odpCount"])
        self.assertLessEqual(s8["maxDropMeters"], 150.5)
        self.assertEqual(s8["linkBudgetStatus"], "PASS")
        self.assertGreater(s8["estimatedCapexIdr"], 0)

        # Verify CAD Studio draftItems schema integrity
        items = res["draftItems"]
        kinds = {it["kind"] for it in items}
        self.assertTrue({"odc", "odp", "homepass", "cable"}.issubset(kinds))

        odc_ids = {it["id"] for it in items if it["kind"] == "odc"}
        odp_ids = {it["id"] for it in items if it["kind"] == "odp"}
        for it in items:
            if it["kind"] == "odp":
                self.assertIn(it["parentRefId"], odc_ids)
            if it["kind"] == "homepass":
                self.assertIn(it["parentRefId"], odp_ids)

    def test_existing_homepasses_with_live_odc_anchor_and_poles(self):
        # Spread 10 homepasses across ~220m so poles are interpolated
        pts = [
            GeoPoint(lng=107.6300 + i * 0.00022, lat=-6.9030, code=f"HP-EX-{i + 1:02d}", existing_id=f"live-hp-{i + 1}")
            for i in range(10)
        ]
        cfg = PlannerConfig(splitter_ratio=16, spare_ports=2, max_drop_meters=120.0, pole_spacing_m=40.0)
        res = run_ftth_auto_planner(
            homepasses=pts,
            polygon_ring=None,
            synthetic_homepass_count=0,
            odc_anchor=(107.6285, -6.9030),
            odc_anchor_id="00000000-0000-0000-0000-000000000123",
            odc_anchor_code="ODC-LIVE-01",
            config=cfg,
        )
        self.assertEqual(res["inputMode"], "EXISTING_HOMEPASSES")
        self.assertEqual(res["primary"]["odcCount"], 0)
        self.assertGreaterEqual(res["primary"]["poleCount"], 3)
        self.assertLessEqual(res["primary"]["maxDropMeters"], 120.5)
        self.assertEqual(haversine_m(-6.9030, 107.6285, -6.9030, 107.6285), 0.0)

    def test_enforces_2000_homepass_cap(self):
        pts = [GeoPoint(lng=107.63, lat=-6.90) for _ in range(MAX_HOMEPASS_LIMIT + 1)]
        with self.assertRaises(ValueError):
            run_ftth_auto_planner(
                homepasses=pts,
                polygon_ring=None,
                synthetic_homepass_count=0,
                odc_anchor=None,
                odc_anchor_id=None,
                odc_anchor_code=None,
                config=PlannerConfig(),
            )


if __name__ == "__main__":
    unittest.main()
