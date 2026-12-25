# Flight & Weather Data Lakehouse

For the optional Kafka, Spark, Airflow, Redis, MLflow, Prometheus/Grafana and ECS additions, including setup and current limitations, see [UPGRADE.md](UPGRADE.md).

A portfolio-ready, production-shaped data pipeline that correlates near-real-time OpenSky flight state vectors with Open-Meteo model-based weather. It follows the same lake → warehouse → transformation → serving pattern used in travel and logistics data platforms.

```text
OpenSky + Open-Meteo → immutable JSON lake (local/S3) → DuckDB/BigQuery raw tables
     → dbt staging + marts → FastAPI analytics endpoints
```

## Interactive live explorer

**Open the project:** <https://sutirthsamudrala.vercel.app/flight-weather/>

A responsive graphite/red dashboard with a clickable aircraft radar, five airport
views (DFW, JFK, ORD, LAX, ATL), searchable aircraft table, a 24-hour forecast
scrubber, weather comparisons, adjustable weather flags, and a JSON export.
The portfolio’s Flight & Weather card links directly to this page.

### Run the web app

Requires Node.js 22+, no npm dependencies or API keys:

```sh
npm run dev
# Open http://127.0.0.1:3000/flight-weather/
npm run check
npm test
```

`dist/flight-weather/` contains the frontend, `lib/flight-weather/` the shared
validation/model and provider adapters, and `api/flight-weather.mjs` the Vercel
handler. `server.mjs` runs both the static page and live API locally. The Python
lakehouse below remains a separate pipeline; the public page does not imply
S3, BigQuery, dbt or FastAPI are deployed behind the explorer.

### Data, freshness and limitations

- **OpenSky Network:** aircraft state vectors within 100 km of the selected
  airport, filtered by position timestamp (within two minutes of the provider
  snapshot). Invalid/missing coordinates and duplicate aircraft IDs are removed.
  Altitude is converted from meters to feet; speed from m/s to knots.
- **Open-Meteo:** model-based current conditions and 24 hourly forecast entries
  at airport coordinates; not station METAR observations. Weather is attributed
  to Open-Meteo under CC BY 4.0. Times display in each airport’s timezone.
- Visible pages poll every five minutes. Server instances cache weather for five
  minutes and aircraft for ten; Vercel can cache a successful response one extra
  minute. Caches are per instance, not a persistent global quota store. Anonymous
  OpenSky access is quota-limited and may temporarily be unavailable.
- Source timestamps are visible. Partial failures retain the independent feed;
  missing aircraft are **unknown**, never zero or synthetic demo records.
- The exposure proxy counts nearby airborne aircraft when airport weather meets
  the adjustable rule (default wind ≥30 km/h, precipitation ≥0.1 mm, or severe
  weather code). It does not establish delays, weather at flight altitude,
  destination airports or operational flight safety. Coverage is incomplete.
- The original Python `bootstrap-demo` is synthetic and is **never used** by the
  public explorer.

Provider documentation: [OpenSky REST API](https://openskynetwork.github.io/opensky-api/rest.html)
and [Open-Meteo Forecast API](https://open-meteo.com/en/docs).

### Publish updates through the portfolio

This repository stores the canonical explorer source. After editing it:

```sh
python3 scripts/sync_portfolio.py ../website
cd ../website
npm run check
npm test
git add dist/flight-weather lib/flight-weather api/flight-weather.mjs tests/flight-weather.test.mjs
git commit -m "Update Flight & Weather explorer"
git push
```

The existing Vercel project deploys the **portfolio** repository. Commit and push
this repository too to preserve the canonical source; pushing here alone does not
update the portfolio. Initial routing and the portfolio project-card link are
already configured. `vercel.json` also supports a separate standalone deployment
if desired, but no additional hosting is required.

---

## What is included

- API clients with retries, timeouts, and typed models
- Immutable, partitioned raw JSON records in local storage or AWS S3
- Idempotent loading into DuckDB locally; an optional BigQuery adapter
- A dbt project that produces cleaned flight/weather tables and a weather-impact mart
- FastAPI health, recent-flight, weather, and analytics endpoints with OpenAPI docs
- Polling scheduler, Docker Compose, tests, linting, and a GitHub Actions workflow

## Quick start

Requires Python 3.11+.

```bash
cp .env.example .env
make install
make run-pipeline        # one collection + load cycle
make dbt-run             # optional: builds analytical dbt models
make api
```

Open `http://localhost:8000/docs`. The default configuration writes to `data/lake` and `data/warehouse/flight_weather.duckdb`, so no cloud account is necessary for a demo. Anonymous OpenSky access is rate limited. The legacy Python client’s username/password support is separate from the anonymous web adapter; modern authenticated OpenSky access requires an OAuth client-credentials integration.

## Commands

```bash
flight-weather ingest             # fetch and save raw flight + weather API responses
flight-weather load               # load every raw object not already loaded
flight-weather pipeline --once    # ingest then load once
flight-weather pipeline           # poll forever at POLL_INTERVAL_SECONDS
flight-weather bootstrap-demo     # deterministic local data for screenshots/demo
```

`bootstrap-demo` is useful when APIs are unavailable or before a portfolio walkthrough. It writes realistic but synthetic records through the same raw-load path.

## Cloud deployment

### AWS data lake

Set `LAKE_PROVIDER=s3`, `AWS_S3_BUCKET`, and `AWS_REGION`; authenticate with standard AWS credentials (profile, environment, IAM role, or workload identity). Raw objects are written as:

```text
raw/source=opensky/entity=flight_states/dt=YYYY-MM-DD/hour=HH/<timestamp>_<uuid>.json
```

Use an IAM role limited to `s3:PutObject`, `s3:GetObject`, and `s3:ListBucket` for that bucket/prefix. Apply S3 lifecycle rules to transition raw data to cheaper storage.

### BigQuery warehouse

Set `WAREHOUSE_PROVIDER=bigquery`, `BIGQUERY_PROJECT`, and `BIGQUERY_DATASET`, install `pip install -e '.[bigquery]'`, then use a service account/workload identity with BigQuery Job User and dataset Editor roles. The loader creates raw tables and uses a stable event ID for duplicate protection. Point dbt at BigQuery by adding a target to `dbt/profiles.yml`.

For production, run `flight-weather pipeline --once` in Cloud Run Jobs, ECS/Fargate, or Kubernetes CronJobs every 5 minutes. Keep API serving separate from the collector; this Compose file does that already.

## Data model

| Layer | Relation | Purpose |
|---|---|---|
| Lake | raw JSON | Replayable source responses, partitioned by source/entity/date/hour |
| Raw | `raw_flight_states`, `raw_weather_observations` | Flattened, idempotently loaded records |
| dbt staging | `stg_flights`, `stg_weather` | Validated, normalized analytics inputs |
| dbt mart | `mart_weather_flight_impact` | Weather-to-flight-state analysis by airport/hour |

OpenSky state vectors report airborne position and velocity, not commercial arrival/departure delay. The mart therefore exposes **adverse-weather flight exposure** rather than claiming true carrier delays. Substitute a schedule/arrival feed (Aviationstack, Cirium, BTS, etc.) to model actual arrival delay.

## API examples

```bash
curl http://localhost:8000/v1/health
curl 'http://localhost:8000/v1/flights/recent?limit=25'
curl 'http://localhost:8000/v1/analytics/weather-impact?hours=24'
curl 'http://localhost:8000/v1/weather/latest?airport=KORD'
```

## Quality and operations

```bash
make test
make lint
docker compose up --build
```

Logs are structured JSON and include a `run_id`. The warehouse keeps a `loaded_objects` ledger, so retries do not duplicate a lake object. Put secrets in your cloud secret manager—never in source control. Monitoring recommendations: alert on stale source timestamps, API failure rate, loader lag, and raw-to-warehouse object-count mismatch.

## Portfolio notes

Before publishing, replace the author name, add a diagram screenshot from this README, and deploy the API to a public URL. Include a short screen recording of `/docs`, S3 object partitions, a dbt lineage graph, and a dashboard built from `mart_weather_flight_impact`.


### Aircraft feed fallback

If OpenSky cannot be reached, the explorer requests a fresh, bounded aircraft
snapshot from [adsb.lol](https://www.adsb.lol/docs/open-data/api). It uses the same
100 km radius and position-age validation and explicitly displays the active
provider. Aircraft snapshots from adsb.lol are attributed to its contributors
under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); that attribution
and license URL are also included in JSON exports. This is another real feed,
not a sample-data fallback. Both providers have quotas and can be unavailable.

### Explorer interaction updates

Airport selections now produce shareable URLs such as `/flight-weather/?airport=KORD`
and support browser back/forward navigation. While another airport loads, the
current airport and its weather remain consistent. Searching filters both the
radar and table; selecting an aircraft preserves keyboard focus. JSON downloads
recalculate the exposure summary using the selected weather thresholds.

Aircraft requests allow five seconds for OpenSky before trying the alternate
feed (ten seconds); snapshots older than twenty minutes or unexpectedly in the
future trigger fallback. Missing weather values remain unknown.
