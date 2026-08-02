"""
Generates a synthetic pollutant-monitoring dataset shaped like CPCB station
data for Visakhapatnam (seasonal patterns + industrial/coastal noise).

NOTE: Replace this with a loader for your actual CPCB CSV export
(https://cpcb.nic.in / https://app.cpcbccr.com) when real station data is
available — the rest of the pipeline (aqi_calculator, train_model, app.py)
does not need to change.
"""
import numpy as np
import pandas as pd

np.random.seed(42)
N = 6000


def seasonal(base, amp, n, phase=0, noise=0.15):
    t = np.linspace(0, 4 * np.pi, n)
    signal = base + amp * np.sin(t + phase)
    signal += np.random.normal(0, base * noise, n)
    return np.clip(signal, 0, None)


def generate():
    df = pd.DataFrame({
        "pm25": seasonal(70, 35, N, phase=0.3),
        "pm10": seasonal(120, 50, N, phase=0.5),
        "no2": seasonal(45, 20, N, phase=1.0),
        "so2": seasonal(18, 10, N, phase=1.4),
        "co": seasonal(1.2, 0.6, N, phase=0.8) ,
        "o3": seasonal(60, 30, N, phase=2.0),
        "nh3": seasonal(80, 25, N, phase=1.8),
        "temperature": seasonal(28, 6, N, phase=0.2, noise=0.05),
        "humidity": seasonal(65, 15, N, phase=2.5, noise=0.05),
        "wind_speed": np.clip(np.random.gamma(2, 1.5, N), 0.2, None),
    })
    # Industrial/coastal correlation: higher wind -> lower particulate matter
    df["pm25"] = np.clip(df["pm25"] - df["wind_speed"] * 3, 5, None)
    df["pm10"] = np.clip(df["pm10"] - df["wind_speed"] * 4, 10, None)
    return df


if __name__ == "__main__":
    df = generate()
    df.to_csv("visakhapatnam_cpcb_data.csv", index=False)
    print(df.describe())
    print(f"\nSaved {len(df)} rows -> visakhapatnam_cpcb_data.csv")
