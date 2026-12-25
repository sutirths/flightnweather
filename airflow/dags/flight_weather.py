"""Run on an Airflow worker with the project and dbt installed."""
from datetime import datetime, timedelta, timezone

from airflow import DAG
from airflow.operators.bash import BashOperator

with DAG(
    "flight_weather_batch", start_date=datetime(2024, 1, 1, tzinfo=timezone.utc),
    schedule="*/15 * * * *", catchup=False, max_active_runs=1,
    default_args={"retries": 2, "retry_delay": timedelta(minutes=2)},
    tags=["flight-weather"],
) as dag:
    ingest = BashOperator(task_id="ingest_sources", bash_command="flight-weather ingest")
    load = BashOperator(task_id="load_lake", bash_command="flight-weather load")
    transform = BashOperator(task_id="dbt_build", bash_command="cd /opt/flight-weather/dbt && dbt build --profiles-dir .")
    ingest >> load >> transform
