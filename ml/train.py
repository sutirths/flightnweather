"""Train only on user-provided historical flight legs with actual delay labels."""
import argparse

import mlflow
import mlflow.sklearn
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, root_mean_squared_error
from sklearn.pipeline import make_pipeline

FEATURES = ["temperature_c", "precipitation_mm", "wind_speed_kph", "scheduled_hour"]
TARGET = "arrival_delay_minutes"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("csv", help="CSV with flight_date, weather features and actual arrival_delay_minutes")
    parser.add_argument("--tracking-uri", default="http://localhost:5001")
    args = parser.parse_args()
    data = pd.read_csv(args.csv, parse_dates=["flight_date"]).dropna(subset=["flight_date", TARGET])
    data = data.sort_values("flight_date")
    dates = sorted(data.flight_date.dt.date.unique())
    if len(dates) < 5:
        raise ValueError("At least five distinct flight dates are required for a temporal split")
    cutoff = dates[int(len(dates) * 0.8)]
    train = data[data.flight_date.dt.date < cutoff]
    test = data[data.flight_date.dt.date >= cutoff]
    model = make_pipeline(SimpleImputer(strategy="median"), RandomForestRegressor(n_estimators=100, random_state=42, n_jobs=-1))
    mlflow.set_tracking_uri(args.tracking_uri)
    mlflow.set_experiment("flight-delay")
    with mlflow.start_run():
        model.fit(train[FEATURES], train[TARGET])
        predictions = model.predict(test[FEATURES])
        mlflow.log_params({"model": "random_forest", "trees": 100, "split_date": str(cutoff), "features": ",".join(FEATURES)})
        mlflow.log_metrics({"mae_minutes": mean_absolute_error(test[TARGET], predictions),
                            "rmse_minutes": root_mean_squared_error(test[TARGET], predictions),
                            "train_rows": len(train), "test_rows": len(test)})
        mlflow.sklearn.log_model(model, "model")


if __name__ == "__main__":
    main()
