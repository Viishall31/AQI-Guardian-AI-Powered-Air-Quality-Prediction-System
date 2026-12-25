import json
import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")


def _fallback_advisory(aqi, category, dominant_pollutant, sub_indices):
    dominant = (dominant_pollutant or "PM2.5").upper()
    summary = (
        f"Air quality is currently {category.lower()} with an AQI of {aqi}, "
        f"driven mainly by {dominant} concentrations."
    )
    health_risk = "This estimate alone cannot determine personal health risk."
    recommendations = ["Check the local monitoring station for official guidance."]
    who_comparison = "An AQI score alone cannot establish compliance with exposure guidelines."
    return {
        "source": "formula",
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
        from anthropic import Anthropic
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
            "source": "claude",
            "summary": payload.get("summary") or _fallback_advisory(aqi, category, dominant_pollutant, sub_indices)["summary"],
            "health_risk": payload.get("health_risk") or _fallback_advisory(aqi, category, dominant_pollutant, sub_indices)["health_risk"],
            "recommendations": payload.get("recommendations") or _fallback_advisory(aqi, category, dominant_pollutant, sub_indices)["recommendations"],
            "who_comparison": payload.get("who_comparison") or _fallback_advisory(aqi, category, dominant_pollutant, sub_indices)["who_comparison"],
        }
    except Exception:
        return _fallback_advisory(aqi, category, dominant_pollutant, sub_indices)
