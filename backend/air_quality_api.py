import math
import requests

AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/reverse"


def _safe_float(value):
    try:
        number = float(value)
        return number if math.isfinite(number) and number >= 0 else None
    except (TypeError, ValueError):
        return None


def fetch_live_pollutants(lat, lon):
    """Fetch current air-quality pollutant concentrations for a latitude/longitude."""
    try:
        response = requests.get(
            AIR_QUALITY_URL,
            params={
                "latitude": lat,
                "longitude": lon,
                "current": "pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide,ozone,ammonia",
            },
            timeout=15,
        )
        if response.status_code != 200:
            return {"error": f"Air-quality API returned HTTP {response.status_code}."}

        payload = response.json()
        current = payload.get("current") or {}
        if not current:
            return {"error": "No air-quality data is available for this location."}

        pollutants = {
            "pm25": _safe_float(current.get("pm2_5")),
            "pm10": _safe_float(current.get("pm10")),
            "no2": _safe_float(current.get("nitrogen_dioxide")),
            "so2": _safe_float(current.get("sulphur_dioxide")),
            "co": None,
            "o3": _safe_float(current.get("ozone")),
            "nh3": _safe_float(current.get("ammonia")),
        }

        co_value = _safe_float(current.get("carbon_monoxide"))
        if co_value is not None:
            pollutants["co"] = co_value / 1000.0

        if all(value is None for value in pollutants.values()):
            return {"error": "No pollutant readings were returned for this location."}

        return {"pollutants": pollutants}
    except requests.RequestException as exc:
        return {"error": f"Network error while fetching live air-quality data: {exc}"}
    except ValueError:
        return {"error": "The air-quality API returned invalid JSON."}


def geocode_location(query):
    """Search for places by name using Open-Meteo geocoding."""
    try:
        response = requests.get(
            GEOCODING_URL,
            params={"name": query, "count": 8, "language": "en"},
            timeout=15,
        )
        if response.status_code != 200:
            return {"error": f"Geocoding API returned HTTP {response.status_code}."}

        data = response.json() or {}
        results = data.get("results") or []
        formatted = []
        for item in results:
            name = item.get("name") or "Unknown location"
            admin1 = item.get("admin1") or ""
            country = item.get("country") or ""
            latitude = item.get("latitude")
            longitude = item.get("longitude")
            if latitude is None or longitude is None:
                continue
            formatted.append({
                "name": name,
                "admin1": admin1,
                "country": country,
                "latitude": float(latitude),
                "longitude": float(longitude),
            })
        return formatted
    except requests.RequestException as exc:
        return {"error": f"Geocoding request failed: {exc}"}
    except ValueError:
        return {"error": "Geocoding response was not valid JSON."}


def reverse_geocode(lat, lon):
    """Use Nominatim reverse geocoding to get a friendly place label."""
    try:
        response = requests.get(
            NOMINATIM_URL,
            params={"lat": lat, "lon": lon, "format": "json"},
            headers={"User-Agent": "AQIGuardian/1.0"},
            timeout=15,
        )
        if response.status_code != 200:
            return f"{lat}, {lon}"

        payload = response.json() or {}
        display = payload.get("display_name")
        if display:
            return display
        return f"{lat}, {lon}"
    except requests.RequestException:
        return f"{lat}, {lon}"
    except ValueError:
        return f"{lat}, {lon}"
