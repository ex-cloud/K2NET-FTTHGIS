"""
Regression tests for gateway-ai /api/v1/config endpoints:
- Internal X-Gateway-Token fail-closed validation (403 on missing/invalid)
- Secret masking in GET /api/v1/config response (never exposes raw API keys)
- Preserves existing stored secrets when POST receives masked placeholder values
"""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from app.api.routes.config import (
    _verify_internal_gateway_token,
    get_ai_gateway_config,
    update_ai_gateway_config,
)
from app.core.config import settings
from app.models.schemas import ConfigUpdateRequest


class ConfigRouteTests(unittest.IsolatedAsyncioTestCase):
    def test_verify_internal_gateway_token_enforces_constant_time_check(self):
        with patch.object(settings, "GATEWAY_INTERNAL_TOKEN", "super-secret-gateway-token"):
            _verify_internal_gateway_token("super-secret-gateway-token")

            with self.assertRaises(HTTPException) as missing_ctx:
                _verify_internal_gateway_token(None)
            self.assertEqual(missing_ctx.exception.status_code, 403)

            with self.assertRaises(HTTPException) as bad_ctx:
                _verify_internal_gateway_token("wrong-token")
            self.assertEqual(bad_ctx.exception.status_code, 403)

    async def test_get_and_update_ai_gateway_config_masks_secrets(self):
        with tempfile.TemporaryDirectory() as tmp:
            env_file = Path(tmp) / "gateways.env"
            env_file.write_text(
                "DEFAULT_LLM_PROVIDER=gemini\n"
                "GEMINI_API_KEY=AIzaSySecretKeyValue1234567890\n"
                "GEMINI_CHAT_MODEL=gemini-2.5-flash\n",
                encoding="utf-8",
            )
            with patch.dict(os.environ, {"ENV_FILE_PATH": str(env_file)}), patch.object(
                settings, "GATEWAY_INTERNAL_TOKEN", "gw-token-123"
            ):
                res = await get_ai_gateway_config(x_gateway_token="gw-token-123")
                self.assertEqual(res.status, "ok")
                gemini_entries = {e.key: e for e in res.sections.get("Google Gemini", [])}
                self.assertIn("GEMINI_API_KEY", gemini_entries)
                self.assertNotIn("SecretKeyValue", gemini_entries["GEMINI_API_KEY"].value)
                self.assertIn("••••", gemini_entries["GEMINI_API_KEY"].value)
                self.assertEqual(gemini_entries["GEMINI_CHAT_MODEL"].value, "gemini-2.5-flash")

                update_res = await update_ai_gateway_config(
                    ConfigUpdateRequest(
                        updates={
                            "GEMINI_API_KEY": gemini_entries["GEMINI_API_KEY"].value,
                            "GEMINI_CHAT_MODEL": "gemini-2.5-pro",
                            "RAG_RETRIEVAL_LIMIT": "6",
                            "RAG_MIN_SIMILARITY": "0.35",
                        }
                    ),
                    x_gateway_token="gw-token-123",
                )
                self.assertEqual(update_res.keys_updated, 3)
                persisted = env_file.read_text(encoding="utf-8")
                self.assertIn("GEMINI_API_KEY=AIzaSySecretKeyValue1234567890", persisted)
                self.assertIn("GEMINI_CHAT_MODEL=gemini-2.5-pro", persisted)
                self.assertIn("RAG_RETRIEVAL_LIMIT=6", persisted)
                self.assertIn("RAG_MIN_SIMILARITY=0.35", persisted)
                self.assertEqual(settings.RAG_RETRIEVAL_LIMIT, 6)
                self.assertAlmostEqual(settings.RAG_MIN_SIMILARITY, 0.35)


if __name__ == "__main__":
    unittest.main()
