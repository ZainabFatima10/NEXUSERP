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


def fetch_weather_data() -> dict:
    """Fetch 5-day forecast from OpenWeather for Islamabad, averaged by day."""
    if not OPENWEATHER_API_KEY:
        return {}
    try:
        r = httpx.get(
            "https://api.openweathermap.org/data/2.5/forecast",
            params={"q": "Islamabad", "appid": OPENWEATHER_API_KEY, "units": "metric", "cnt": 40},
            timeout=5.0,
        )
        if r.status_code != 200:
            return {}
        daily: dict = {}
        for item in r.json().get("list", []):
            date_str = item["dt_txt"].split(" ")[0]
            if date_str not in daily:
                daily[date_str] = {"temps": [], "humidities": [], "winds": [], "rainfalls": []}
            daily[date_str]["temps"].append(item["main"]["temp"])
            daily[date_str]["humidities"].append(item["main"]["humidity"])
            daily[date_str]["winds"].append(item["wind"]["speed"])
            daily[date_str]["rainfalls"].append(item.get("rain", {}).get("3h", 0.0))
        result = {}
        for date_str, vals in daily.items():
            result[date_str] = {
                "temp":     round(sum(vals["temps"]) / len(vals["temps"]), 1),
                "humidity": round(sum(vals["humidities"]) / len(vals["humidities"]), 1),
                "wind":     round(sum(vals["winds"]) / len(vals["winds"]), 1),
                "rainfall": round(sum(vals["rainfalls"]), 1),
            }
        return result
    except Exception:
        return {}


def get_seasonal_defaults(month: int) -> dict:
    if month in [6, 7, 8]:
        return {"temp": 37.0, "humidity": 62.0, "wind": 3.8, "rainfall": 8.0}
    elif month in [12, 1, 2]:
        return {"temp": 9.0, "humidity": 72.0, "wind": 2.5, "rainfall": 1.0}
    else:
        return {"temp": 26.0, "humidity": 55.0, "wind": 3.2, "rainfall": 3.0}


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

def get_zones(risk: str):
    if risk == "High":     return ["G-9", "F-7", "I-8", "E-11"]
    elif risk == "Medium": return ["G-11", "F-6"]
    else:                  return []

def get_weather_factors(temp: float, wind: float, rainfall: float, grid_load: float):
    factors = []
    if temp > 35:      factors.append("Heatwave alert")
    if temp < 5:       factors.append("Cold wave alert")
    if wind > 6:       factors.append("High wind speed")
    if rainfall > 10:  factors.append("Heavy rainfall")
    if grid_load > 90: factors.append("Grid overload risk")
    if not factors:    factors.append("Normal conditions")
    return factors

def get_actions(risk: str):
    if risk == "High":
        return ["Load shedding preparation", "Deploy field engineers",
                "Activate demand response", "Public advisory"]
    elif risk == "Medium":
        return ["Pre-position repair crews", "Alert field engineers"]
    else:
        return ["Routine monitoring"]


@router.get("/forecast", dependencies=[_admin])
def get_forecast():
    forecast    = []
    today       = datetime.today()
    prev_outage = 0
    live_weather = fetch_weather_data()
    using_live   = bool(live_weather)

    for i in range(7):
        date     = today + timedelta(days=i)
        date_str = date.strftime("%Y-%m-%d")
        month    = date.month

        if date_str in live_weather:
            w        = live_weather[date_str]
            temp     = w["temp"]
            humidity = w["humidity"]
            wind     = w["wind"]
            rainfall = w["rainfall"]
            source   = "live"
        else:
            defaults = get_seasonal_defaults(month)
            temp     = defaults["temp"]
            humidity = defaults["humidity"]
            wind     = defaults["wind"]
            rainfall = defaults["rainfall"]
            source   = "seasonal_fallback"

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
            demand      = float(demand_model.predict(features)[0])
            outage_prob = float(outage_model.predict_proba(features)[0][1] * 100)
        else:
            demand      = 15000.0 + (temp * 100)
            outage_prob = min(95.0, 20.0 + (temp - 25) * 1.5 + (rainfall * 2))

        risk        = get_risk_level(outage_prob)
        prev_outage = 1 if outage_prob > 50 else 0

        forecast.append({
            "date":                date_str,
            "day":                 date.strftime("%A"),
            "demand_kwh":          round(demand, 2),
            "outage_probability":  round(outage_prob, 1),
            "risk_level":          risk,
            "affected_zones":      get_zones(risk),
            "weather_factors":     get_weather_factors(temp, wind, rainfall, grid_load),
            "recommended_actions": get_actions(risk),
            "weather_source":      source,
            "temp_c":              temp,
            "humidity_pct":        humidity,
        })

    return {
        "generated_at":   datetime.utcnow().isoformat(),
        "weather_source": "OpenWeatherMap (Islamabad)" if using_live else "Seasonal defaults (no API key)",
        "model":          "XGBoost (trained)" if MODEL_LOADED else "Fallback formula (model files missing)",
        "forecast":       forecast
    }


@router.get("/forecast/{date}", dependencies=[_admin])
def get_forecast_detail(date: str):
    forecasts = get_forecast()["forecast"]
    for day in forecasts:
        if day["date"] == date:
            return day
    return {"error": "Date not found in forecast range"}

