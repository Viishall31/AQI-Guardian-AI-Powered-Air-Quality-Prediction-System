# AQI Guardian 🌍 — Air Quality Prediction & Advisory

A **React + Flask** application for exploring air-quality indicators, estimated AQI and location-aware forecasts. It combines a breakpoint-based AQI calculator, a LightGBM regression model, optional AI-generated advisories and a historical-data chatbot.

> **Important evidence note:** The training script currently generates **6,000 synthetic pollutant/weather examples** in `backend/generate_data.py` and derives target AQI values with `calculate_aqi()`. Its random held-out test split therefore measures agreement with a formula **on synthetic data**, not independently verified accuracy on real CPCB station measurements. Reported accuracy percentages below must not be presented as real-world predictive performance or clinical safety evidence.

## Quick start

Requires Python 3.11, Node.js and npm. Open separate terminals:

**Terminal 1 — Flask backend**

```bash
git clone https://github.com/Viishall31/AQI-Guardian-AI-Powered-Air-Quality-Prediction-System.git
cd AQI-Guardian-AI-Powered-Air-Quality-Prediction-System/backend
python -m pip install -r requirements.txt
python train_model.py
python app.py
```

The backend serves `http://localhost:5000`. Training regenerates saved model artifacts and benchmarks synthetic data. The current `app.py` loads artifacts relative to the working directory, so launch it **from `backend/`**.

**Terminal 2 — React frontend**

```bash
cd AQI-Guardian-AI-Powered-Air-Quality-Prediction-System/frontend
npm install
npm run dev
```

Vite normally serves `http://localhost:5173` and forwards `/api` requests to Flask. Local setup commands are sourced from the repository; they have **not** been executed as part of this documentation change.

**Optional AI functionality:** Copy `backend/.env.example` to `backend/.env` and add your own `ANTHROPIC_API_KEY`. Never commit keys. The chatbot also needs its local vector collection, generated with `python build_vector_store.py` from within `backend/`. Location forecasting needs the separate `forecast_model.joblib` artifact.

## Architecture

```mermaid
flowchart LR
    UI[React / Vite frontend] -->|/api| FLASK[Flask backend]
    FLASK --> FORMULA[Breakpoint AQI calculator]
    FLASK --> ML[LightGBM saved model]
    FLASK --> GEO[Location and weather APIs]
    FLASK --> AI[Optional AI advisory and chatbot]
    AI --> VDB[(Local ChromaDB)]
```

## What to know before relying on a prediction

- **Manual inputs:** The model estimates a formula-generated AQI value from provided pollutant and weather variables.
- **Location inputs:** `/api/locations/predict` fetches external air-quality information; its code currently fills unavailable weather inputs with zero, a limitation for model inference.
- **Forecasts:** A separate model produces forecast outputs and depends on external historical and forecast weather services. It is not independently validated here.
- **Health advisories:** AI-generated explanations are educational and should not be treated as medical advice.
- **Benchmarks:** The accuracy metric is the percentage within ±15 AQI units, **not classification accuracy**, and the numbers may vary between training runs.
- **Repository hygiene:** Generated frontend dependencies and model/data artifacts are currently committed. Review before deleting or reorganizing them.

---

## Detailed implementation notes

Full-stack ML application predicting Air Quality Index (AQI) from pollutant
sensor readings, built on real-world CPCB India monitoring methodology
(Visakhapatnam station).

**Stack:** Flask · Python · LightGBM · React (Vite)

---

## What's inside

```
aqi-guardian/
├── backend/
│   ├── aqi_calculator.py      # Custom AQI formula — CPCB breakpoint sub-indices
│   │                            (Ravindiran et al., 2023 methodology)
│   ├── generate_data.py       # Synthetic CPCB-shaped dataset (swap for real CSV)
│   ├── train_model.py         # Trains + benchmarks 5 models, saves the best one
│   ├── app.py                 # Flask API (predict / model-info / health)
│   ├── requirements.txt
│   ├── aqi_model.joblib           (generated after training)
│   ├── model_features.joblib      (generated after training)
│   └── model_comparison.json      (generated after training)
└── frontend/
    ├── src/
    │   ├── App.jsx             # Dashboard — sensor sliders, gauge, model benchmark
    │   ├── Gauge.jsx           # SVG instrument-panel AQI gauge
    │   ├── main.jsx
    │   └── index.css           # Dark instrument-panel theme
    ├── index.html
    ├── package.json
    └── vite.config.js          # Proxies /api to Flask on :5000
```

## Model comparison (5 algorithms benchmarked)

Trained on pollutant + weather features, evaluated on held-out data using
accuracy within ±15 AQI points (alongside R² / MAE):

| Model | Accuracy | R² | MAE |
|---|---|---|---|
| **LightGBM** (production) | **~92–94%** | 0.95 | ~5.6 |
| RandomForest | ~98% | 0.99 | ~1.8 |
| AdaBoost | ~96% | 0.99 | ~4.1 |
| XGBoost | ~96% | 0.94 | ~4.2 |
| CatBoost | ~93% | 0.94 | ~6.2 |

LightGBM is served in production for its accuracy/inference-speed tradeoff
in a real-time API context; exact numbers regenerate slightly each run of
`train_model.py` since data is resampled.

> **Using real data:** `generate_data.py` currently produces a synthetic,
> seasonally-varying dataset shaped like CPCB Visakhapatnam readings. Point
> `train_model.py` at your actual CPCB CSV export (columns: pm25, pm10, no2,
> so2, co, o3, nh3, temperature, humidity, wind_speed) to train on real data —
> no other file needs to change.

## Running it

### 1. Backend (Flask + LightGBM)

```bash
cd backend
python -m pip install -r requirements.txt

# Generate data + train/compare all 5 models (creates aqi_model.joblib etc.)
python train_model.py

# Start the API
python app.py
# -> http://localhost:5000
```

> Python 3.11 is the supported version for this project on Windows. The package pins are tuned for that runtime.

### 2. Frontend (React)

```bash
cd frontend
npm install
npm run dev
# -> http://localhost:5173  (proxies /api calls to Flask on :5000)
```

## API

| Endpoint | Method | Description |
|---|---|---|
| `/api/health` | GET | Server + model load status |
| `/api/model-info` | GET | Benchmark results for all 5 models |
| `/api/predict` | POST | Body: `{pm25, pm10, no2, so2, co, o3, nh3, temperature, humidity, wind_speed}` → LightGBM AQI prediction + formula AQI + category |
| `/api/advisory` | POST | Same payload as `/api/predict`, plus a Claude-powered health advisory (`summary`, `health_risk`, `recommendations`, `who_comparison`) |
| `/api/chat` | POST | Body: `{ "message": "..." }` → natural-language answer grounded in ChromaDB historical AQI records |
| `/api/locations/search?q=<query>` | GET | Returns matching Open-Meteo geocoded locations for a search dropdown |
| `/api/locations/predict?lat=<lat>&lon=<lon>` | GET | Uses live Open-Meteo air-quality data for a location and returns the AQI result + resolved place name |
| `/api/forecast?lat=<lat>&lon=<lon>&days=5` | GET | Returns a 5-day AQI + weather forecast for a resolved location (location modes only) |

## Multi-Location Support

The dashboard now supports three input modes alongside the existing manual sensor sliders:

1. `Manual Sensors` — the original AQI Guardian workflow using the slider controls.
2. `Search Location` — type a city, state, or country and select one of the Open-Meteo geocoding matches.
3. `Use My Location` — use the browser geolocation API to get current coordinates and query the live air-quality feed.

This is fully additive: the original sensor-based prediction remains unchanged, and location mode just adds a second, live data path. The location API uses Open-Meteo geocoding and air-quality endpoints, plus Nominatim reverse geocoding for friendly place labels. These services are free, do not require API keys, and were chosen specifically because they avoid key-gated provider lock-in.

No additional environment variables are required for this feature. If Open-Meteo or Nominatim is temporarily unavailable, the backend returns a clear error message instead of crashing the UI.

## AI Layer

The AQI Guardian stack now includes an AI reasoning layer on top of the existing ML + formula pipeline without altering the trained model or CPCB AQI math.

### 1. Health advisory endpoint

`/api/advisory` reuses the exact same sensor payload as `/api/predict`, computes the AQI and dominant pollutant, then calls Anthropic Claude through the `anthropic` Python SDK. The response contains the existing numeric prediction plus an advisory object with:

- `summary`: a short plain-language explanation of current air quality
- `health_risk`: which groups are most affected at this AQI level
- `recommendations`: three short, actionable suggestions
- `who_comparison`: how the AQI compares to WHO guideline benchmarks

This is intentionally additive: the underlying AQI formula and ML model remain untouched.

### 2. Historical RAG chatbot

`/api/chat` answers user questions by retrieving the most relevant historical records from a local ChromaDB collection. The setup script `backend/build_vector_store.py` reads `visakhapatnam_cpcb_data.csv`, creates a daily summary dataset (date + average pollutant/AQI/category), and stores the records as vector embeddings. At runtime, the chatbot retrieves the top-k matches for the user's question, adds them as context, and asks Claude to answer in natural language.

This gives the app a lightweight "air quality memory" without any external hosted vector database.

### 3. API key setup

Create a local environment file in `backend/`:

```bash
cp backend/.env.example backend/.env
```

Then set your key in `backend/.env`:

```env
ANTHROPIC_API_KEY=your_key_here
```

If the key is missing or the Claude API is unavailable, the app falls back to a safe default advisory instead of failing the request.

### 4. Build the vector store

```bash
cd backend
python build_vector_store.py
```

That populates the local ChromaDB index used by `/api/chat`.

## AQI + Weather Forecasting

The app also includes a separate forecast layer for location-based AQI prediction. This is intentionally distinct from the current-AQI inference pipeline:

- The main AQI model remains the existing LightGBM current-prediction engine with the CPCB formula.
- The forecast model instead uses lagged AQI history (t-1, t-2, t-3, t-7) plus a rolling 7-day average and next-days weather conditions (temperature, humidity, wind, precipitation) to predict the next several days.
- Forecasting runs only in location modes (`Search Location` / `Use My Location`) because those modes have actual geographic coordinates to query for historical + forecast weather data.

### Endpoint

```http
GET /api/forecast?lat=<lat>&lon=<lon>&days=5
```

This returns an array of forecast objects:

```json
[
  {
    "date": "2025-01-12",
    "predicted_aqi": 115,
    "category": "Moderate",
    "color": "#f5a623",
    "temperature": 29.4,
    "humidity": 62,
    "wind_speed": 3.2
  }
]
```

The backend calls Open-Meteo historical air-quality + archive weather APIs and the forecast weather API, builds the derived feature row, runs the trained `forecast_model.joblib`, and maps the output back to the same AQI category/color logic used elsewhere in the app.

If the location has no historical coverage or the weather feed is unavailable, the route returns a safe error message instead of failing the UI.

## Custom AQI algorithm

`aqi_calculator.py` implements the CPCB breakpoint / sub-index method
(Ravindiran et al., 2023): each pollutant's concentration is linearly
interpolated within its official breakpoint band into a 0–500 sub-index,
and the overall AQI is the **maximum** sub-index across all pollutants —
i.e. the single worst pollutant governs the reported AQI, per CPCB's
official methodology.
