import json
import time

import joblib
import numpy as np
import pandas as pd

from lightgbm import LGBMRegressor
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.model_selection import train_test_split

FEATURES = [
    "aqi_lag_1",
    "aqi_lag_2",
    "aqi_lag_3",
    "aqi_lag_7",
    "rolling_7d_avg",
    "temperature",
    "humidity",
    "wind_speed",
    "precipitation",
]


def accuracy_within_tolerance(y_true, y_pred, tolerance=15):
    return float(np.mean(np.abs(np.array(y_true) - np.array(y_pred)) <= tolerance) * 100)


def generate_forecast_dataset(days=540):
    """Create a synthetic daily AQI and weather time series with realistic autocorrelation."""
    np.random.seed(42)
    dates = pd.date_range("2023-01-01", periods=days, freq="D")
    weather = pd.DataFrame({
        "date": dates,
        "temperature": 28 + 8 * np.sin(np.linspace(0, 2 * np.pi, days) + 0.5) + np.random.normal(0, 2.0, days),
        "humidity": 62 + 16 * np.sin(np.linspace(0, 2 * np.pi, days) + 1.7) + np.random.normal(0, 5.0, days),
        "wind_speed": np.random.gamma(2.4, 1.8, days),
        "precipitation": np.random.gamma(3.0, 1.2, days),
    })
    weather["temperature"] = weather["temperature"].clip(10, 42)
    weather["humidity"] = weather["humidity"].clip(25, 99)
    weather["wind_speed"] = weather["wind_speed"].clip(0.3, 25)
    weather["precipitation"] = weather["precipitation"].clip(0, 25)

    aqi = np.zeros(days)
    aqi[0] = 95
    for i in range(1, days):
        seasonal = 18 * np.sin((i / 30.0) + 0.8)
        temp_signal = 1.4 * (weather.loc[i, "temperature"] - 28)
        humidity_signal = 0.8 * (weather.loc[i, "humidity"] - 62) / 10
        wind_signal = -1.2 * weather.loc[i, "wind_speed"]
        precip_signal = 1.6 * weather.loc[i, "precipitation"]
        autoregressive = 0.62 * aqi[i - 1]
        noise = np.random.normal(0, 12)
        aqi[i] = max(20, autoregressive + seasonal + temp_signal + humidity_signal + wind_signal + precip_signal + noise)

    df = pd.DataFrame({"date": dates, "aqi": aqi})
    df = df.merge(weather, on="date")
    df["aqi_lag_1"] = df["aqi"].shift(1)
    df["aqi_lag_2"] = df["aqi"].shift(2)
    df["aqi_lag_3"] = df["aqi"].shift(3)
    df["aqi_lag_7"] = df["aqi"].shift(7)
    df["rolling_7d_avg"] = df["aqi"].shift(1).rolling(window=7, min_periods=1).mean()

    # Lags already end yesterday. Predict the day described by this weather.
    df = df.dropna().copy()
    df["target_aqi"] = df["aqi"]
    df = df.dropna().copy()
    for col in ["aqi_lag_1", "aqi_lag_2", "aqi_lag_3", "aqi_lag_7", "rolling_7d_avg", "temperature", "humidity", "wind_speed", "precipitation"]:
        df[col] = pd.to_numeric(df[col], errors="coerce")
    df = df.dropna().reset_index(drop=True)
    return df


def main():
    df = generate_forecast_dataset()
    X = df[FEATURES]
    y = df["target_aqi"]
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, shuffle=False)

    model = LGBMRegressor(
        n_estimators=400,
        learning_rate=0.05,
        num_leaves=31,
        random_state=42,
        verbose=-1, n_jobs=2,
    )
    model.fit(X_train, y_train)
    preds = model.predict(X_test)

    acc = accuracy_within_tolerance(y_test, preds)
    r2 = r2_score(y_test, preds)
    mae = mean_absolute_error(y_test, preds)

    print(f"Forecast model | acc(+/-15 AQI): {acc:6.2f}% | R2: {r2:.4f} | MAE: {mae:.2f}")
    joblib.dump(model, "forecast_model.joblib", compress=3)
    with open("forecast_model_metrics.json", "w") as f:
        json.dump({"accuracy_pct": round(acc, 2), "r2": round(r2, 4), "mae": round(mae, 2)}, f, indent=2)
    print("Saved: forecast_model.joblib and forecast_model_metrics.json")


if __name__ == "__main__":
    main()
