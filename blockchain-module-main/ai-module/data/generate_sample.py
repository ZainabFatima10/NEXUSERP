"""Generate the synthetic Islamabad grid dataset the forecast models train on.

Writes data/processed/nexus_training_data.csv with every column models/train.py
needs. Seeded, so every run (and every Docker build) produces the same file.

The columns mirror what api/routes/forecast.py builds at prediction time:
grid_load uses the same temperature formula, rainfall is daily mm, and
prev_outage is the previous day's label.
"""
import os
from datetime import datetime, timedelta

import numpy as np
import pandas as pd

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(BASE_DIR, "data", "processed")
OUT_FILE = os.path.join(OUT_DIR, "nexus_training_data.csv")

rng = np.random.default_rng(42)
DAYS = 3 * 365
START = datetime(2023, 1, 1)


def season_of(month: int) -> int:
    return 0 if month in (12, 1, 2) else 1 if month in (3, 4, 5) else 2 if month in (6, 7, 8) else 3


def weather_for(month: int):
    # Islamabad: hot pre-monsoon summer, July-August monsoon, cold dry winter.
    if month in (6, 7, 8):
        temp, humidity = rng.normal(37, 3), rng.normal(62, 10)
        rain_chance, rain_mean = (0.55, 14.0) if month in (7, 8) else (0.25, 6.0)
    elif month in (12, 1, 2):
        temp, humidity = rng.normal(10, 4), rng.normal(70, 8)
        rain_chance, rain_mean = 0.15, 4.0
    else:
        temp, humidity = rng.normal(25, 5), rng.normal(55, 10)
        rain_chance, rain_mean = 0.20, 6.0
    rainfall = rng.exponential(rain_mean) if rng.random() < rain_chance else 0.0
    wind = max(0.0, rng.normal(3.5, 1.2))
    return temp, float(np.clip(humidity, 10, 100)), wind, rainfall


def main():
    rows = []
    prev_outage = 0
    for i in range(DAYS):
        date = START + timedelta(days=i)
        month, dow = date.month, date.weekday()
        temp, humidity, wind, rainfall = weather_for(month)

        # Same formula as forecast.py, plus noise for real-world spread.
        grid_load = min(95.0, 60.0 + (temp - 20) * 1.2) if temp > 20 else 65.0
        grid_load = float(np.clip(grid_load + rng.normal(0, 3), 40, 100))

        maintenance = int(rng.random() < 0.05)

        # Demand rises with heat (air conditioning), drops at weekends.
        demand = (15000 + (temp - 20) * 200 - (800 if dow >= 5 else 0)
                  + rng.normal(0, 500))

        # Outage risk score: each stress factor adds risk, turned into a
        # probability with a logistic curve, so days are not all-or-nothing.
        risk = (0.08 * (temp - 25)
                + 1.4 * (temp > 35)
                + 1.0 * (demand > 20000)
                + 0.9 * (wind > 5)
                + 1.3 * (rainfall > 10)
                + 1.4 * (grid_load > 90)
                + 0.8 * prev_outage
                + 1.6 * maintenance)
        p = 1 / (1 + np.exp(-(risk - 3.0) * 1.6))
        outage = int(rng.random() < p)

        rows.append({
            "date": date.strftime("%Y-%m-%d"),
            "city": "Islamabad",
            "temperature": round(temp, 1),
            "humidity": round(humidity, 1),
            "wind_speed": round(wind, 2),
            "rainfall": round(rainfall, 1),
            "grid_load": round(grid_load, 1),
            "demand_kwh": round(demand, 2),
            "prev_outage": prev_outage,
            "maintenance": maintenance,
            "outage_label": outage,
            "day_of_week": dow,
            "month": month,
            "season": season_of(month),
        })
        prev_outage = outage

    os.makedirs(OUT_DIR, exist_ok=True)
    df = pd.DataFrame(rows)
    df.to_csv(OUT_FILE, index=False)
    print(f"Generated {len(df)} rows -> {OUT_FILE}")
    print(f"Outage rate: {df['outage_label'].mean() * 100:.1f}%")


if __name__ == "__main__":
    main()
