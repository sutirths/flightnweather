"""Optional short-lived Redis cache. Cache outages never block warehouse reads."""
import json
import logging
from datetime import date, datetime

logger = logging.getLogger(__name__)


def cached(url, ttl, key, query):
    if not url:
        return query()
    try:
        import redis
    except ImportError:
        logger.warning("Redis caching requested but redis package is not installed")
        return query()
    try:
        client = redis.Redis.from_url(url, socket_connect_timeout=0.2, socket_timeout=0.2)
        value = client.get(key)
        if value is not None:
            return json.loads(value)
    except (redis.RedisError, ValueError, json.JSONDecodeError) as exc:
        logger.warning("Redis read failed: %s", exc)
        client = None
    result = query()
    if client:
        try:
            client.setex(key, ttl, json.dumps(result, default=_json_default))
        except (redis.RedisError, TypeError, ValueError) as exc:
            logger.warning("Redis write failed: %s", exc)
    return result


def _json_default(value):
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    raise TypeError(f"Cannot serialize {type(value)}")
