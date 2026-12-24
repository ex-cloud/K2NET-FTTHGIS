"""
K2NET FTTH AI Gateway — DLP / PII & Secret Redaction Guardrail (ADR-0045 / V122)
Masks sensitive secrets, credentials, private keys, API tokens, and PII (Indonesian NIK / financial IDs)
BEFORE storing document chunks or sending context/attachments to external LLM providers.
"""
from __future__ import annotations

import re
from typing import Tuple

_REDACTION_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    # 1. PEM Private Keys (RSA, EC, OPENSSH, PGP, WireGuard)
    (
        re.compile(
            r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----",
            re.IGNORECASE,
        ),
        "[REDACTED_PRIVATE_KEY]",
    ),
    # 2. K2NET PAT / Edge Agent tokens & major Cloud/LLM API keys
    (
        re.compile(
            r"\b(?:k2_pat_[A-Za-z0-9_\-]{12,}|k2_edge_[A-Za-z0-9_\-]{12,}|"
            r"sk-[A-Za-z0-9_\-]{16,}|AIza[0-9A-Za-z_\-]{20,}|"
            r"gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9\-]{16,})\b"
        ),
        "[REDACTED_TOKEN]",
    ),
    # 3. Bearer JWTs (3 dot-separated base64url segments starting with eyJ)
    (
        re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\b"),
        "[REDACTED_JWT]",
    ),
    # 4. Inline password / PPPoE / RADIUS / WireGuard PrivateKey assignments
    (
        re.compile(
            r"(?i)(\b(?:password|passwd|pwd|pppoe_password|radius_secret|shared_secret|"
            r"api_key|api_secret|client_secret|access_token|private_key|PrivateKey|"
            r"webhook_secret|db_password|snmp_community)\s*[:=]\s*['\"]?)([^\s'\",;}{]{4,})"
        ),
        r"\1[REDACTED_SECRET]",
    ),
    # 5. Indonesian NIK / KTP (16 digits preceded by NIK/KTP/No. KTP label)
    (
        re.compile(r"(?i)(\b(?:nik|ktp|no\.?\s*ktp|nomor\s*identitas)\s*[:#=\-]?\s*)\d{16}\b"),
        r"\1[REDACTED_NIK]",
    ),
    # 6. Financial / Bank account or credit card numbers when labeled
    (
        re.compile(
            r"(?i)(\b(?:rekening|no\.?\s*rek|bank\s*account|credit\s*card|kartu\s*kredit|iban)\s*[:#=\-]?\s*)"
            r"(?:\d[\s\-]?){10,19}\b"
        ),
        r"\1[REDACTED_FINANCIAL]",
    ),
)


def redact_sensitive_text(text: str) -> Tuple[str, int]:
    """
    Redacts secrets & PII deterministically.
    Returns (sanitized_text, total_redactions_applied).
    """
    if not text:
        return text, 0
    sanitized = text
    total_hits = 0
    for pattern, replacement in _REDACTION_PATTERNS:
        sanitized, count = pattern.subn(replacement, sanitized)
        total_hits += count
    return sanitized, total_hits
