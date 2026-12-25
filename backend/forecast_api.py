from datetime import date, timedelta

import pandas as pd
import math
import requests

from aqi_calculator import calculate_aqi

AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"


def _safe_float(value):
    try:
        number = float(value)
        return number if math.isfinite(number) and number >= 0 else None
    except (TypeError, ValueError):
        return None


def fetch_historical_data(lat, lon, days_back=30):
    """Fetch daily air-quality history for a location."""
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
            for index, value in enumerate(values[:len(time_values)]):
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
        df = df.reindex(columns=["date", *pollutant_cols]).dropna(subset=pollutant_cols, how="all")
        if df.empty:
            return {"error": "No usable air-quality history was returned for this location."}
        df = df.groupby("date", as_index=False)[pollutant_cols].mean().sort_values("date")
        for col in ["co"]:
            if col in df.columns:
                df[col] = df[col].apply(lambda v: None if pd.isna(v) else v / 1000.0)

        # Only lagged AQI is used from history. Historical weather is
        # unnecessary and the archive can lag several days behind.
        df["aqi"] = df.apply(
            lambda row: calculate_aqi(row.dropna().to_dict())["aqi"], axis=1
        )
        return df.sort_values("date").reset_index(drop=True)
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
                "wind_speed_unit": "ms",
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
        if df.isna().any().any():
            return {"error": "Incomplete forecast weather data."}
        return df.sort_values("date").reset_index(drop=True)
    except requests.RequestException as exc:
        return {"error": f"Network error while fetching forecast data: {exc}"}
    except ValueError:
        return {"error": "Forecast response was invalid JSON."}


def build_forecast_features(history, row):
    """Use only days strictly before the target date, in training order."""
    aqi = history["aqi"].tail(7).tolist()
    return pd.DataFrame([{
        **{f"aqi_lag_{n}": aqi[-min(n, len(aqi))] for n in (1, 2, 3, 7)},
        "rolling_7d_avg": sum(aqi) / len(aqi),
        "temperature": (row["temperature_max"] + row["temperature_min"]) / 2,
        "humidity": row["humidity"],
        "wind_speed": row["wind_speed"],
        "precipitation": row["precipitation"],
    }])
