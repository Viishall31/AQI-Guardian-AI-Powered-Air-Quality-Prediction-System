import { useEffect, useRef, useState } from 'react'
import { LineChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Gauge, { bands, tint } from './Gauge'
import ChatWidget from './ChatWidget'
import { calculate, getJson, live } from './demo'

const demo = import.meta.env.MODE === 'demo'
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
const sample = Object.fromEntries(SENSORS.map(s => [s.key, s.default]))
const label = key => SENSORS.find(s => s.key === key)?.label
const placeName = (p = {}) => [p.name, p.admin1, p.country].filter(Boolean).join(', ')
const shortDate = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', {day:'numeric', month:'short'})
const paths = {
  wind:'M2 8h11a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M4 16h9a3 3 0 1 1-3 3',
  slider:'M2 6h4m4 0h12M2 18h12m4 0h4M8 4v4m8 8v4M2 12h8m4 0h8m-10-2v4',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  reset:'M3 10a9 9 0 1 1 1 7M3 4v6h6',
  chart:'M3 20V9m6 11V3m6 17v-6m6 6V7',
  pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  code:'m7 7-5 5 5 5m10-10 5 5-5 5M14 3l-4 18',
}
function Icon({name}) {
  return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>
}

function Controls({values, onChange}) {
  return SENSORS.map((s,i) => <div key={s.key}>
    {i === 7 && <h3>Weather</h3>}
    <label className="sensor">
      <span>{s.label} <small>{s.unit}</small></span>
      <input type="range" min={s.min} max={s.max} step={s.step || 1} value={values[s.key]}
        aria-label={s.label} style={{'--progress': 100*(values[s.key]-s.min)/(s.max-s.min)+'%'}}
        onChange={e => onChange({...values, [s.key]: Number(e.target.value)})}/>
      <output>{values[s.key]}</output>
    </label>
  </div>)
}

function Places({choose}) {
  const [query,setQuery] = useState('')
  const [places,setPlaces] = useState([])
  const [message,setMessage] = useState('')
  const current = useRef(0)
  useEffect(() => {
    const ctrl = new AbortController()
    setPlaces([])
    setMessage('')
    const q = query.trim()
    if (q.length < 2) return
    const url = demo ? 'https://geocoding-api.open-meteo.com/v1/search?count=6&name=' : '/api/locations/search?q='
    const id = setTimeout(async () => {
      setMessage('Searching…')
      try {
        const data = await getJson(url+encodeURIComponent(q), ctrl.signal)
        if (ctrl.signal.aborted) return
        const list = demo ? data.results || [] : data
        setPlaces(list)
        setMessage(list.length ? '' : 'No matches. Try another city.')
      } catch {
        if (!ctrl.signal.aborted) setMessage('Search unavailable. Check your connection or use the sliders.')
      }
    }, 400)
    return () => {clearTimeout(id); ctrl.abort()}
  },[query])
  useEffect(() => () => {current.current++}, [])
  function locate() {
    if (!navigator.geolocation) return setMessage('Location unavailable. Search by city instead.')
    const id = ++current.current
    setQuery('')
    setMessage('Finding location…')
    navigator.geolocation.getCurrentPosition(({coords}) => {
      if (current.current !== id) return
      setMessage('')
      choose({latitude: coords.latitude, longitude: coords.longitude, name:'My location'})
    }, () => {
      if (current.current === id) setMessage('Location unavailable. Search by city instead.')
    }, {timeout:10000})
  }
  return <>
    <input className="search" placeholder="Search for a city" aria-label="Search for a city"
      value={query} onChange={e => {current.current++;setQuery(e.target.value)}}/>
    {places.map(p => <button className="place" key={p.latitude+','+p.longitude}
      onClick={() => {setQuery('');choose(p)}}>{placeName(p)}</button>)}
    <p role="status">{message}</p>
    <button className="locate" onClick={locate}><Icon name="pin"/>Use my location</button>
    <p>City searches and selected coordinates are sent to Open-Meteo{!demo && ' and coordinates to OpenStreetMap'}. Readings are model estimates.</p>
  </>
}

function Readout({result,manual,place}) {
  const {formula_aqi:aqi, category, dominant_pollutant:dominant, sub_indices:indices} = result
  const rows = Object.entries(indices).sort((a,b) => b[1]-a[1])
  return <>
    <section className="summary panel">
      <div className="heading"><h2><Icon name="wind"/>Air quality index</h2>
        <span className="badge">{manual ? 'Manual input' : 'Open-Meteo'}</span>
      </div>
      {!manual && <p>{placeName(place)} {result.timestamp?.replace('T',' · ')}</p>}
      <div className="overview">
        <div className="gauge"><Gauge value={aqi} category={category}/></div>
        <div className="stats">
          <div>Dominant pollutant<strong>{label(dominant)}</strong></div>
          <div>{manual ? 'LightGBM estimate' : 'Concentration'}
            <strong>{manual ? result.ml_predicted_aqi ?? 'Unavailable' : Number(result.pollutant_readings[dominant].toFixed(3))}
            <small>{manual ? ' AQI' : dominant === 'co' ? ' mg/m³' : ' µg/m³'}</small></strong>
          </div>
        </div>
      </div>
      <div className="legend">{bands.map(([top,name,color]) =>
        <span key={name} style={{'--band':color}} title={'Up to '+top}>{name}</span>)}</div>
    </section>
    <section className="panel breakdown">
      <div className="heading"><h2><Icon name="chart"/>Pollutant breakdown</h2><small>Sub-index</small></div>
      {rows.map(([key,v]) => <div className="bar" key={key}>
        <span>{label(key)}</span>
        <div><div style={{width:100*v/Math.max(100,aqi)+'%',background:tint(v)}}/></div>
        <b>{Number(v.toFixed(1))}</b>
      </div>)}
    </section>
  </>
}

function Forecast({days}) {
  return <section className="panel">
    <h2>Air quality outlook</h2>
    <p>{demo ? 'Estimated from daily mean concentrations in the CAMS forecast.' : 'Experimental LightGBM forecast trained on synthetic data.'}</p>
    <ResponsiveContainer width="100%" height={175}>
      <LineChart data={days} margin={{top:10,right:28,left:0,bottom:0}}>
        <XAxis dataKey="date" tickFormatter={shortDate} stroke="#aac0d0" fontSize={12}/>
        <YAxis width={38} stroke="#aac0d0" fontSize={12}/>
        <Tooltip labelFormatter={shortDate} contentStyle={{background:'#12222f'}}/>
        <Line dataKey="predicted_aqi" name="AQI" stroke="#53dbdc" strokeWidth={3}/>
      </LineChart>
    </ResponsiveContainer>
    {days.map(d => <p key={d.date}>{shortDate(d.date)} · {d.predicted_aqi} · {d.category}
      {d.temperature != null && ` · ${d.temperature}°C · ${d.humidity}% · ${d.wind_speed} m/s`}</p>)}
  </section>
}

export default function App() {
  const [model,setModel] = useState(null)
  const [info,setInfo] = useState(null)
  const [values,setValues] = useState(sample)
  const [manual,setManual] = useState(true)
  const [place,setPlace] = useState(null)
  const [result,setResult] = useState(null)
  const [error,setError] = useState('')
  const [forecastError,setForecastError] = useState('')
  const [advice,setAdvice] = useState(null)
  const [attempt,retry] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    setError('')
    getJson(demo ? './inference.json' : '/api/model-info',ctrl.signal).then(data => {
      if (demo) setModel(data)
      setInfo(demo ? data.benchmark : data)
    }).catch(() => {if (demo && !ctrl.signal.aborted) setError('Could not load model data.')})
    return () => ctrl.abort()
  },[attempt])
  useEffect(() => {
    const ctrl = new AbortController()
    const {signal} = ctrl
    setError('')
    setForecastError('')
    setAdvice(null)
    setResult(null)
    if ((demo && !model) || (!manual && !place)) return
    async function run() {
      try {
        if (manual) {
          const data = demo ? calculate(model, values) : await getJson('/api/predict',signal,values)
          if (!signal.aborted) setResult(data)
          return
        }
        const {latitude:lat,longitude:lon} = place
        const coords = new URLSearchParams({lat,lon})
        const data = demo ? await live(model,lat,lon,signal) : await getJson('/api/locations/predict?'+coords,signal)
        if (signal.aborted) return
        setResult(data)
        if (!demo) {
          try {
            const forecast = await getJson('/api/forecast?'+coords,signal)
            if (!signal.aborted) setResult({...data,forecast})
          } catch {
            if (!signal.aborted) setForecastError('Forecast unavailable for this location.')
          }
        }
      } catch {
        if (!signal.aborted) setError(manual ? 'Prediction unavailable. Check the Flask server.' : 'Unable to load city data. Try again or use manual inputs.')
      }
    }
    run()
    return () => ctrl.abort()
  },[model,manual,values,place,attempt])
  const active = manual || Boolean(place)
  return <>
    <header><div className="wrap">
      <div className="brand"><Icon name="wind"/>AQI Guardian</div>
      <a href="https://github.com/Viishall31/AQI-Guardian-AI-Powered-Air-Quality-Prediction-System"><Icon name="code"/>GitHub</a>
    </div></header>
    <main className="wrap">
      <div className="intro">
        <div><h1>Air quality dashboard</h1>
          <p>{manual ? 'Adjust the sensor readings to see how each pollutant affects the AQI.' : 'Explore estimated air quality by city or current location.'}</p>
        </div>
        <nav aria-label="Data source">
          <button aria-pressed={manual} onClick={() => {if (!manual) {setResult(null); setManual(true)}}}><Icon name="slider"/>Manual</button>
          <button aria-pressed={!manual} onClick={() => {if (manual) {setResult(null); setManual(false)}}}><Icon name="search"/>Location</button>
        </nav>
      </div>
      <div className="layout">
        <div>
          <section className="panel controls">
            <div className="heading"><h2><Icon name={manual?'slider':'pin'}/>{manual?'Sensor readings':'Find a location'}</h2>
              {manual && <button className="reset" onClick={() => setValues(sample)}><Icon name="reset"/>Reset</button>}
            </div>
            {manual ? <Controls values={values} onChange={setValues}/> : <Places choose={setPlace}/>}
          </section>
          {!demo && result && <section className="panel">
            <button className="locate" onClick={async () => {
              const source = result
              setAdvice({source,pending:true})
              try {
                const data = await getJson('/api/advisory',undefined,result.pollutant_readings)
                setAdvice({...data.advisory,source})
              } catch {setAdvice({source,summary:'Advisory unavailable.'})}
            }}>Get advisory</button>
            {advice?.source === result && <p>{advice.pending?'Loading…':[advice.summary, advice.health_risk, ...(advice.recommendations || []), advice.who_comparison].join(" ")}</p>}
          </section>}
        </div>
        <div aria-live="polite">
          {error ? <section className="panel">{error} <button className="reset" onClick={() => retry(n => n+1)}>Retry</button></section>
          : result ? <Readout {...{result,manual,place}}/>
          : <section className="panel">{active?'Loading estimate…':'Choose a location to view its AQI.'}</section>}
          {result?.forecast?.length > 0 && <Forecast days={result.forecast}/>}
          {forecastError && <p>{forecastError}</p>}
        </div>
      </div>
      <details className="panel"><summary>How AQI Guardian calculates the score</summary>
        <p>The highest pollutant sub-index determines the gauge and its category. The project uses an extended 0–600 scale. Instant readings and daily means are approximations, not official station AQI.</p>
        <p>LightGBM estimates the formula from ten inputs. These benchmarks use synthetic samples. They measure agreement with the formula and do not establish real-world accuracy.</p>
        {info?.results && <table><thead><tr><th>Model</th><th>MAE</th><th>R²</th></tr></thead>
          <tbody>{Object.entries(info.results).map(([name,m]) => <tr key={name}><td>{name}</td><td>{m.mae}</td><td>{m.r2}</td></tr>)}</tbody>
        </table>}
      </details>
      <footer>Educational estimates · Location data from <a href="https://open-meteo.com/">Open-Meteo</a>, CAMS and GeoNames{!demo && ' · © OpenStreetMap contributors'}</footer>
      {!demo && <ChatWidget/>}
    </main>
  </>
}
