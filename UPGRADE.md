# Streaming and operations upgrade

This upgrade adds optional components to the existing local pipeline. Nothing is deployed to a cloud account automatically.

## Kafka-compatible streaming

The producer publishes original source payloads in envelopes with a stable content hash to `flight-events` and `weather-events`. The independent consumer writes them to the configured local or S3 lake and commits offsets after successful writes. Redpanda in the Compose file implements the Kafka protocol; Apache Kafka can be substituted.

```bash
pip install -e '.[streaming]'
docker compose -f docker-compose.streaming.yml up -d --build
KAFKA_BOOTSTRAP_SERVERS=localhost:19092 flight-weather publish
flight-weather load
```

Allow the consumer time to land events before running `load`; inspect the consumer logs with `docker compose -f docker-compose.streaming.yml logs consumer`. The broker may take a little time to start. For cloud storage, configure the consumer with the same S3 settings and credentials as the loader.

Delivery is **at least once**. If the consumer crashes after writing a lake object but before committing its offset, it can write another object on restart. The existing object ledger only deduplicates the same object key, not duplicate event payloads. Treat the event ID as the deduplication key downstream; stronger end-to-end exactly-once semantics require deterministic object keys or a transactional sink. Do not run multiple DuckDB writer processes simultaneously: DuckDB is a local development backend.

## Spark

`spark/stream.py` reads both Kafka topics, parses envelopes, validates IDs and event timestamps, deduplicates within a one-hour watermark, and writes checkpointed Parquet. For Spark 3.5.3 with Scala 2.12:

```bash
spark-submit --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.3 spark/stream.py
```

Set `KAFKA_BOOTSTRAP_SERVERS=localhost:19092` for the Compose broker. Override `SPARK_OUTPUT_PATH` and `SPARK_CHECKPOINT_PATH` for durable paths; S3 needs an appropriate Hadoop/S3 connector and credentials. This job retains the source payload as JSON. Airport proximity joins and weather exposure window aggregations are future work, not yet implemented in Spark.

## Airflow

`airflow/dags/flight_weather.py` defines a 15-minute batch DAG: collect directly to the lake, load, and run `dbt build` including tests. It intentionally does not assume a Kafka consumer has finished by the time publishing returns. Run it on an Airflow installation whose worker has this project and dbt installed and a checkout at `/opt/flight-weather`. The DAG currently polls live sources; it does not reconstruct historical observations or perform model retraining.

## Redis and monitoring

Set `REDIS_URL=redis://localhost:6379/0` to enable 60-second caching for weather and impact endpoints. Redis failures fall back to the warehouse. Install `.[streaming]` to expose Prometheus metrics at `/metrics`, including API request count, status, and latency. For local Prometheus and Grafana, set `GRAFANA_PASSWORD` and run `docker compose -f monitoring/docker-compose.yml up -d`; add `http://prometheus:9090` as a Grafana data source. Kafka ingestion metrics and prebuilt dashboards are not yet included.

## MLflow

The existing OpenSky feed has no flight arrival labels, so it cannot train a delay predictor. Supply a historical CSV with `flight_date`, `temperature_c`, `precipitation_mm`, `wind_speed_kph`, `scheduled_hour`, and `arrival_delay_minutes`. Use only weather known before the scheduled flight to avoid leakage.

```bash
pip install -e '.[ml]'
mlflow server --host 127.0.0.1 --port 5001
python ml/train.py path/to/labeled_flights.csv
```

The script splits by date, fits a random forest, and tracks MAE, RMSE, parameters, and a model artifact. There is no included dataset, trained model, production registry, or serving integration.

## ECS and remaining work

`infra/ecs` is an opt-in Fargate service template requiring existing VPC subnets, security groups, IAM roles, a published container image, and an external BigQuery identity. Build an image with the BigQuery extra installed; configure GCP workload identity federation and provide its credential configuration to the task. Private subnets need outbound access and a load balancer or other network path for users. No cloud resources have been applied or validated. The existing Dockerfile does not include BigQuery dependencies by default.

Apache Iceberg tables, Kubernetes manifests, Spark flight/weather joins, automated backfills, and ML model retraining remain future enhancements. Do not claim deployment, throughput, latency, or predictive accuracy without measuring them.
