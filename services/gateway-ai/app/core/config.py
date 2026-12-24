"""
K2NET FTTH AI Gateway — Configuration Module
Pydantic Settings dengan validasi ENV variables.
"""
from pydantic_settings import BaseSettings
from pydantic import Field
from typing import Literal


class Settings(BaseSettings):
    # ── Server ───────────────────────────────────────────────────
    PORT: int = Field(default=5012)
    LOG_LEVEL: str = Field(default="INFO")
    ENVIRONMENT: str = Field(default="production")

    # ── Database (PostgreSQL 17 + pgvector) ──────────────────────
    DATABASE_URL: str = Field(
        default="",
        description="Database connection string with pgvector (e.g. postgresql+asyncpg://user:pass@host:5432/db)"
    )
    DB_POOL_SIZE: int = Field(default=10)
    DB_MAX_OVERFLOW: int = Field(default=5)

    # ── Security & Audit (Kong Internal Gateway Token & Audit Client) ─
    GATEWAY_INTERNAL_TOKEN: str = Field(
        default="",
        description="Internal shared secret for Kong requests"
    )
    AUDIT_GATEWAY_URL: str = Field(
        default="http://ftth-audit-gateway:5009",
        description="Base URL for centralized audit gateway"
    )
    REDIS_ADDR: str = Field(
        default="redis:6379",
        description="Redis host:port address (e.g. redis:6379 or ftth-redis:6379)"
    )
    STORAGE_GATEWAY_URL: str = Field(
        default="http://ftth-storage-gateway:5004",
        description="Base URL for internal Go storage-gateway (MinIO S3 proxy)"
    )
    BACKEND_INTERNAL_URL: str = Field(
        default="http://backend:9090",
        description="Base URL for internal Spring Boot backend"
    )

    # ── LLM Provider Configuration ────────────────────────────────
    DEFAULT_LLM_PROVIDER: Literal["openai", "gemini", "deepseek", "custom", "ollama", "local"] = Field(default="gemini")
    FALLBACK_LLM_PROVIDER: Literal["openai", "gemini", "deepseek", "custom", "ollama", "none"] = Field(default="openai")

    OPENAI_API_KEY: str = Field(default="")
    OPENAI_EMBEDDING_MODEL: str = Field(default="text-embedding-3-small")
    OPENAI_CHAT_MODEL: str = Field(default="gpt-4o-mini")

    GEMINI_API_KEY: str = Field(default="")
    GOOGLE_API_KEY: str = Field(default="")
    GEMINI_EMBEDDING_MODEL: str = Field(default="models/gemini-embedding-001")
    GEMINI_CHAT_MODEL: str = Field(default="models/gemini-2.5-flash")

    # DeepSeek Cloud / Groq / OpenRouter / Custom OpenAI-Compatible
    DEEPSEEK_API_KEY: str = Field(default="")
    DEEPSEEK_BASE_URL: str = Field(default="https://api.deepseek.com/v1")
    DEEPSEEK_CHAT_MODEL: str = Field(default="deepseek-chat")

    # Local / On-Premise Ollama Engine
    OLLAMA_BASE_URL: str = Field(default="http://host.docker.internal:11434/v1")
    OLLAMA_CHAT_MODEL: str = Field(default="llama3.2")
    OLLAMA_EMBEDDING_MODEL: str = Field(default="nomic-embed-text")

    # ── RAG Configuration ─────────────────────────────────────────
    RAG_CHUNK_SIZE: int = Field(default=500)       # tokens per chunk
    RAG_CHUNK_OVERLAP: int = Field(default=50)     # overlap tokens
    RAG_RETRIEVAL_LIMIT: int = Field(default=4)    # top-K chunks per query
    RAG_MIN_SIMILARITY: float = Field(default=0.25)  # cosine similarity threshold
    EMBEDDING_DIMENSION: int = Field(default=1536)  # pgvector dimensi

    # ── CORS ──────────────────────────────────────────────────────
    ALLOWED_ORIGINS: list[str] = Field(
        default=["http://localhost:3001", "http://localhost:3002"]
    )

    class Config:
        env_file = ".env"
        case_sensitive = True


def _hydrate_from_env_file(cfg: Settings) -> Settings:
    """Hydrates blank LLM API keys from mounted ENV_FILE_PATH (/opt/project5/services/.env)."""
    import os
    env_path = os.getenv("ENV_FILE_PATH", "/opt/project5/services/.env")
    if not env_path or not os.path.isfile(env_path):
        return cfg
    parsed: dict[str, str] = {}
    try:
        with open(env_path, "r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                s = line.strip()
                if not s or s.startswith("#") or "=" not in s:
                    continue
                k, v = s.split("=", 1)
                parsed[k.strip()] = v.strip().strip('"').strip("'")
    except Exception:
        return cfg

    for key in (
        "GEMINI_API_KEY",
        "GOOGLE_API_KEY",
        "OPENAI_API_KEY",
        "DEEPSEEK_API_KEY",
        "DEEPSEEK_BASE_URL",
        "OLLAMA_BASE_URL",
        "OLLAMA_CHAT_MODEL",
        "OLLAMA_EMBEDDING_MODEL",
        "GEMINI_CHAT_MODEL",
        "GEMINI_EMBEDDING_MODEL",
        "OPENAI_CHAT_MODEL",
        "OPENAI_EMBEDDING_MODEL",
    ):
        if not getattr(cfg, key, "") and parsed.get(key):
            setattr(cfg, key, parsed[key])
            os.environ.setdefault(key, parsed[key])
    return cfg


settings = _hydrate_from_env_file(Settings())
