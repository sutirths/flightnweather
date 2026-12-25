"""Publish source payloads as Kafka events and durably land consumed events."""
import asyncio
import hashlib
import json
import logging
from datetime import UTC, datetime
from typing import Any

from .clients import OpenMeteoClient, OpenSkyClient
from .domain import AIRPORTS

log = logging.getLogger(__name__)


def envelope(source: str, entity: str, payload: dict[str, Any]) -> dict[str, Any]:
    serialized = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return {"event_id": hashlib.sha256(f"{source}:{entity}:{serialized}".encode()).hexdigest(),
            "source": source, "entity": entity, "collected_at": datetime.now(UTC).isoformat(),
            "payload": payload}


async def publish_once(settings, producer) -> int:
    flights = await OpenSkyClient(settings).fetch_states()
    results = await asyncio.gather(
        *(OpenMeteoClient(settings).fetch_current(airport) for airport in AIRPORTS),
        return_exceptions=True,
    )
    events = [("flight-events", envelope("opensky", "flight_states", flights))]
    for result in results:
        if isinstance(result, Exception):
            log.warning("weather fetch failed: %s", result)
        else:
            events.append(("weather-events", envelope("open_meteo", "weather_observation", result)))
    failures = []

    def delivered(error, _message):
        if error:
            failures.append(str(error))

    for topic, event in events:
        producer.produce(topic, key=event["event_id"].encode(),
                         value=json.dumps(event).encode(), callback=delivered)
        producer.poll(0)
    pending = producer.flush(30)
    if pending or failures:
        raise RuntimeError(f"Kafka delivery incomplete: pending={pending}, errors={failures}")
    return len(events)


def consume_forever(settings, lake):
    from confluent_kafka import Consumer

    consumer = Consumer({"bootstrap.servers": settings.kafka_bootstrap_servers,
                         "group.id": "lake-writer-v1", "auto.offset.reset": "earliest",
                         "enable.auto.commit": False})
    consumer.subscribe(["flight-events", "weather-events"])
    try:
        while True:
            msg = consumer.poll(1)
            if msg is None:
                continue
            if msg.error():
                raise RuntimeError(str(msg.error()))
            event = json.loads(msg.value())
            lake.put(event["source"], event["entity"], event["payload"],
                     datetime.fromisoformat(event["collected_at"]))
            consumer.commit(message=msg, asynchronous=False)
    finally:
        consumer.close()
