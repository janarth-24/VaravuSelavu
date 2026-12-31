from collections import OrderedDict
import time
from typing import Any, Optional

# Bounded in-memory LRU + TTL cache (works with zero external dependencies;
# can be swapped to Redis in multi-node clusters via REDIS_URL).
_MAX_ENTRIES = 10_000
_cache: OrderedDict[str, tuple[float, Any]] = OrderedDict()


def cache_get(key: str) -> Optional[Any]:
    item = _cache.get(key)
    if not item:
        return None
    expires_at, val = item
    if time.monotonic() > expires_at:
        _cache.pop(key, None)
        return None
    _cache.move_to_end(key)
    return val


def cache_set(key: str, value: Any, ttl_seconds: int = 30) -> None:
    if key in _cache:
        _cache.move_to_end(key)
    _cache[key] = (time.monotonic() + ttl_seconds, value)
    while len(_cache) > _MAX_ENTRIES:
        _cache.popitem(last=False)


def cache_invalidate_prefix(prefix: str) -> None:
    for k in [k for k in _cache if k.startswith(prefix)]:
        _cache.pop(k, None)
