import json
import os
from pathlib import Path

from anthropic import Anthropic
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")


def _fallback_advisory(aqi, category, dominant_pollutant, sub_indices):
    dominant = (dominant_pollutant or "PM2.5").upper()
    summary = (
        f"Air quality is currently {category.lower()} with an AQI of {aqi}, "
        f"driven mainly by {dominant} concentrations."
    )
    health_risk = (
        "Children, older adults, and people with asthma, heart disease, or other "
        "respiratory conditions are most likely to feel the effects at this AQI level."
    )
    recommendations = [
        "Wear a well-fitted mask outdoors if you must be active or commute near traffic-heavy roads.",
        "Reduce outdoor exercise and keep children active indoors during peak pollution hours.",
        "Keep windows closed and ventilate only when air quality improves or use a purifier indoors.",
    ]
    who_comparison = (
        "WHO guidance recommends much lower long-term exposure levels than this, especially "
        "for PM2.5 and PM10; this AQI sits well above healthier everyday benchmark levels."
    )
    return {
        "summary": summary,
        "health_risk": health_risk,
        "recommendations": recommendations,
        "who_comparison": who_comparison,
    }


def generate_health_advisory(aqi, category, dominant_pollutant, sub_indices):
    """Generate a brief, structured health advisory using the Anthropic Claude API."""
    api_key = os.getenv("ANTHROPIC_API_KEY")
    if not api_key:
        return _fallback_advisory(aqi, category, dominant_pollutant, sub_indices)

    try:
        client = Anthropic(api_key=api_key)
        pollutant_breakdown = json.dumps(sub_indices or {}, ensure_ascii=False)
        prompt = (
            "You are a concise AQI health advisor for Indian urban air quality. "
            "Respond with valid JSON only in this structure: "
            "{\n  'summary': '1-2 sentences plain-language explanation', "
            "'health_risk': 'who is most affected', "
            "'recommendations': ['3 short actionable items'], "
            "'who_comparison': 'comparison to WHO safe guideline levels'\n}. "
            f"Current AQI: {aqi}. Category: {category}. Dominant pollutant: {dominant_pollutant}. "
            f"Sub-indices: {pollutant_breakdown}. Keep wording practical, short, and not too alarmist."
        )

        response = client.messages.create(
            model="claude-3-haiku-20240307",
            max_tokens=300,
            temperature=0.2,
            messages=[{"role": "user", "content": prompt}],
        )

        text = "".join(block.text for block in response.content if getattr(block, "type", None) == "text")
        if not text:
            raise ValueError("Claude returned an empty response.")

        payload = json.loads(text)
        return {
            "summary": payload.get("summary") or _fallback_advisory(aqi, category, dominant_pollutant, sub_indices)["summary"],
            "health_risk": payload.get("health_risk") or _fallback_advisory(aqi, category, dominant_pollutant, sub_indices)["health_risk"],
            "recommendations": payload.get("recommendations") or _fallback_advisory(aqi, category, dominant_pollutant, sub_indices)["recommendations"],
            "who_comparison": payload.get("who_comparison") or _fallback_advisory(aqi, category, dominant_pollutant, sub_indices)["who_comparison"],
        }
    except Exception:
        return _fallback_advisory(aqi, category, dominant_pollutant, sub_indices)
