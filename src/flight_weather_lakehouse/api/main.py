import time
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Annotated, Any

from fastapi import FastAPI, Query, Request, Response
from pydantic import BaseModel

from ..cache import cached
from ..config import get_settings
from ..warehouse import build_warehouse


def warehouse():
    settings = get_settings()
    return build_warehouse(settings.warehouse_provider, settings.duckdb_path, settings.bigquery_project, settings.bigquery_dataset)


@asynccontextmanager
async def lifespan(_: FastAPI):
    warehouse().initialize()
    yield


app = FastAPI(
    title="Flight & Weather Lakehouse API",
    version="0.1.0",
    description="Read-only analytics API over the processed flight/weather warehouse.",
    lifespan=lifespan,
)

try:
    from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest
except ImportError:
    pass
else:
    requests_total = Counter("flight_weather_http_requests_total", "HTTP requests", ["method", "route", "status"])
    request_seconds = Histogram("flight_weather_http_request_seconds", "Request latency", ["method", "route"])

    @app.middleware("http")
    async def metrics_middleware(request: Request, call_next):
        start = time.perf_counter()
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
            return response
        finally:
            route = request.scope.get("route")
            path = getattr(route, "path", "unmatched")
            requests_total.labels(request.method, path, str(status)).inc()
            request_seconds.labels(request.method, path).observe(time.perf_counter() - start)

    @app.get("/metrics", include_in_schema=False)
    def metrics():
        return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)


class Health(BaseModel):
    status: str
    timestamp: datetime
    warehouse_provider: str


@app.get("/v1/health", response_model=Health, tags=["Operations"])
def health() -> Health:
    settings = get_settings()
    return Health(status="ok", timestamp=datetime.now().astimezone(), warehouse_provider=settings.warehouse_provider)


@app.get("/v1/flights/recent", tags=["Flights"])
def recent_flights(limit: Annotated[int, Query(ge=1, le=500)] = 100) -> list[dict[str, Any]]:
    return warehouse().recent_flights(limit)


@app.get("/v1/weather/latest", tags=["Weather"])
def latest_weather(airport: Annotated[str | None, Query(min_length=4, max_length=4)] = None) -> list[dict[str, Any]]:
    airport = airport.upper() if airport else None
    settings = get_settings()
    return cached(settings.redis_url, settings.cache_ttl_seconds, f"weather:{airport or 'all'}",
                  lambda: warehouse().latest_weather(airport))


@app.get("/v1/analytics/weather-impact", tags=["Analytics"])
def weather_impact(hours: Annotated[int, Query(ge=1, le=720)] = 24) -> list[dict[str, Any]]:
    settings = get_settings()
    return cached(settings.redis_url, settings.cache_ttl_seconds, f"impact:{hours}",
                  lambda: warehouse().weather_impact(hours))

