import pytest

from flight_weather_lakehouse import streaming
from flight_weather_lakehouse.cache import cached
from flight_weather_lakehouse.config import Settings
from flight_weather_lakehouse.streaming import envelope, publish_once


def test_event_id_stable_for_equivalent_payloads():
    first = envelope("source", "entity", {"a": 1, "b": 2})
    second = envelope("source", "entity", {"b": 2, "a": 1})
    assert first["event_id"] == second["event_id"]
    assert first["payload"] == second["payload"]


def test_cache_disabled_calls_warehouse():
    assert cached(None, 60, "key", lambda: [{"airport": "KORD"}]) == [{"airport": "KORD"}]


def test_cache_failure_falls_back():
    assert cached("redis://127.0.0.1:1", 1, "key", lambda: [42]) == [42]


@pytest.mark.asyncio
async def test_publisher_reports_delivery_failure(monkeypatch):
    async def flights(_self):
        return {"states": []}

    async def weather(_self, airport):
        return {"airport": airport.icao}

    class Producer:
        def produce(self, topic, key, value, callback):
            callback("broker rejected message", None)

        def poll(self, _timeout):
            pass

        def flush(self, _timeout):
            return 0

    monkeypatch.setattr(streaming.OpenSkyClient, "fetch_states", flights)
    monkeypatch.setattr(streaming.OpenMeteoClient, "fetch_current", weather)
    with pytest.raises(RuntimeError, match="delivery incomplete"):
        await publish_once(Settings(), Producer())
