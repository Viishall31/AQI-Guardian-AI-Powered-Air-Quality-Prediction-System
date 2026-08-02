"""
AQI Guardian — Flask API
Serves LightGBM AQI predictions + the custom breakpoint-based AQI calculation.
"""
import json
import os

import joblib
import pandas as pd
from flask import Flask, jsonify, request
from flask_cors import CORS

from ai_advisor import generate_health_advisory
from air_quality_api import fetch_live_pollutants, geocode_location, reverse_geocode
from aqi_calculator import calculate_aqi
from aqi_chatbot import answer_question
from forecast_api import build_forecast_features, fetch_historical_data, fetch_weather_forecast

app = Flask(__name__)
CORS(app)

MODEL_PATH = "aqi_model.joblib"
FORECAST_MODEL_PATH = "forecast_model.joblib"
FEATURES_PATH = "model_features.joblib"
COMPARISON_PATH = "model_comparison.json"

model = None
forecast_model = None
FEATURES = None
comparison = {}

if os.path.exists(MODEL_PATH):
    model = joblib.load(MODEL_PATH)
    FEATURES = joblib.load(FEATURES_PATH)
if os.path.exists(FORECAST_MODEL_PATH):
    forecast_model = joblib.load(FORECAST_MODEL_PATH)
if os.path.exists(COMPARISON_PATH):
    with open(COMPARISON_PATH) as f:
        comparison = json.load(f)


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "ok", "model_loaded": model is not None})


@app.route("/api/model-info", methods=["GET"])
def model_info():
    """Model comparison results — LightGBM vs RF vs CatBoost vs AdaBoost vs XGBoost."""
    return jsonify(comparison)


def build_prediction_payload(data, data_source="manual"):
    if not data:
        raise ValueError("Request body must include pollutant and weather values.")

    pollutant_readings = {k: data.get(k) for k in
                          ["pm25", "pm10", "no2", "so2", "co", "o3", "nh3"]
                          if data.get(k) is not None}
    if not pollutant_readings:
        raise ValueError("At least one pollutant reading is required.")

    formula_result = calculate_aqi(pollutant_readings)

    ml_prediction = None
    if model is not None:
        row = {}
        for f in FEATURES:
            value = data.get(f)
            if value is None:
                row[f] = 0.0
            else:
                row[f] = float(value)
        X = pd.DataFrame([row])[FEATURES]
        ml_prediction = round(float(model.predict(X)[0]), 1)

    return {
        "ml_predicted_aqi": ml_prediction,
        "formula_aqi": formula_result["aqi"],
        "category": formula_result["category"],
        "color": formula_result["color"],
        "dominant_pollutant": formula_result["dominant_pollutant"],
        "sub_indices": formula_result["sub_indices"],
        "pollutant_readings": {**pollutant_readings},
        "data_source": data_source,
    }


@app.route("/api/predict", methods=["POST"])
def predict():
    """
    Body: { pm25, pm10, no2, so2, co, o3, nh3, temperature, humidity, wind_speed }
    Returns: ML-predicted AQI (LightGBM) + the custom breakpoint-formula AQI
    for comparison, plus category/dominant pollutant.
    """
    data = request.get_json(force=True, silent=True) or {}
    try:
        result = build_prediction_payload(data, data_source="manual")
        return jsonify(result)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:  # pragma: no cover - defensive API guard
        return jsonify({"error": f"Prediction failed: {exc}"}), 500


@app.route("/api/locations/search", methods=["GET"])
def location_search():
    query = (request.args.get("q") or "").strip()
    if not query:
        return jsonify({"error": "Please enter a location to search.", "results": []}), 400

    results = geocode_location(query)
    if isinstance(results, dict) and "error" in results:
        return jsonify({"error": results["error"], "results": []}), 400
    return jsonify(results)


@app.route("/api/locations/predict", methods=["GET"])
def location_predict():
    lat = request.args.get("lat")
    lon = request.args.get("lon")
    if lat is None or lon is None:
        return jsonify({"error": "Latitude and longitude are required."}), 400

    try:
        lat_val = float(lat)
        lon_val = float(lon)
    except ValueError:
        return jsonify({"error": "Latitude and longitude must be valid numbers."}), 400

    live_data = fetch_live_pollutants(lat_val, lon_val)
    if isinstance(live_data, dict) and "error" in live_data:
        return jsonify({"error": live_data["error"]}), 400

    pollutant_values = live_data.get("pollutants") or {}
    if not pollutant_values:
        return jsonify({"error": "No pollutant values were returned for this location."}), 400

    location_name = reverse_geocode(lat_val, lon_val)
    prediction = build_prediction_payload(
        {
            **pollutant_values,
            "temperature": 0,
            "humidity": 0,
            "wind_speed": 0,
        },
        data_source="live",
    )
    prediction["location_name"] = location_name
    prediction["latitude"] = lat_val
    prediction["longitude"] = lon_val
    return jsonify(prediction)


@app.route("/api/forecast", methods=["GET"])
def forecast():
    lat = request.args.get("lat")
    lon = request.args.get("lon")
    days = request.args.get("days", default="5")
    if lat is None or lon is None:
        return jsonify({"error": "Latitude and longitude are required."}), 400
    try:
        lat_val = float(lat)
        lon_val = float(lon)
        days_val = min(max(int(days), 1), 7)
    except ValueError:
        return jsonify({"error": "Latitude, longitude, and days must be valid numbers."}), 400

    if forecast_model is None:
        return jsonify({"error": "Forecast model is not available. Run python train_forecast_model.py first."}), 500

    historical = fetch_historical_data(lat_val, lon_val, days_back=60)
    if isinstance(historical, dict) and "error" in historical:
        return jsonify({"error": historical["error"]}), 400

    weather_forecast = fetch_weather_forecast(lat_val, lon_val, days_ahead=days_val)
    if isinstance(weather_forecast, dict) and "error" in weather_forecast:
        return jsonify({"error": weather_forecast["error"]}), 400

    feature_frame = build_forecast_features(historical, weather_forecast)
    if feature_frame is None or feature_frame.empty:
        return jsonify({"error": "Forecast unavailable for this location. No overlapping AQI and weather history was found."}), 400

    feature_cols = [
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
    feature_frame = feature_frame[feature_cols].copy()
    feature_frame = feature_frame.apply(pd.to_numeric, errors="coerce").fillna(0)

    predictions = forecast_model.predict(feature_frame)
    results = []
    for idx, pred in enumerate(predictions):
        value = max(0.0, float(pred))
        formula_result = calculate_aqi({"pm25": value})
        row = weather_forecast.iloc[idx] if idx < len(weather_forecast) else {}
        date_value = row.get("date") if hasattr(row, "get") else None
        results.append({
            "date": date_value.date().isoformat() if hasattr(date_value, "date") else str(date_value),
            "predicted_aqi": round(value, 1),
            "category": formula_result["category"],
            "color": formula_result["color"],
            "temperature": round(float(row.get("temperature_max", row.get("temperature_min", 0)) or 0), 1),
            "humidity": round(float(row.get("humidity", 0) or 0), 1),
            "wind_speed": round(float(row.get("wind_speed", 0) or 0), 1),
        })

    return jsonify(results)


@app.route("/api/advisory", methods=["POST"])
def advisory():
    """Predict AQI and return both numeric result and Claude-generated health advice."""
    data = request.get_json(force=True, silent=True) or {}
    try:
        prediction = build_prediction_payload(data)
        advisory_payload = generate_health_advisory(
            prediction["formula_aqi"],
            prediction["category"],
            prediction["dominant_pollutant"],
            prediction["sub_indices"],
        )
        response = {**prediction, "advisory": advisory_payload}
        return jsonify(response)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:  # pragma: no cover - defensive API guard
        return jsonify({"error": f"Advisory generation failed: {exc}"}), 500


@app.route("/api/chat", methods=["POST"])
def chat():
    """Return a natural-language answer grounded in historical AQI data."""
    data = request.get_json(force=True, silent=True) or {}
    message = (data.get("message") or data.get("query") or "").strip()
    if not message:
        return jsonify({"reply": "Please send a non-empty message."}), 400

    try:
        return jsonify({"reply": answer_question(message)})
    except Exception as exc:  # pragma: no cover - defensive API guard
        return jsonify({"reply": f"Chat failed: {exc}"}), 500


if __name__ == "__main__":
    app.run(debug=True, port=5000)
