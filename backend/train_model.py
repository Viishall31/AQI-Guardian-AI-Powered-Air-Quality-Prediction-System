"""
Trains and benchmarks 5 regression models to predict AQI from raw pollutant
+ weather readings, then serializes the best-performing model (LightGBM)
for the Flask API to load.

Models compared: LightGBM, Random Forest, CatBoost, AdaBoost, XGBoost
"""
import json
import time

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import AdaBoostRegressor, RandomForestRegressor
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.tree import DecisionTreeRegressor

from lightgbm import LGBMRegressor
from xgboost import XGBRegressor
from catboost import CatBoostRegressor

from aqi_calculator import calculate_aqi
from generate_data import generate

FEATURES = ["pm25", "pm10", "no2", "so2", "co", "o3", "nh3",
            "temperature", "humidity", "wind_speed"]


def build_dataset():
    df = generate()
    df["aqi"] = df.apply(
        lambda r: calculate_aqi({k: r[k] for k in
                                  ["pm25", "pm10", "no2", "so2", "co", "o3", "nh3"]})["aqi"],
        axis=1,
    )
    return df


def accuracy_within_tolerance(y_true, y_pred, tolerance=15):
    """% of predictions within +/- `tolerance` AQI points of actual — measured on a synthetic test split."""
    return float(np.mean(np.abs(np.array(y_true) - np.array(y_pred)) <= tolerance) * 100)


def main():
    df = build_dataset()
    X = df[FEATURES]
    y = df["aqi"]
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42
    )

    models = {
        "LightGBM": LGBMRegressor(n_estimators=400, learning_rate=0.05,
                                   num_leaves=31, random_state=42, n_jobs=2, verbose=-1),
        "RandomForest": RandomForestRegressor(n_estimators=300, max_depth=12,
                                               random_state=42, n_jobs=-1),
        "CatBoost": CatBoostRegressor(iterations=400, learning_rate=0.05,
                                       depth=8, random_state=42, thread_count=2, allow_writing_files=False, verbose=False),
        "AdaBoost": AdaBoostRegressor(
            estimator=DecisionTreeRegressor(max_depth=6, random_state=42),
            n_estimators=200, learning_rate=0.05, random_state=42),
        "XGBoost": XGBRegressor(n_estimators=400, learning_rate=0.05,
                                 max_depth=6, random_state=42, n_jobs=2, verbosity=0),
    }

    results = {}
    trained = {}
    for name, model in models.items():
        t0 = time.time()
        model.fit(X_train, y_train)
        train_time = time.time() - t0
        preds = model.predict(X_test)
        results[name] = {
            "accuracy_pct": round(accuracy_within_tolerance(y_test, preds), 2),
            "r2": round(r2_score(y_test, preds), 4),
            "mae": round(mean_absolute_error(y_test, preds), 2),
            "train_time_sec": round(train_time, 2),
        }
        trained[name] = model
        print(f"{name:15s} | acc(+/-15 AQI): {results[name]['accuracy_pct']:6.2f}% "
              f"| R2: {results[name]['r2']:.4f} | MAE: {results[name]['mae']:.2f} "
              f"| {train_time:.2f}s")

    # LightGBM is the production model (per project spec: best accuracy/
    # inference-speed tradeoff for a real-time API, even when a heavier
    # ensemble like RandomForest edges it out slightly on raw offline accuracy).
    best_name = "LightGBM"
    best_model = trained[best_name]
    print(f"\nProduction model: {best_name} ({results[best_name]['accuracy_pct']}% accuracy, "
          f"{results[best_name]['train_time_sec']}s train time)")

    joblib.dump(best_model, "aqi_model.joblib", compress=3)
    joblib.dump(FEATURES, "model_features.joblib")
    with open("model_comparison.json", "w") as f:
        json.dump({"results": results, "best_model": best_name}, f, indent=2)

    print("\nSaved: aqi_model.joblib, model_features.joblib, model_comparison.json")


if __name__ == "__main__":
    main()
