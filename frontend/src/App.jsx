import { useEffect, useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import ChatWidget from './ChatWidget.jsx'
import Gauge from './Gauge.jsx'

const SENSORS = [
  { key: 'pm25', label: 'PM2.5', unit: 'µg/m³', min: 0, max: 300, default: 78 },
  { key: 'pm10', label: 'PM10', unit: 'µg/m³', min: 0, max: 500, default: 145 },
  { key: 'no2', label: 'NO₂', unit: 'µg/m³', min: 0, max: 300, default: 55 },
  { key: 'so2', label: 'SO₂', unit: 'µg/m³', min: 0, max: 400, default: 20 },
  { key: 'co', label: 'CO', unit: 'mg/m³', min: 0, max: 20, step: 0.1, default: 1.4 },
  { key: 'o3', label: 'O₃', unit: 'µg/m³', min: 0, max: 300, default: 65 },
  { key: 'nh3', label: 'NH₃', unit: 'µg/m³', min: 0, max: 500, default: 90 },
  { key: 'temperature', label: 'Temp', unit: '°C', min: 10, max: 45, default: 30 },
  { key: 'humidity', label: 'Humidity', unit: '%', min: 10, max: 100, default: 70 },
  { key: 'wind_speed', label: 'Wind', unit: 'm/s', min: 0, max: 15, step: 0.1, default: 2.1 },
]

const MODEL_COLORS = {
  LightGBM: '#22d3ee',
  RandomForest: '#8b93a1',
  CatBoost: '#8b93a1',
  AdaBoost: '#8b93a1',
  XGBoost: '#8b93a1',
}

function formatLocationLabel(item) {
  const parts = [item.name, item.admin1, item.country].filter(Boolean)
  return parts.join(', ')
}

export default function App() {
  const [readings, setReadings] = useState(
    Object.fromEntries(SENSORS.map((s) => [s.key, s.default]))
  )
  const [result, setResult] = useState(null)
  const [advisory, setAdvisory] = useState(null)
  const [modelInfo, setModelInfo] = useState(null)
  const [loading, setLoading] = useState(false)
  const [advisoryLoading, setAdvisoryLoading] = useState(false)
  const [error, setError] = useState(null)
  const [mode, setMode] = useState('manual')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [geoLoading, setGeoLoading] = useState(false)
  const [geoError, setGeoError] = useState('')
  const [locationName, setLocationName] = useState('')
  const [forecast, setForecast] = useState([])
  const [forecastLoading, setForecastLoading] = useState(false)
  const [forecastError, setForecastError] = useState('')

  useEffect(() => {
    fetch('/api/model-info').then((r) => r.json()).then(setModelInfo).catch(() => {})
    predictManual()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (mode !== 'search') {
      setSearchResults([])
      setSearchError('')
      return
    }

    const query = searchQuery.trim()
    if (!query) {
      setSearchResults([])
      setSearchError('')
      return
    }

    const timeout = setTimeout(async () => {
      setSearchLoading(true)
      setSearchError('')
      try {
        const res = await fetch(`/api/locations/search?q=${encodeURIComponent(query)}`)
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Location search failed')
        const results = Array.isArray(data) ? data : []
        setSearchResults(results)
        if (results.length === 0) {
          setSearchError('No matching locations found for that search.')
        }
      } catch (e) {
        setSearchResults([])
        setSearchError(e.message || 'Could not search for locations.')
      } finally {
        setSearchLoading(false)
      }
    }, 400)

    return () => clearTimeout(timeout)
  }, [mode, searchQuery])

  useEffect(() => {
    if (mode === 'manual') {
      setForecast([])
      setForecastError('')
      return
    }

    if (!result || result.data_source !== 'live') {
      return
    }

    const lat = result.latitude
    const lon = result.longitude
    if (lat === undefined || lon === undefined || lat === null || lon === null) {
      return
    }

    let isCurrent = true
    setForecastLoading(true)
    setForecastError('')

    fetch(`/api/forecast?lat=${lat}&lon=${lon}&days=5`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(data.error || 'Forecast unavailable for this location.')
        }
        if (isCurrent) {
          setForecast(Array.isArray(data) ? data : [])
        }
      })
      .catch((e) => {
        if (isCurrent) {
          setForecast([])
          setForecastError(e.message || 'Forecast is unavailable for this location.')
        }
      })
      .finally(() => {
        if (isCurrent) {
          setForecastLoading(false)
        }
      })

    return () => { isCurrent = false }
  }, [mode, result])

  async function requestAdvisory(payload) {
    setAdvisoryLoading(true)
    try {
      const advisoryRes = await fetch('/api/advisory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (!advisoryRes.ok) {
        setAdvisory(null)
        return
      }

      const advisoryData = await advisoryRes.json()
      setAdvisory(advisoryData.advisory || null)
    } catch (e) {
      setAdvisory(null)
    } finally {
      setAdvisoryLoading(false)
    }
  }

  async function predictManual() {
    setLoading(true)
    setError(null)
    setGeoError('')
    try {
      const predictionRes = await fetch('/api/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(readings),
      })
      if (!predictionRes.ok) {
        const data = await predictionRes.json().catch(() => ({}))
        throw new Error(data.error || 'Prediction failed')
      }
      const predictionData = await predictionRes.json()
      setResult(predictionData)
      setLocationName('')
      await requestAdvisory(predictionData.pollutant_readings || readings)
    } catch (e) {
      setError(e.message || 'Could not reach the prediction API. Is Flask running on :5000?')
      setResult(null)
    } finally {
      setLoading(false)
    }
  }

  async function predictLocation(lat, lon, fallbackName) {
    setLoading(true)
    setError(null)
    setGeoError('')
    try {
      const predictionRes = await fetch(`/api/locations/predict?lat=${lat}&lon=${lon}`)
      const predictionData = await predictionRes.json()
      if (!predictionRes.ok) {
        throw new Error(predictionData.error || 'Location prediction failed')
      }

      setResult(predictionData)
      setLocationName(predictionData.location_name || fallbackName || `${lat}, ${lon}`)
      await requestAdvisory(predictionData.pollutant_readings || {
        pm25: predictionData.sub_indices?.pm25 ?? 0,
        pm10: predictionData.sub_indices?.pm10 ?? 0,
        no2: predictionData.sub_indices?.no2 ?? 0,
        so2: predictionData.sub_indices?.so2 ?? 0,
        co: predictionData.sub_indices?.co ?? 0,
        o3: predictionData.sub_indices?.o3 ?? 0,
        nh3: predictionData.sub_indices?.nh3 ?? 0,
      })
    } catch (e) {
      setError(e.message || 'Unable to load AQI for the selected location.')
      setResult(null)
    } finally {
      setLoading(false)
    }
  }

  async function handleLocationSelect(item) {
    setSearchQuery(formatLocationLabel(item))
    setSearchResults([])
    setSearchError('')
    await predictLocation(item.latitude, item.longitude, formatLocationLabel(item))
  }

  function handleUseMyLocation() {
    if (!navigator.geolocation) {
      setGeoError('Geolocation is not supported by this browser.')
      return
    }

    setGeoLoading(true)
    setGeoError('')
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGeoLoading(false)
        predictLocation(position.coords.latitude, position.coords.longitude, 'My Location')
      },
      (geoErrorObj) => {
        setGeoLoading(false)
        const message = geoErrorObj.code === 1
          ? 'Location access was denied. Please allow access or use the search mode.'
          : 'Could not determine your location. Please try again.'
        setGeoError(message)
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    )
  }

  function updateReading(key, value) {
    setReadings((r) => ({ ...r, [key]: parseFloat(value) }))
  }

  const displayAqi = result?.ml_predicted_aqi ?? 0
  const category = result?.category ?? '—'
  const color = result?.color ?? '#22d3ee'
  const isManualMode = mode === 'manual'

  return (
    <div className="app-shell">
      <div className="masthead">
        <h1><span className="dot" />AQI GUARDIAN</h1>
        <div className="meta">CPCB · Multi-Location AQI Intelligence · LightGBM Inference Engine</div>
      </div>

      <div className="grid">
        <div className="panel">
          <div className="panel-label"><span>Input Mode</span><span>{mode === 'manual' ? 'Manual' : mode === 'search' ? 'Search' : 'Location'}</span></div>

          <div className="mode-toggle">
            <button
              className={mode === 'manual' ? 'mode-button active' : 'mode-button'}
              onClick={() => setMode('manual')}
            >
              Manual Sensors
            </button>
            <button
              className={mode === 'search' ? 'mode-button active' : 'mode-button'}
              onClick={() => setMode('search')}
            >
              Search Location
            </button>
            <button
              className={mode === 'geo' ? 'mode-button active' : 'mode-button'}
              onClick={() => { setMode('geo'); handleUseMyLocation(); }}
            >
              Use My Location
            </button>
          </div>

          {mode === 'manual' && (
            <>
              {SENSORS.map((s) => (
                <div className="sensor-row" key={s.key}>
                  <label>
                    <span>{s.label} <span style={{ opacity: 0.6 }}>({s.unit})</span></span>
                    <span className="val">{readings[s.key]}</span>
                  </label>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={s.step ?? 1}
                    value={readings[s.key]}
                    onChange={(e) => updateReading(s.key, e.target.value)}
                  />
                </div>
              ))}
              <button className="predict-btn" onClick={predictManual} disabled={loading}>
                {loading ? 'Predicting…' : 'Run Prediction'}
              </button>
            </>
          )}

          {mode === 'search' && (
            <div className="location-search-panel">
              <input
                className="location-search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search city, state, or country"
              />
              {searchLoading && <div className="inline-status">Searching…</div>}
              {searchError && <div className="inline-error">{searchError}</div>}
              {searchResults.length > 0 && (
                <div className="search-results">
                  {searchResults.map((item) => (
                    <button
                      type="button"
                      className="search-result"
                      key={`${item.name}-${item.latitude}-${item.longitude}`}
                      onClick={() => handleLocationSelect(item)}
                    >
                      <span>{item.name}</span>
                      <small>{[item.admin1, item.country].filter(Boolean).join(', ')}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {mode === 'geo' && (
            <div className="location-search-panel">
              <button className="predict-btn" onClick={handleUseMyLocation} disabled={geoLoading}>
                {geoLoading ? 'Finding your location…' : 'Detect My Location'}
              </button>
              {geoError && <div className="inline-error">{geoError}</div>}
            </div>
          )}

          {error && <div className="api-error">{error}</div>}
        </div>

        <div className="panel">
          <div className="panel-label"><span>Predicted Air Quality Index</span><span>{mode === 'manual' ? 'Manual Input' : 'Live Location'}</span></div>

          {locationName && mode !== 'manual' && (
            <div className="location-badge">{locationName}</div>
          )}

          <div className="gauge-wrap">
            <Gauge value={displayAqi} color={color} />
            <div className="gauge-value" style={{ color }}>{displayAqi}</div>
            <div className="gauge-category" style={{ color }}>{category}</div>
          </div>

          <div className="readout-row">
            <span className="k">Source</span>
            <span className="v">{result?.data_source === 'live' ? 'Live Open-Meteo' : 'Manual slider input'}</span>
          </div>
          <div className="readout-row">
            <span className="k">Formula AQI (Ravindiran et al., 2023)</span>
            <span className="v">{result?.formula_aqi ?? '—'}</span>
          </div>
          <div className="readout-row">
            <span className="k">Dominant Pollutant</span>
            <span className="v">{result?.dominant_pollutant?.toUpperCase() ?? '—'}</span>
          </div>

          {result?.sub_indices && (
            <div className="subindex-grid">
              {Object.entries(result.sub_indices).map(([k, v]) => (
                <div className="subindex-cell" key={k}>
                  <div className="name">{k}</div>
                  <div className="num">{v}</div>
                </div>
              ))}
            </div>
          )}

          {modelInfo?.results && (
            <>
              <div className="panel-label" style={{ marginTop: 24 }}>
                <span>Model Benchmark</span><span>±15 AQI tolerance</span>
              </div>
              {Object.entries(modelInfo.results)
                .sort((a, b) => b[1].accuracy_pct - a[1].accuracy_pct)
                .map(([name, r]) => (
                  <div className="model-row" key={name}>
                    <span className={`name ${name === modelInfo.best_model ? 'selected' : ''}`}>
                      {name}{name === modelInfo.best_model ? ' ★' : ''}
                    </span>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{
                          width: `${r.accuracy_pct}%`,
                          background: MODEL_COLORS[name] || '#8b93a1',
                        }}
                      />
                    </div>
                    <span>{r.accuracy_pct}%</span>
                  </div>
                ))}
            </>
          )}

          {result?.data_source === 'live' && (
            <div className="forecast-panel">
              <div className="panel-label" style={{ marginTop: 24 }}>
                <span>5-Day Forecast</span>
                <span>{forecastLoading ? 'Loading' : 'Weather + AQI'}</span>
              </div>

              {forecastLoading ? (
                <div className="ai-insights-card empty-state">Loading 5-day forecast…</div>
              ) : forecastError ? (
                <div className="api-error">{forecastError}</div>
              ) : forecast.length > 0 ? (
                <>
                  <div className="forecast-grid">
                    {forecast.map((day) => (
                      <div className="forecast-card" key={day.date}>
                        <div className="forecast-date">{new Date(day.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</div>
                        <div className="forecast-aqi" style={{ color: day.color }}>{day.predicted_aqi}</div>
                        <div className="forecast-category" style={{ color: day.color }}>{day.category}</div>
                        <div className="forecast-metrics">
                          <span>{day.temperature}°C</span>
                          <span>{day.humidity}%</span>
                          <span>{day.wind_speed} m/s</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="forecast-chart">
                    <ResponsiveContainer width="100%" height={180}>
                      <LineChart data={forecast}>
                        <CartesianGrid stroke="rgba(148,163,184,0.15)" strokeDasharray="3 3" />
                        <XAxis
                          dataKey="date"
                          tickFormatter={(value) => new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                          stroke="#6b7684"
                          tick={{ fill: '#6b7684', fontSize: 11 }}
                        />
                        <YAxis stroke="#6b7684" tick={{ fill: '#6b7684', fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{
                            background: '#11161d',
                            border: '1px solid rgba(34, 211, 238, 0.4)',
                            borderRadius: 8,
                            color: '#e8edf3',
                          }}
                          formatter={(value) => [`${value} AQI`, 'Predicted']}
                          labelFormatter={(value) => new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        />
                        <Line type="monotone" dataKey="predicted_aqi" stroke="#22d3ee" strokeWidth={3} dot={{ fill: '#22d3ee' }} activeDot={{ r: 6 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </>
              ) : (
                <div className="ai-insights-card empty-state">Forecast unavailable for this location.</div>
              )}
            </div>
          )}

          <div className="panel-label" style={{ marginTop: 24 }}>
            <span>AI Insights</span>
            <span>Claude</span>
          </div>

          {advisoryLoading ? (
            <div className="ai-insights-card empty-state">Loading health advisory…</div>
          ) : advisory ? (
            <div className="ai-insights-card">
              <p className="ai-summary">{advisory.summary}</p>
              <div className="ai-section">
                <label>Health risk</label>
                <p>{advisory.health_risk}</p>
              </div>
              <div className="ai-section">
                <label>Recommendations</label>
                <ul className="ai-bullet-list">
                  {advisory.recommendations?.map((item, index) => (
                    <li key={`${item}-${index}`}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="ai-section">
                <label>WHO comparison</label>
                <p>{advisory.who_comparison}</p>
              </div>
            </div>
          ) : (
            <div className="ai-insights-card empty-state">
              AI advisory unavailable. Run a prediction to generate one.
            </div>
          )}

          <div className="footer-note">
            Custom AQI computed via CPCB breakpoint sub-indices (Ravindiran et al., 2023) — the
            worst-performing pollutant's sub-index sets the overall AQI. LightGBM is served as the
            production model for real-time inference; RandomForest, CatBoost, AdaBoost, and
            XGBoost were benchmarked as comparison baselines.
          </div>
        </div>
      </div>

      <ChatWidget />
    </div>
  )
}
