# AQI Guardian

[**Open the live demo**](https://aqi-guardian-vs.skippingpanda64.chatgpt.site) · [Run locally](#run-locally) · [API](#flask-api) · [Model evaluation](#model-evaluation)

See the current AQI and weather for a city, then compare the **next five or seven days**. The dashboard opens on Indore. Each day shows an estimated AQI, its category, sky conditions, high and low temperatures, precipitation chance, humidity and wind.

[![Indore dashboard with daily AQI and weather estimates](docs/aqi-outlook.jpg)](https://aqi-guardian-vs.skippingpanda64.chatgpt.site)

## Explore the forecast

- Choose **5 days** or **7 days**. Both start tomorrow on the selected city's calendar. Open **View AQI trend** for the chart.
- Search for a city or choose **Use my location** to share coordinates with Open-Meteo.
- Switch to **Manual** to compare the breakpoint calculation with a LightGBM estimate.

### Forecast sources

The dashboard combines [Open-Meteo weather](https://open-meteo.com/en/docs) with daily mean concentrations from [CAMS via Open-Meteo](https://open-meteo.com/en/docs/air-quality-api). Daily cards show maximum precipitation probability, mean humidity and maximum wind speed in km/h. The browser matches the two feeds by local date and shows missing readings with a dash.

**Projection** marks dates beyond available pollutant forecasts. For each such date, the app compares the weather forecast with the preceding four weeks at the selected location. It calculates a weighted average AQI from the five closest days by high and low temperature, humidity and wind. This experimental estimate uses modeled history. When fewer than 14 complete historical days are available or weather is incomplete, it falls back to the last three consecutive forecast days' mean. The app leaves AQI blank when that three-day basis is missing. These projections have not been validated against station measurements.

## Manual readings

[![AQI Guardian showing manual sensor readings, an AQI of 159, a LightGBM estimate of 159.3 and the pollutant breakdown](docs/aqi-dashboard.jpg)](https://aqi-guardian-vs.skippingpanda64.chatgpt.site)

- Change PM2.5 from 78 to 30. PM10 becomes the dominant pollutant because its sub-index is now the largest. **Reset** restores the sample.
- Expand **How AQI Guardian calculates the score** to compare the five regression models.

The public React demo runs the exported LightGBM trees in the browser. It needs no API key. Manual input stays in the browser. City searches and coordinates go to [Open-Meteo](https://open-meteo.com/). The demo uses [CAMS air quality forecasts](https://open-meteo.com/en/docs/air-quality-api) and [GeoNames location data via Open-Meteo](https://open-meteo.com/en/docs/geocoding-api).

**Interpretation.** The gauge displays the highest pollutant sub-index, with continuous interpolation between breakpoint rows. The project extends the scale to 600. Instantaneous modeled concentrations and daily averages approximate the inputs and may differ from official station readings and averaging windows. Use the dashboard for education. Consult local monitoring authorities for official AQI and health guidance.

## Run locally

Use Python 3.11 or 3.12 and Node.js 20 or newer. Start from a fresh clone.

```bash
git clone https://github.com/Viishall31/AQI-Guardian-AI-Powered-Air-Quality-Prediction-System.git
cd AQI-Guardian-AI-Powered-Air-Quality-Prediction-System
python -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements-core.txt
python backend/app.py
```

On Windows PowerShell, activate with `.venv\Scripts\Activate.ps1`. The Flask API runs on port 5000 and loads the included model artifacts relative to the backend module. Only load trusted joblib artifacts.

In another terminal, from the repository root, run the frontend.

```bash
cd frontend
npm ci
npm run dev
```

Open the URL printed by Vite, usually [localhost:5173](http://localhost:5173). The development server proxies `/api` to Flask. The default build uses the Flask endpoints. The standalone demo uses a different build mode.

### Reproduce the hosted demo

From the root, with the Python environment active and frontend packages installed, run the following commands.

```bash
python backend/export_demo.py
cd frontend
npm run build:demo
npm run preview
```

Serve the generated `frontend/dist` directory as a static site. The export includes the model trees, feature order, breakpoint tables and benchmark results. Repeat the export after retraining or changing the tables.

### Optional features and training

Install `backend/requirements.txt` for training and optional AI dependencies. The Flask version offers an advisory endpoint with a local fallback and a history chatbot. For Claude integration, copy `backend/.env.example` to `backend/.env`, set `ANTHROPIC_API_KEY` locally and use a model available to your account. Never put credentials in the frontend. The public demo excludes chat and Claude calls.

Run the scripts below from the repository root to regenerate artifacts. Rebuilding the vector store is only needed for the chatbot. Its source CSV contains simulated readings.

```bash
cd backend
python train_model.py
python train_forecast_model.py
python build_vector_store.py
python export_demo.py
```

## Flask API

| Method | Endpoint | Result |
| --- | --- | --- |
| GET | `/api/health` | API and model availability |
| GET | `/api/model-info` | Saved synthetic test metrics |
| POST | `/api/predict` | Formula, category, dominant pollutant and optional model estimate |
| GET | `/api/locations/search?q=Indore` | Matching locations |
| GET | `/api/locations/predict?lat=22.72&lon=75.86` | Formula from available current readings |
| GET | `/api/forecast?lat=22.72&lon=75.86&days=5` | Experimental recursive model forecast for 1–7 days |
| POST | `/api/advisory` | Summary for a prediction payload |
| POST | `/api/chat` | Answer to a JSON message using the optional vector store |

A full prediction request uses µg/m³ for pollutants except CO (mg/m³), °C for temperature, percent humidity and m/s wind speed.

```json
{
  "pm25": 78, "pm10": 145, "no2": 55, "so2": 20,
  "co": 1.4, "o3": 65, "nh3": 90,
  "temperature": 30, "humidity": 70, "wind_speed": 2.1
}
```

One valid pollutant is enough for the formula. The API returns `null` for the ML estimate if any model feature is missing. Live readings can omit pollutants such as ammonia. The hosted demo and local API both convert Open-Meteo CO from µg/m³ to mg/m³.

## Model evaluation

The [generator](backend/generate_data.py) creates 6,000 synthetic rows. The target is the project's own [AQI formula](backend/aqi_calculator.py). A random 80/20 split measures agreement with that formula. These results do not establish accuracy on real monitoring stations. Predictions may diverge substantially outside the training range.

| Model | MAE in AQI points | R² |
| --- | ---: | ---: |
| LightGBM (deployed) | 0.63 | 0.9996 |
| Random Forest | 0.26 | 0.9998 |
| CatBoost | 1.09 | 0.9992 |
| AdaBoost | 1.05 | 0.9993 |
| XGBoost | 0.59 | 0.9997 |

The [saved comparison](backend/model_comparison.json) also reports the share within ±15 points. LightGBM is the selected model. Random Forest achieved the lowest MAE on this split.

The separate [Flask forecast experiment](backend/train_forecast_model.py) uses synthetic daily history, lagged AQI, a seven-day rolling mean and weather. It feeds each prediction into the next day's inputs. Its chronological test produced MAE 4.30 and R² −1.3256, worse than a constant test-mean baseline. Both versions of the dashboard use the Open-Meteo outlook and labeled projections described above. The experimental Flask forecast remains available separately through its API.

## Tests

After exporting the demo, run these from the repository root.

```bash
python -m unittest discover -s backend -v
node --test frontend/demo.test.js
```
