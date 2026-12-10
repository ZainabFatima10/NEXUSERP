from fastapi import APIRouter
import joblib, numpy as np, sys, os, httpx
from datetime import datetime, timedelta
from dotenv import load_dotenv

load_dotenv()

current_dir = os.path.dirname(os.path.abspath(__file__))
ai_module_dir = os.path.dirname(os.path.dirname(current_dir))
if ai_module_dir not in sys.path:
    sys.path.insert(0, ai_module_dir)

from fastapi import Depends
from rbac import require_role

router = APIRouter()
_admin = Depends(require_role())

BASE_DIR = ai_module_dir
OPENWEATHER_API_KEY = os.getenv("OPENWEATHER_API_KEY", "")

try:
    demand_model = joblib.load(f"{BASE_DIR}/models/saved/demand_model.pkl")
    outage_model = joblib.load(f"{BASE_DIR}/models/saved/outage_model.pkl")
    MODEL_LOADED = True
except Exception:
    print(f"Warning: Could not load forecast models from {BASE_DIR}. Using dummy predictions.")
    demand_model = outage_model = None
    MODEL_LOADED = False


# ─── Weather ────────────────────────────────────────────────────────────────
# Open-Meteo needs no API key, so live weather works everywhere (production
# had no OPENWEATHER_API_KEY, so every day fell back to seasonal defaults and
# a rainy December day forecast ~0%). It also gives 7 days, the WMO weather
# code (thunderstorm, rain showers ...) and wind gusts, which a daily average
# hides. OpenWeather is only a fallback, when a key is set.
ISLAMABAD = {"latitude": 33.6844, "longitude": 73.0479}
_WEATHER_TTL_S = 15 * 60
_STALE_OK_S = 12 * 60 * 60
_weather_cache: dict = {"at": 0.0, "data": {}, "source": None}


def _fetch_open_meteo() -> dict:
    r = httpx.get(
        "https://api.open-meteo.com/v1/forecast",
        params={
            **ISLAMABAD, "timezone": "Asia/Karachi", "forecast_days": 7,
            "daily": ",".join([
                "weather_code", "temperature_2m_max", "temperature_2m_min", "precipitation_sum",
                "precipitation_probability_max", "wind_speed_10m_max", "wind_gusts_10m_max",
                "relative_humidity_2m_mean",
            ]),
        },
        timeout=8.0,
    )
    r.raise_for_status()
    d = r.json()["daily"]
    out = {}
    for i, date_str in enumerate(d["time"]):
        def v(key, default=0.0):
            val = d.get(key, [None] * len(d["time"]))[i]
            return default if val is None else float(val)
        tmax, tmin = v("temperature_2m_max", 20.0), v("temperature_2m_min", 10.0)
        out[date_str] = {
            "temp": round((tmax + tmin) / 2, 1), "temp_max": tmax, "temp_min": tmin,
            "humidity": round(v("relative_humidity_2m_mean", 60.0), 1),
            "wind": round(v("wind_speed_10m_max") / 3.6, 1),          # km/h -> m/s, as the model was trained
            "gust_kmh": v("wind_gusts_10m_max"),
            "rainfall": round(v("precipitation_sum"), 1),
            "rain_chance": v("precipitation_probability_max", 100.0),
            "code": int(v("weather_code")),
        }
    return out


def _fetch_openweather() -> dict:
    """5-day forecast from OpenWeather for Islamabad, folded into days."""
    r = httpx.get(
        "https://api.openweathermap.org/data/2.5/forecast",
        params={"q": "Islamabad", "appid": OPENWEATHER_API_KEY, "units": "metric", "cnt": 40},
        timeout=8.0,
    )
    r.raise_for_status()
    daily: dict = {}
    for item in r.json().get("list", []):
        day = daily.setdefault(item["dt_txt"].split(" ")[0], {"t": [], "h": [], "w": [], "g": [], "r": [], "ids": []})
        day["t"].append(item["main"]["temp"])
        day["h"].append(item["main"]["humidity"])
        day["w"].append(item["wind"]["speed"])
        day["g"].append(item["wind"].get("gust", item["wind"]["speed"]) * 3.6)
        day["r"].append(item.get("rain", {}).get("3h", 0.0))
        day["ids"].append(item["weather"][0]["id"] if item.get("weather") else 800)
    out = {}
    for date_str, x in daily.items():
        ids = x["ids"]
        # OpenWeather condition ids -> the WMO codes the hazard rules use
        code = (95 if any(200 <= i < 300 for i in ids) else
                82 if any(i in (502, 503, 504, 522, 531) for i in ids) else
                63 if any(i in (501, 521) for i in ids) else
                61 if any(500 <= i < 600 for i in ids) else
                51 if any(300 <= i < 400 for i in ids) else 3)
        out[date_str] = {
            "temp": round(sum(x["t"]) / len(x["t"]), 1), "temp_max": max(x["t"]), "temp_min": min(x["t"]),
            "humidity": round(sum(x["h"]) / len(x["h"]), 1),
            "wind": round(max(x["w"]), 1), "gust_kmh": round(max(x["g"]), 1),
            "rainfall": round(sum(x["r"]), 1), "rain_chance": 100.0 if sum(x["r"]) > 0 else 0.0, "code": code,
        }
    return out


def fetch_weather_data() -> tuple:
    """(per-day weather, source label). Cached for 15 minutes."""
    import time
    if _weather_cache["data"] and time.time() - _weather_cache["at"] < _WEATHER_TTL_S:
        return _weather_cache["data"], _weather_cache["source"]
    for source, fetch, enabled in (
        ("Open-Meteo (Islamabad)", _fetch_open_meteo, True),
        ("OpenWeatherMap (Islamabad)", _fetch_openweather, bool(OPENWEATHER_API_KEY)),
    ):
        if not enabled:
            continue
        for attempt in (1, 2):
            try:
                data = fetch()
                if data:
                    _weather_cache.update(at=time.time(), data=data, source=source)
                    return data, source
            except Exception as e:
                print(f"[WARN] weather fetch from {source} failed (attempt {attempt}): {e!r}")
    # Both down: the last good forecast beats seasonal guesses, for up to 12 hours.
    if _weather_cache["data"] and time.time() - _weather_cache["at"] < _STALE_OK_S:
        return _weather_cache["data"], f"{_weather_cache['source']}, cached"
    return {}, None


def get_seasonal_defaults(month: int) -> dict:
    if month in [6, 7, 8]:
        base = {"temp": 37.0, "humidity": 62.0, "wind": 3.8, "rainfall": 8.0}
    elif month in [12, 1, 2]:
        base = {"temp": 9.0, "humidity": 72.0, "wind": 2.5, "rainfall": 1.0}
    else:
        base = {"temp": 26.0, "humidity": 55.0, "wind": 3.2, "rainfall": 3.0}
    return {**base, "temp_max": base["temp"] + 5, "temp_min": base["temp"] - 5,
            "gust_kmh": base["wind"] * 3.6 * 1.8, "rain_chance": 30.0, "code": 3}


# ─── Weather hazard ─────────────────────────────────────────────────────────
# The XGBoost outage model learned from three years of Islamabad history in
# which almost every outage was a summer heat/load event (about 45% of June-
# August days vs about 1% in winter), so it gives a stormy winter day ~1%. Storms
# take lines down in any month, so the forecast also scores the day's
# weather hazard (thunderstorm, heavy rain, damaging gusts, extreme heat) and
# combines the two as independent risks:  P = 1 - (1 - P_model)(1 - P_weather).
# The model itself is unchanged.
WMO_LABELS = {
    0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Freezing fog",
    51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle",
    61: "Light rain", 63: "Moderate rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Heavy freezing rain",
    71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains",
    80: "Rain showers", 81: "Moderate rain showers", 82: "Violent rain showers",
    85: "Snow showers", 86: "Heavy snow showers",
    95: "Thunderstorm", 96: "Thunderstorm with hail", 99: "Severe thunderstorm with hail",
}
_CODE_HAZARD = {   # % chance of a grid outage from the condition itself
    95: 85, 96: 92, 99: 95,
    65: 80, 67: 82, 75: 75, 82: 85, 86: 75,
    63: 72, 66: 70, 73: 60, 81: 74, 85: 60,
    61: 45, 80: 50, 71: 40, 77: 35,
    51: 25, 53: 30, 55: 38, 56: 40, 57: 45,
    45: 20, 48: 30,
}


def weather_hazard(w: dict) -> tuple:
    """(hazard %, dominant hazard kind: storm|rain|wind|heat|cold|None)."""
    code, rain, gust = w.get("code", 0), w.get("rainfall", 0.0), w.get("gust_kmh", 0.0)
    chance = max(0.0, min(100.0, w.get("rain_chance", 100.0))) / 100
    candidates = []
    if code in _CODE_HAZARD:
        kind = "storm" if code >= 95 else "rain"
        candidates.append((_CODE_HAZARD[code] * (0.6 + 0.4 * chance), kind))
    rain_h = 88 if rain >= 30 else 80 if rain >= 20 else 72 if rain >= 8 else 55 if rain >= 4 else 35 if rain >= 1.5 else 0
    if rain_h:
        candidates.append((rain_h * (0.6 + 0.4 * chance), "rain"))
    gust_h = 90 if gust >= 80 else 75 if gust >= 60 else 55 if gust >= 45 else 0
    if gust_h:
        candidates.append((gust_h, "wind"))
    tmax = w.get("temp_max", w.get("temp", 20))
    heat_h = 80 if tmax >= 45 else 60 if tmax >= 42 else 35 if tmax >= 40 else 0
    if heat_h:
        candidates.append((heat_h, "heat"))
    if w.get("temp_min", 10) <= -2:
        candidates.append((35, "cold"))
    if not candidates:
        return 0.0, None
    hazard, kind = max(candidates)
    # several hazards at once (rain + gusts) add up a little
    extra = sorted((c[0] for c in candidates), reverse=True)[1:]
    if extra:
        hazard = 100 - (100 - hazard) * (1 - 0.3 * extra[0] / 100)
    return round(min(hazard, 97.0), 1), kind


# Minimum outage risk per month: how often an outage actually happened in that
# month across the three years of Islamabad history the model was trained on
# (data/processed/nexus_training_data.csv, outage_label by month, about 90
# days each), never below 1%. A dry, calm day still carries this background
# risk, so it no longer shows a flat 0%.
MONTHLY_BASELINE_PCT = {
    1: 1.0, 2: 1.2, 3: 4.3, 4: 5.6, 5: 1.1, 6: 44.4,
    7: 46.2, 8: 50.5, 9: 2.2, 10: 2.2, 11: 1.1, 12: 1.1,
}


def get_risk_level(probability: float) -> str:
    # Classify on the whole percent the UI displays (rounded half up, same as
    # the frontend's Math.round), so a day shown as "70%" is always Medium
    # and one shown as "40%" is never Low.
    #   Low    < 40%        (Green)
    #   Medium 40% – 70%    (Amber)
    #   High   71% – 100%   (Red)
    pct = int(probability + 0.5)
    if pct < 40:    return "Low"
    elif pct <= 70: return "Medium"
    else:           return "High"


# ─── Affected areas ─────────────────────────────────────────────────────────
# Islamabad (IESCO) grid areas with how exposed each one's network is to each
# hazard (0-1): low-lying ground along Nullah Leh / Korang floods, heavy tree
# cover and old overhead lines go down in storms and gusts, dense commercial and
# industrial load trips in heat, and long rural feeders fail first in rain.
# Underground-cabled housing societies are the least exposed.
GRID_AREAS = [
    # name,               rain, wind, heat, why
    ("Bhara Kahu",         0.95, 0.85, 0.60, "long overhead rural feeders, flood-prone"),
    ("Tarlai",             0.90, 0.80, 0.60, "rural feeders, waterlogging"),
    ("Bani Gala",          0.85, 0.95, 0.50, "overhead lines through heavy tree cover"),
    ("I-9 Industrial",     0.85, 0.60, 0.95, "low-lying, heavy industrial load"),
    ("I-10",               0.85, 0.65, 0.80, "Nullah Leh flooding, dense load"),
    ("G-7",                0.85, 0.75, 0.70, "Nullah banks, older overhead network"),
    ("E-11",               0.90, 0.60, 0.55, "flash-flood prone"),
    ("G-6",                0.75, 0.85, 0.65, "old overhead network, mature trees"),
    ("F-7",                0.60, 0.85, 0.75, "mature tree cover, commercial load"),
    ("F-6",                0.55, 0.85, 0.65, "mature tree cover on overhead lines"),
    ("Sihala",             0.80, 0.80, 0.50, "rural feeders"),
    ("Tarnol",             0.80, 0.75, 0.55, "rural feeders"),
    ("G-9",                0.65, 0.65, 0.85, "dense residential and Karachi Company load"),
    ("I-8",                0.60, 0.60, 0.75, "dense load"),
    ("G-11",               0.55, 0.55, 0.70, "dense residential load"),
    ("F-10",               0.50, 0.60, 0.80, "commercial load"),
    ("F-11",               0.45, 0.55, 0.70, "mixed load"),
    ("Blue Area",          0.40, 0.45, 0.90, "commercial peak load"),
    ("D-12",               0.45, 0.70, 0.40, "exposed hillside lines"),
    ("DHA / Bahria",       0.30, 0.35, 0.55, "underground cabling"),
]
_AREA_RISK_FLOOR = {"High": 55.0, "Medium": 40.0}
_AREA_LIMIT = {"High": 10, "Medium": 6}


def _recent_outage_reports() -> dict:
    """Outage complaints per area over the last 14 days (lowercased area text)."""
    try:
        from database import SessionLocal
        from sqlalchemy import text as sql
        db = SessionLocal()
        try:
            rows = db.execute(sql("""
                SELECT LOWER(area) AS area, COUNT(*) AS n FROM complaints
                WHERE area IS NOT NULL AND created_at > NOW() - INTERVAL '14 days'
                  AND (category ILIKE '%power%' OR category ILIKE '%outage%' OR description ILIKE '%outage%'
                       OR description ILIKE '%no electricity%' OR description ILIKE '%no power%')
                GROUP BY LOWER(area)
            """)).fetchall()
            return {r[0]: int(r[1]) for r in rows}
        finally:
            db.close()
    except Exception:
        return {}


def get_affected_areas(probability: float, risk: str, hazard_kind, reports: dict) -> list:
    """Areas ranked by their own outage risk for the day, for Medium/High days."""
    if risk == "Low":
        return []
    col = {"storm": None, "rain": 1, "wind": 2, "heat": 3, "cold": 1}.get(hazard_kind, 3)
    areas = []
    for name, rain, wind, heat, why in GRID_AREAS:
        exposure = max(rain, wind) if col is None else (rain, wind, heat)[col - 1]
        key = name.lower().split(" ")[0]
        n = sum(c for a, c in reports.items() if key in a)
        pct = probability * (0.55 + 0.55 * exposure) + min(15, 5 * n)
        pct = round(min(pct, 99.0), 1)
        reason = why + (f"; {n} outage report{'s' if n != 1 else ''} in the last 14 days" if n else "")
        areas.append({"area": name, "risk_pct": pct, "risk_level": get_risk_level(pct), "reason": reason})
    areas.sort(key=lambda a: -a["risk_pct"])
    flagged = [a for a in areas if a["risk_pct"] >= _AREA_RISK_FLOOR[risk]][:_AREA_LIMIT[risk]]
    return flagged or areas[:3]


def get_weather_factors(w: dict, grid_load: float, hazard_kind) -> list:
    factors = []
    code = w.get("code")
    if code in WMO_LABELS and code not in (0, 1, 2, 3):
        chance = w.get("rain_chance")
        factors.append(WMO_LABELS[code] + (f" ({int(chance)}% chance)" if chance is not None and code >= 51 else ""))
    rain, gust = w.get("rainfall", 0.0), w.get("gust_kmh", 0.0)
    if rain >= 20:   factors.append(f"Heavy rainfall: {rain:g} mm")
    elif rain >= 4:  factors.append(f"Rainfall: {rain:g} mm")
    if gust >= 45:   factors.append(f"Damaging wind gusts up to {gust:.0f} km/h")
    tmax = w.get("temp_max", w.get("temp", 20))
    if tmax >= 40:   factors.append(f"Heatwave: up to {tmax:.0f}°C")
    if w.get("temp_min", 10) <= 0: factors.append("Cold wave / frost")
    if grid_load > 90: factors.append("Grid overload risk")
    if not factors:  factors.append("Normal conditions")
    return factors


def get_actions(risk: str, hazard_kind=None):
    if risk == "High":
        actions = ["Deploy field engineers to flagged areas", "Pre-position repair crews and transformers",
                   "Public advisory to affected areas"]
        if hazard_kind in ("storm", "rain"):
            actions.insert(1, "Inspect drainage near substations and pole-mounted transformers")
        elif hazard_kind == "wind":
            actions.insert(1, "Clear trees near overhead lines")
        else:
            actions.insert(1, "Activate demand response / load-shedding plan")
        return actions
    elif risk == "Medium":
        return ["Pre-position repair crews", "Alert field engineers in flagged areas"]
    else:
        return ["Routine monitoring"]


@router.get("/forecast", dependencies=[_admin])
def get_forecast():
    forecast    = []
    today       = datetime.utcnow() + timedelta(hours=5)    # Pakistan date
    prev_outage = 0
    live_weather, weather_source = fetch_weather_data()
    reports = _recent_outage_reports()

    for i in range(7):
        date     = today + timedelta(days=i)
        date_str = date.strftime("%Y-%m-%d")
        month    = date.month

        if date_str in live_weather:
            w, source = live_weather[date_str], "live"
        else:
            w, source = get_seasonal_defaults(month), "seasonal_fallback"
        temp, humidity, wind, rainfall = w["temp"], w["humidity"], w["wind"], w["rainfall"]

        grid_load = min(95.0, 60.0 + (temp - 20) * 1.2) if temp > 20 else 65.0

        season = (0 if month in [12, 1, 2] else
                  1 if month in [3, 4, 5] else
                  2 if month in [6, 7, 8] else 3)

        # Same demand curve the training data follows (heat raises it,
        # weekends lower it); a fixed 15000 here made every day look alike.
        demand_estimate = 15000.0 + (temp - 20) * 200 - (800 if date.weekday() >= 5 else 0)

        features = np.array([[
            temp, humidity, wind, rainfall,
            grid_load, demand_estimate, prev_outage, 0,
            date.weekday(), month, season]])

        if MODEL_LOADED:
            demand     = float(demand_model.predict(features)[0])
            model_prob = float(outage_model.predict_proba(features)[0][1] * 100)
        else:
            demand     = 15000.0 + (temp * 100)
            model_prob = max(0.0, min(95.0, 20.0 + (temp - 25) * 1.5 + (rainfall * 2)))

        hazard, hazard_kind = weather_hazard(w)
        outage_prob = 100 - (100 - model_prob) * (100 - hazard) / 100
        baseline    = MONTHLY_BASELINE_PCT.get(month, 1.0)
        outage_prob = max(outage_prob, baseline)

        risk        = get_risk_level(outage_prob)
        prev_outage = 1 if outage_prob > 50 else 0
        areas       = get_affected_areas(outage_prob, risk, hazard_kind, reports)

        forecast.append({
            "date":                date_str,
            "day":                 date.strftime("%A"),
            "demand_kwh":          round(demand, 2),
            "outage_probability":  round(outage_prob, 1),
            "model_probability":   round(model_prob, 1),
            "weather_hazard":      hazard,
            "monthly_baseline":    baseline,
            "risk_level":          risk,
            "affected_zones":      [a["area"] for a in areas],
            "affected_areas":      areas,
            "weather_factors":     get_weather_factors(w, grid_load, hazard_kind),
            "recommended_actions": get_actions(risk, hazard_kind),
            "weather_source":      source,
            "weather_summary":     WMO_LABELS.get(w.get("code"), "—"),
            "temp_c":              temp,
            "temp_max_c":          w.get("temp_max"),
            "temp_min_c":          w.get("temp_min"),
            "rainfall_mm":         rainfall,
            "rain_chance_pct":     w.get("rain_chance"),
            "wind_gust_kmh":       w.get("gust_kmh"),
            "humidity_pct":        humidity,
        })

    return {
        "generated_at":   datetime.utcnow().isoformat() + "Z",
        "weather_source": weather_source or "Seasonal defaults (weather service unreachable)",
        "model":          ("XGBoost (trained) + live weather hazard" if MODEL_LOADED
                           else "Fallback formula (model files missing) + live weather hazard"),
        "forecast":       forecast
    }


@router.get("/forecast/{date}", dependencies=[_admin])
def get_forecast_detail(date: str):
    forecasts = get_forecast()["forecast"]
    for day in forecasts:
        if day["date"] == date:
            return day
    return {"error": "Date not found in forecast range"}

