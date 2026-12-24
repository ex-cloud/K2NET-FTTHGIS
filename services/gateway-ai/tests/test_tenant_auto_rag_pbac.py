"""
Automated Security & Integration Unit Test Suite for V122 (3-Layer Tenant Auto-RAG,
PBAC-Aware AI Copilot, DLP Redaction, Daily Quota, & Live Tools).
Run: PYTHONPATH=services/gateway-ai python3 -m unittest discover -s services/gateway-ai/tests
"""
import asyncio
import unittest
import uuid

from app.api.dependencies import TenantContext
from app.core.dlp_redactor import redact_sensitive_text
from app.core.pbac_resolver import _is_forbidden_system_perm, compute_pbac_fingerprint
from app.core.quota_meter import (
    check_and_consume_daily_quota,
    default_daily_limit_for_tier,
    default_max_docs_for_tier,
)
from app.core.redis_client import parse_redis_addr
from app.db.vector_store import _build_access_where_clause
from app.services.live_tools import (
    _build_project_scope_sql,
    tool_billing_arrears_summary,
    tool_odp_capacity_status,
)
from app.services.tenant_indexer import (
    is_indexable_vault_folder,
    resolve_required_permission_for_folder,
)


class TestV122TenantAutoRagSecurity(unittest.TestCase):
    def test_dlp_redacts_secrets_tokens_keys_and_pii(self):
        raw = (
            "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtest\n-----END RSA PRIVATE KEY-----\n"
            "token1=k2_pat_abcdef1234567890 token2=k2_edge_xyz987654321098\n"
            "openai=sk-proj1234567890abcdef1234 gemini=AIzaSyA1234567890abcdefghijk\n"
            "pppoe_password=SuperSecretPPPoE99 radius_secret: MyRadiusKey123\n"
            "NIK: 3201011234567890 Rekening: 1234-5678-9012-3456\n"
            "Normal FTTH ODP-ZN-6267-001 redaman -18.5 dBm"
        )
        sanitized, hits = redact_sensitive_text(raw)
        self.assertGreaterEqual(hits, 7)
        self.assertNotIn("MIIEowIBAAKCAQEAtest", sanitized)
        self.assertNotIn("k2_pat_abcdef1234567890", sanitized)
        self.assertNotIn("k2_edge_xyz987654321098", sanitized)
        self.assertNotIn("SuperSecretPPPoE99", sanitized)
        self.assertNotIn("MyRadiusKey123", sanitized)
        self.assertNotIn("3201011234567890", sanitized)
        self.assertIn("[REDACTED_PRIVATE_KEY]", sanitized)
        self.assertIn("[REDACTED_TOKEN]", sanitized)
        self.assertIn("[REDACTED_SECRET]", sanitized)
        self.assertIn("[REDACTED_NIK]", sanitized)
        self.assertIn("ODP-ZN-6267-001", sanitized)
        self.assertIn("-18.5 dBm", sanitized)

    def test_scope_air_gap_blocks_system_prefixes(self):
        self.assertTrue(_is_forbidden_system_perm("system.organizations.view"))
        self.assertTrue(_is_forbidden_system_perm("platform.workspace.manage"))
        self.assertTrue(_is_forbidden_system_perm("billing.read"))
        self.assertTrue(_is_forbidden_system_perm("billing.invoices.read"))
        self.assertTrue(_is_forbidden_system_perm("licensing.issue"))
        self.assertFalse(_is_forbidden_system_perm("billing.view"))
        self.assertFalse(_is_forbidden_system_perm("org.compliance.view"))
        self.assertFalse(_is_forbidden_system_perm("ai.copilot.use"))

    def test_pbac_fingerprint_isolates_admin_vs_technician_cache(self):
        admin_fp = compute_pbac_fingerprint(
            frozenset({"network.view", "billing.view", "org.compliance.view", "ai.copilot.use"}),
            True,
            (),
        )
        tech_fp = compute_pbac_fingerprint(
            frozenset({"network.view", "ticket.view", "ai.copilot.use"}),
            False,
            ("proj-2",),
        )
        tech_other_proj_fp = compute_pbac_fingerprint(
            frozenset({"network.view", "ticket.view", "ai.copilot.use"}),
            False,
            ("proj-1",),
        )
        self.assertNotEqual(admin_fp, tech_fp)
        self.assertNotEqual(tech_fp, tech_other_proj_fp)

    def test_vector_store_where_clause_enforces_layer1_layer2_pbac_and_project(self):
        tid = uuid.uuid4()
        where_sql, params = _build_access_where_clause(
            tenant_id=tid,
            is_platform_admin=False,
            include_global_base=True,
            allowed_scopes=["GLOBAL", "TENANT_INTERNAL"],
            scope="GENERAL",
            category="ALL",
            user_permissions=["network.view", "ticket.view"],
            all_projects_allowed=False,
            allowed_project_ids=["proj-2"],
            active_project_id="proj-2",
            has_chunk_alias=True,
        )
        self.assertIn("d.scope = 'GLOBAL'", where_sql)
        self.assertIn("d.scope = 'TENANT_INTERNAL'", where_sql)
        self.assertNotIn("PLATFORM_INTERNAL", where_sql)
        self.assertIn("d.required_permission = ANY(:user_permissions)", where_sql)
        self.assertIn("CAST(d.project_id AS text) = ANY(:allowed_project_ids)", where_sql)
        self.assertEqual(params["tenant_id"], str(tid))
        self.assertEqual(params["allowed_project_ids"], ["proj-2"])
        self.assertFalse(params["all_projects_allowed"])

    def test_vault_folder_pbac_mapping_and_whitelist(self):
        self.assertTrue(is_indexable_vault_folder("documents/technical"))
        self.assertTrue(is_indexable_vault_folder("documents/legal/contracts"))
        self.assertTrue(is_indexable_vault_folder("documents/compliance"))
        self.assertTrue(is_indexable_vault_folder("documents/billing"))
        self.assertFalse(is_indexable_vault_folder("avatars"))
        self.assertFalse(is_indexable_vault_folder("branding"))
        self.assertEqual(resolve_required_permission_for_folder("documents/legal"), "org.compliance.view")
        self.assertEqual(resolve_required_permission_for_folder("documents/compliance"), "org.compliance.view")
        self.assertEqual(resolve_required_permission_for_folder("documents/billing"), "billing.view")
        self.assertEqual(resolve_required_permission_for_folder("documents/technical"), "storage.files.view")

    def test_redis_addr_parser(self):
        self.assertEqual(parse_redis_addr("redis:6379"), ("redis", 6379))
        self.assertEqual(parse_redis_addr("redis://ftth-redis:6380/0"), ("ftth-redis", 6380))
        self.assertEqual(parse_redis_addr("127.0.0.1"), ("127.0.0.1", 6379))

    def test_tier_quotas(self):
        self.assertEqual(default_daily_limit_for_tier("FREE"), 30)
        self.assertEqual(default_daily_limit_for_tier("STARTER"), 100)
        self.assertEqual(default_daily_limit_for_tier("PRO"), 500)
        self.assertEqual(default_daily_limit_for_tier("ENTERPRISE"), 3000)
        self.assertEqual(default_max_docs_for_tier("FREE"), 25)
        self.assertEqual(default_max_docs_for_tier("PRO"), 250)
        self.assertEqual(default_max_docs_for_tier("ENTERPRISE"), 2000)

    def test_live_tools_enforce_pbac_and_strict_project_isolation(self):
        tech_ctx = TenantContext(
            tenant_id=uuid.uuid4(),
            actor_id=str(uuid.uuid4()),
            actor_role="technician",
            tenant_realm="k2net-tenants",
            is_platform_admin=False,
            tenant_slug="ops",
            plan_tier="ENTERPRISE",
            permissions=frozenset({"ticket.view", "ai.copilot.use"}),
            strict_project_isolation=True,
            all_projects_allowed=False,
            allowed_project_ids=("proj-2",),
            pbac_fingerprint="abc123",
        )
        # Billing tool MUST be rejected by PBAC before touching DB
        billing_res = asyncio.run(tool_billing_arrears_summary(tech_ctx, "proj-2"))
        self.assertEqual(billing_res["status"], "FORBIDDEN_BY_PBAC")
        self.assertEqual(billing_res["required_permission"], "billing.view")

        # ODP tool MUST be rejected because network.view is missing
        odp_res = asyncio.run(tool_odp_capacity_status(tech_ctx, "proj-2"))
        self.assertEqual(odp_res["status"], "FORBIDDEN_BY_PBAC")

        # Strict project isolation clause MUST lock to allowed_project_ids
        clause, params = _build_project_scope_sql(tech_ctx, None, "t.project_id")
        self.assertIn("ANY(:allowed_pids)", clause)
        self.assertEqual(params["allowed_pids"], ["proj-2"])

        # Platform admin bypasses daily tenant quota
        allowed, quota = asyncio.run(
            check_and_consume_daily_quota(uuid.uuid4(), 30, is_platform_admin=True)
        )
        self.assertTrue(allowed)
        self.assertGreater(quota["daily_limit"], 100000)


if __name__ == "__main__":
    unittest.main()
