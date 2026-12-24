"""
K2NET FTTH AI Gateway — Lightweight Native Async Redis RESP Client
Zero external dependencies; parses REDIS_ADDR dynamically (default redis:6379).
Supports GET/SET/NX/DEL/INCR/EXPIRE/SCAN/LPUSH/BRPOP for Semantic Cache,
PBAC cache, Daily Quota Metering, and Durable Auto-Indexing Queue.
"""
from __future__ import annotations

import asyncio
import logging
from typing import Any, List, Optional, Tuple

logger = logging.getLogger(__name__)


def parse_redis_addr(addr: str) -> Tuple[str, int]:
    """Parses host:port or redis://host:port into (host, port)."""
    cleaned = (addr or "redis:6379").strip()
    if cleaned.startswith("redis://"):
        cleaned = cleaned[len("redis://"):]
    if "/" in cleaned:
        cleaned = cleaned.split("/", 1)[0]
    if "@" in cleaned:
        cleaned = cleaned.rsplit("@", 1)[-1]
    if ":" in cleaned:
        host, port_str = cleaned.rsplit(":", 1)
        try:
            return host.strip() or "redis", int(port_str.strip())
        except ValueError:
            return host.strip() or "redis", 6379
    return cleaned or "redis", 6379


def encode_resp(*args: Any) -> bytes:
    buf = [f"*{len(args)}\r\n".encode("utf-8")]
    for arg in args:
        s = arg if isinstance(arg, bytes) else str(arg).encode("utf-8")
        buf.append(f"${len(s)}\r\n".encode("utf-8"))
        buf.append(s)
        buf.append(b"\r\n")
    return b"".join(buf)


async def read_resp(reader: asyncio.StreamReader) -> Any:
    line = await reader.readline()
    if not line:
        return None
    prefix = line[:1]
    payload = line[1:-2]
    if prefix == b"+":
        return payload.decode("utf-8", errors="replace")
    if prefix == b"-":
        logger.warning("Redis error response: %s", payload.decode("utf-8", errors="replace"))
        return None
    if prefix == b":":
        return int(payload)
    if prefix == b"$":
        length = int(payload)
        if length == -1:
            return None
        data = await reader.readexactly(length)
        await reader.readexactly(2)
        return data.decode("utf-8", errors="replace")
    if prefix == b"*":
        count = int(payload)
        if count == -1:
            return None
        return [await read_resp(reader) for _ in range(count)]
    return None


class AsyncRedisClient:
    """Async RESP client using dynamic REDIS_ADDR from app.core.config.settings."""

    def __init__(self, addr: Optional[str] = None):
        self._explicit_addr = addr
        self.enabled = True

    @property
    def host_port(self) -> Tuple[str, int]:
        if self._explicit_addr:
            return parse_redis_addr(self._explicit_addr)
        from app.core.config import settings
        return parse_redis_addr(getattr(settings, "REDIS_ADDR", "redis:6379"))

    async def execute(self, *args: Any, read_timeout: float = 2.0, connect_timeout: float = 1.5) -> Any:
        if not self.enabled:
            return None
        host, port = self.host_port
        writer = None
        try:
            reader, writer = await asyncio.wait_for(
                asyncio.open_connection(host, port),
                timeout=connect_timeout,
            )
            writer.write(encode_resp(*args))
            await writer.drain()
            return await asyncio.wait_for(read_resp(reader), timeout=read_timeout)
        except Exception as exc:
            logger.debug("Redis command %s failed (%s:%s): %s", args[0] if args else "?", host, port, exc)
            return None
        finally:
            if writer is not None:
                try:
                    writer.close()
                    await writer.wait_closed()
                except Exception:
                    pass

    async def ping(self) -> bool:
        return (await self.execute("PING")) == "PONG"

    async def get(self, key: str) -> Optional[str]:
        res = await self.execute("GET", key)
        return res if isinstance(res, str) else None

    async def set(self, key: str, value: str, ex: Optional[int] = None, nx: bool = False) -> bool:
        cmd: List[Any] = ["SET", key, value]
        if ex is not None:
            cmd.extend(["EX", int(ex)])
        if nx:
            cmd.append("NX")
        res = await self.execute(*cmd)
        return res == "OK"

    async def delete(self, *keys: str) -> int:
        if not keys:
            return 0
        res = await self.execute("DEL", *keys)
        return int(res) if isinstance(res, int) else 0

    async def incr_with_ttl(self, key: str, ttl_seconds: int) -> Optional[int]:
        val = await self.execute("INCR", key)
        if not isinstance(val, int):
            return None
        if val == 1:
            await self.execute("EXPIRE", key, int(ttl_seconds))
        return val

    async def lpush(self, queue_key: str, value: str) -> Optional[int]:
        res = await self.execute("LPUSH", queue_key, value)
        return int(res) if isinstance(res, int) else None

    async def brpop(self, queue_key: str, timeout_seconds: int = 5) -> Optional[Tuple[str, str]]:
        res = await self.execute(
            "BRPOP",
            queue_key,
            int(timeout_seconds),
            read_timeout=float(timeout_seconds) + 3.0,
        )
        if isinstance(res, list) and len(res) == 2:
            return str(res[0]), str(res[1])
        return None

    async def scan_keys(self, pattern: str, max_keys: int = 100) -> List[str]:
        keys: List[str] = []
        cursor = "0"
        for _ in range(10):
            scan_res = await self.execute("SCAN", cursor, "MATCH", pattern, "COUNT", 50)
            if not scan_res or not isinstance(scan_res, list) or len(scan_res) < 2:
                break
            cursor = str(scan_res[0])
            batch = scan_res[1]
            if isinstance(batch, list):
                keys.extend(k for k in batch if isinstance(k, str))
            if cursor == "0" or len(keys) >= max_keys:
                break
        return keys[:max_keys]

    async def delete_by_pattern(self, pattern: str, max_keys: int = 200) -> int:
        keys = await self.scan_keys(pattern, max_keys=max_keys)
        if not keys:
            return 0
        return await self.delete(*keys)


redis_client = AsyncRedisClient()
