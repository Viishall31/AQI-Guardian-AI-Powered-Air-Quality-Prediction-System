from datetime import date, timedelta

import pandas as pd
import requests

from aqi_calculator import calculate_aqi

AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"


def _safe_float(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def fetch_historical_data(lat, lon, days_back=30):
    """Fetch daily air-quality and weather history for a location."""
    end_date = date.today().strftime("%Y-%m-%d")
    start_date = (date.today() - timedelta(days=days_back)).strftime("%Y-%m-%d")

    try:
        air_quality = requests.get(
            AIR_QUALITY_URL,
            params={
                "latitude": lat,
                "longitude": lon,
                "start_date": start_date,
                "end_date": end_date,
                "hourly": "pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide,ozone,ammonia",
                "timezone": "auto",
            },
            timeout=20,
        )
        if air_quality.status_code != 200:
            return {"error": f"Air-quality history API returned HTTP {air_quality.status_code}."}

        air_data = air_quality.json() or {}
        hourly = air_data.get("hourly") or {}
        time_values = hourly.get("time") or []
        if not time_values:
            return {"error": "No historical air-quality data is available for this location."}

        pollutant_keys = {
            "pm2_5": "pm25",
            "pm10": "pm10",
            "nitrogen_dioxide": "no2",
            "sulphur_dioxide": "so2",
            "carbon_monoxide": "co",
            "ozone": "o3",
            "ammonia": "nh3",
        }

        records = []
        for key, col in pollutant_keys.items():
            values = hourly.get(key)
            if values is None:
                continue
            for index, value in enumerate(values):
                if index >= len(records):
                    records.append({"date": pd.to_datetime(time_values[index]).date().isoformat()})
                record = records[index]
                record[col] = _safe_float(value)

        if not records:
            return {"error": "No usable air-quality history was returned for this location."}

        df = pd.DataFrame(records)
        if "date" not in df.columns:
            return {"error": "Historical AQI data is missing timestamps."}
        df["date"] = pd.to_datetime(df["date"])
        pollutant_cols = ["pm25", "pm10", "no2", "so2", "co", "o3", "nh3"]
        for col in pollutant_cols:
            if col in df.columns:
                df[col] = pd.to_numeric(df[col], errors="coerce")
        df = df.groupby("date", as_index=False)[pollutant_cols].mean().sort_values("date")
        for col in ["co"]:
            if col in df.columns:
                df[col] = df[col].apply(lambda v: None if pd.isna(v) else v / 1000.0)

        weather = requests.get(
            ARCHIVE_URL,
            params={
                "latitude": lat,
                "longitude": lon,
                "start_date": start_date,
                "end_date": end_date,
                "daily": "temperature_2m_mean,relative_humidity_2m_mean,wind_speed_10m_mean",
                "timezone": "auto",
            },
            timeout=20,
        )
        if weather.status_code != 200:
            return {"error": f"Weather history API returned HTTP {weather.status_code}."}

        weather_json = weather.json() or {}
        daily = weather_json.get("daily") or {}
        weather_df = pd.DataFrame({
            "date": pd.to_datetime(daily.get("time", [])),
            "temperature": daily.get("temperature_2m_mean", []),
            "humidity": daily.get("relative_humidity_2m_mean", []),
            "wind_speed": daily.get("wind_speed_10m_mean", []),
        })
        if weather_df.empty:
            return {"error": "No historical weather data is available for this location."}
        weather_df["date"] = pd.to_datetime(weather_df["date"])

        merged = df.merge(weather_df, on="date", how="inner")
        if merged.empty:
            return {"error": "No overlapping historical AQI and weather data was found for this location."}

        merged["aqi"] = merged.apply(
            lambda row: calculate_aqi({
                "pm25": row.get("pm25"),
                "pm10": row.get("pm10"),
                "no2": row.get("no2"),
                "so2": row.get("so2"),
                "co": row.get("co"),
                "o3": row.get("o3"),
                "nh3": row.get("nh3"),
            })["aqi"],
            axis=1,
        )
        return merged.sort_values("date").reset_index(drop=True)
    except requests.RequestException as exc:
        return {"error": f"Network error while fetching historical data: {exc}"}
    except ValueError:
        return {"error": "Historical AQI response was invalid JSON."}


def fetch_weather_forecast(lat, lon, days_ahead=5):
    """Fetch the next N days of weather forecast for a location."""
    try:
        response = requests.get(
            FORECAST_URL,
            params={
                "latitude": lat,
                "longitude": lon,
                "daily": "temperature_2m_max,temperature_2m_min,relative_humidity_2m_mean,wind_speed_10m_max,precipitation_sum",
                "forecast_days": days_ahead,
                "timezone": "auto",
            },
            timeout=20,
        )
        if response.status_code != 200:
            return {"error": f"Forecast API returned HTTP {response.status_code}."}

        payload = response.json() or {}
        daily = payload.get("daily") or {}
        if not daily.get("time"):
            return {"error": "No forecast weather data is available for this location."}

        df = pd.DataFrame({
            "date": pd.to_datetime(daily.get("time", [])),
            "temperature_max": daily.get("temperature_2m_max", []),
            "temperature_min": daily.get("temperature_2m_min", []),
            "humidity": daily.get("relative_humidity_2m_mean", []),
            "wind_speed": daily.get("wind_speed_10m_max", []),
            "precipitation": daily.get("precipitation_sum", []),
        })
        return df.sort_values("date").reset_index(drop=True)
    except requests.RequestException as exc:
        return {"error": f"Network error while fetching forecast data: {exc}"}
    except ValueError:
        return {"error": "Forecast response was invalid JSON."}


def build_forecast_features(historical_df, weather_forecast_df):
    """Build lag and rolling AQI features for the upcoming weather forecast days."""
    if historical_df is None or weather_forecast_df is None:
        return []

    history = historical_df.copy().sort_values("date").reset_index(drop=True)
    if history.empty:
        return []

    history["aqi_lag_1"] = history["aqi"].shift(1)
    history["aqi_lag_2"] = history["aqi"].shift(2)
    history["aqi_lag_3"] = history["aqi"].shift(3)
    history["aqi_lag_7"] = history["aqi"].shift(7)
    history["rolling_7d_avg"] = history["aqi"].shift(1).rolling(window=7, min_periods=1).mean()

    forecast_rows = []
    last_row = history.iloc[-1]
    for _, row in weather_forecast_df.iterrows():
        feature_row = {
            "date": row["date"],
            "aqi_lag_1": last_row["aqi"],
            "aqi_lag_2": history["aqi"].iloc[-2] if len(history) >= 2 else last_row["aqi"],
            "aqi_lag_3": history["aqi"].iloc[-3] if len(history) >= 3 else last_row["aqi"],
            "aqi_lag_7": history["aqi"].iloc[-7] if len(history) >= 7 else last_row["aqi"],
            "rolling_7d_avg": history["aqi"].tail(7).mean() if len(history) >= 1 else last_row["aqi"],
            "temperature": row.get("temperature_max", row.get("temperature_min", 0)),
            "humidity": row.get("humidity", 0),
            "wind_speed": row.get("wind_speed", 0),
            "precipitation": row.get("precipitation", 0),
        }
        forecast_rows.append(feature_row)
        last_row = pd.Series({
            "aqi": max(0, float(feature_row["aqi_lag_1"])),
        })

    return pd.DataFrame(forecast_rows)
