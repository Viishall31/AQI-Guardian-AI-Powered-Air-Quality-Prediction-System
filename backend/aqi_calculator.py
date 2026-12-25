"""
Custom AQI Calculation Engine
Implements the CPCB (Central Pollution Control Board, India) breakpoint /
sub-index methodology as described in:

    Ravindiran, G. et al. (2023) — AQI estimation using breakpoint-based
    sub-indices for individual pollutants, with the final AQI reported as
    the maximum sub-index across all pollutants ("worst pollutant governs").

This is implemented from the published breakpoint tables rather than using
a third-party AQI library, so the sub-index math and category boundaries
are fully auditable.
"""

import math

# CPCB breakpoint tables: (C_low, C_high, I_low, I_high)
BREAKPOINTS = {
    "pm25": [  # 24-hr avg, µg/m3
        (0, 30, 0, 50),
        (31, 60, 51, 100),
        (61, 90, 101, 200),
        (91, 120, 201, 300),
        (121, 250, 301, 400),
        (251, 350, 401, 500),
        (351, 500, 501, 600),
    ],
    "pm10": [  # 24-hr avg, µg/m3
        (0, 50, 0, 50),
        (51, 100, 51, 100),
        (101, 250, 101, 200),
        (251, 350, 201, 300),
        (351, 430, 301, 400),
        (431, 550, 401, 500),
        (551, 700, 501, 600),
    ],
    "no2": [  # 24-hr avg, µg/m3
        (0, 40, 0, 50),
        (41, 80, 51, 100),
        (81, 180, 101, 200),
        (181, 280, 201, 300),
        (281, 400, 301, 400),
        (401, 500, 401, 500),
        (501, 600, 501, 600),
    ],
    "so2": [  # 24-hr avg, µg/m3
        (0, 40, 0, 50),
        (41, 80, 51, 100),
        (81, 380, 101, 200),
        (381, 800, 201, 300),
        (801, 1600, 301, 400),
        (1601, 2000, 401, 500),
        (2001, 2500, 501, 600),
    ],
    "co": [  # 8-hr avg, mg/m3
        (0.0, 1.0, 0, 50),
        (1.1, 2.0, 51, 100),
        (2.1, 10.0, 101, 200),
        (10.1, 17.0, 201, 300),
        (17.1, 34.0, 301, 400),
        (34.1, 42.0, 401, 500),
        (42.1, 50.0, 501, 600),
    ],
    "o3": [  # 8-hr avg, µg/m3
        (0, 50, 0, 50),
        (51, 100, 51, 100),
        (101, 168, 101, 200),
        (169, 208, 201, 300),
        (209, 748, 301, 400),
        (749, 850, 401, 500),
        (851, 950, 501, 600),
    ],
    "nh3": [  # 24-hr avg, µg/m3
        (0, 200, 0, 50),
        (201, 400, 51, 100),
        (401, 800, 101, 200),
        (801, 1200, 201, 300),
        (1201, 1800, 301, 400),
        (1801, 2400, 401, 500),
        (2401, 3000, 501, 600),
    ],
}

CATEGORIES = [
    (0, 50, "Good", "#00e400"),
    (51, 100, "Satisfactory", "#a3e635"),
    (101, 200, "Moderate", "#facc15"),
    (201, 300, "Poor", "#fb923c"),
    (301, 400, "Very Poor", "#ef4444"),
    (401, 600, "Severe", "#7f1d1d"),
]


def sub_index(pollutant: str, concentration: float) -> float:
    """Linear interpolation sub-index for a single pollutant."""
    table = BREAKPOINTS[pollutant]
    if concentration is None:
        return None
    if not math.isfinite(concentration) or concentration < 0:
        raise ValueError(f"{pollutant} must be a finite, non-negative concentration.")
    # Published rows have discrete endpoints. Interpolate *between* them
    # too, so e.g. 30.5 is between 30 and 31, not above the last row.
    prev_c, prev_i = 0, 0
    for c_lo, c_hi, i_lo, i_hi in table:
        if concentration <= c_hi:
            if concentration < c_lo:
                c_lo, c_hi, i_lo, i_hi = prev_c, c_lo, prev_i, i_lo
            ratio = (concentration - c_lo) / (c_hi - c_lo)
            return round(i_lo + ratio * (i_hi - i_lo), 2)
        prev_c, prev_i = c_hi, i_hi
    return table[-1][3]


def category_for_aqi(aqi):
    """Classify a displayed AQI directly, including fractional values."""
    for _, upper, name, color in CATEGORIES:
        if aqi <= upper:
            return name, color
    return CATEGORIES[-1][2:]


def calculate_aqi(readings: dict) -> dict:
    """
    readings: dict of pollutant -> concentration
      keys expected (any subset): pm25, pm10, no2, so2, co, o3, nh3
    Returns overall AQI (= max sub-index, per CPCB methodology) plus
    the per-pollutant breakdown and category/color.
    """
    sub_indices = {}
    for pollutant, value in readings.items():
        if pollutant in BREAKPOINTS and value is not None:
            sub_indices[pollutant] = sub_index(pollutant, value)

    if not sub_indices:
        raise ValueError("No valid pollutant readings supplied")

    aqi = max(sub_indices.values())
    dominant_pollutant = max(sub_indices, key=sub_indices.get)

    category, color = category_for_aqi(round(aqi, 1))

    return {
        "aqi": round(aqi, 1),
        "category": category,
        "color": color,
        "dominant_pollutant": dominant_pollutant,
        "sub_indices": sub_indices,
    }


if __name__ == "__main__":
    sample = {"pm25": 78, "pm10": 145, "no2": 55, "so2": 20, "co": 1.4, "o3": 65, "nh3": 90}
    print(calculate_aqi(sample))
