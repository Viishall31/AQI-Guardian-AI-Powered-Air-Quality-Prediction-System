import { useEffect, useRef, useState } from 'react'
import { Outlook, Weather } from './Outlook'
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
const indore = {name:'Indore', admin1:'Madhya Pradesh', country:'India', latitude:22.72, longitude:75.86}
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
  return <div className="cities">
    <div className="lookup"><Icon name="search"/>
    <input className="search" placeholder="Search for a city" aria-label="Search for a city"
      value={query} onChange={e => {current.current++;setQuery(e.target.value)}}/>
    {places.length>0 && <div className="choices">{places.map(p => <button className="place" key={p.latitude+','+p.longitude}
      onClick={() => {current.current++;setQuery('');choose(p)}}>{placeName(p)}</button>)}</div>}</div>

    <button className="locate" onClick={locate}><Icon name="pin"/>Use my location</button>
    {message && <p role="status">{message}</p>}
  </div>
}

function Readout({result,manual}) {
  const {formula_aqi:aqi, category, dominant_pollutant:dominant, sub_indices:indices} = result
  if (!indices) return <section className="panel">Current AQI unavailable.</section>
  return <>
    <section className="summary panel">
      <div className="heading"><h2><Icon name="wind"/>Air quality index</h2>
        <span className="badge">{manual ? 'Manual input' : 'Open-Meteo'}</span>
      </div>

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
  </>
}

function Breakdown({result}) {
  const rows = Object.entries(result.sub_indices).sort((a,b) => b[1]-a[1])
  const aqi = result.formula_aqi
  return <section className="panel breakdown">
      <div className="heading"><h2><Icon name="chart"/>Pollutant breakdown</h2><small>Sub-index</small></div>
      {rows.map(([key,v]) => <div className="bar" key={key}>
        <span>{label(key)}</span>
        <div><div style={{width:100*v/Math.max(100,aqi)+'%',background:tint(v)}}/></div>
        <b>{Number(v.toFixed(1))}</b>
      </div>)}
    </section>
}

export default function App() {
  const [model,setModel] = useState(null)
  const [info,setInfo] = useState(null)
  const [values,setValues] = useState(sample)
  const [manual,setManual] = useState(false)
  const [count,setCount] = useState(7)
  const [place,setPlace] = useState(indore)
  const [result,setResult] = useState(null)
  const [error,setError] = useState('')
  const [advice,setAdvice] = useState(null)
  const [attempt,retry] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    setError('')
    getJson(demo ? './inference.json' : '/api/model-info',ctrl.signal).then(data => {
      if (!ctrl.signal.aborted) setModel(data)
      setInfo(demo ? data.benchmark : data)
    }).catch(() => {if (!ctrl.signal.aborted) setError('Could not load model data.')})
    return () => ctrl.abort()
  },[attempt])
  useEffect(() => {
    const ctrl = new AbortController()
    const {signal} = ctrl
    setError('')
    setAdvice(null)
    setResult(null)
    if (!model) return
    async function run() {
      try {
        if (manual) {
          const data = demo ? calculate(model, values) : await getJson('/api/predict',signal,values)
          if (!signal.aborted) setResult(data)
          return
        }
        const {latitude:lat,longitude:lon} = place
        const data = await live(model,lat,lon,signal)
        if (!signal.aborted) setResult(data)
      } catch {
        if (!signal.aborted) setError(manual ? 'Prediction unavailable. Check the Flask server.' : 'Unable to load city data. Try again or use manual inputs.')
      }
    }
    run()
    return () => ctrl.abort()
  },[model,manual,values,place,attempt])
  const refresh = () => retry(n => n+1)
  const status = error ? <section className="panel" role="alert">{error} <button className="reset" onClick={refresh}>Retry</button></section>
    : !result ? <section className="panel" role="status">{manual?'Loading estimate…':'Loading air quality and weather…'}</section> : null
  return <>
    <header><div className="wrap">
      <div className="brand"><Icon name="wind"/>AQI Guardian</div>
      <a href="https://github.com/Viishall31/AQI-Guardian-AI-Powered-Air-Quality-Prediction-System"><Icon name="code"/>GitHub</a>
    </div></header>
    <main className="wrap">
      <div className="intro">
        <div><h1>{manual ? "Air quality dashboard" : place.name}</h1>
          <p>{manual ? 'Adjust the sensor readings to see how each pollutant affects the AQI.' : [place.admin1,place.country,result?.timestamp?.replace('T',' · ')].filter(Boolean).join(' · ') || 'Local air quality and weather'}</p>
        </div>
        <nav aria-label="Data source">
          <button aria-pressed={manual} onClick={() => {if (!manual) {setResult(null); setManual(true)}}}><Icon name="slider"/>Manual</button>
          <button aria-pressed={!manual} onClick={() => {if (manual) {setResult(null); setManual(false)}}}><Icon name="search"/>Location</button>
        </nav>
      </div>
      {manual ? <div className="layout">
        <section className="panel controls">
          <div className="heading"><h2><Icon name="slider"/>Sensor readings</h2>
            <button className="reset" onClick={() => setValues(sample)}><Icon name="reset"/>Reset</button>
          </div>
          <Controls values={values} onChange={setValues}/>
        </section>
        <div aria-live="polite">{status || <>
          <Readout result={result} manual/>
          <Breakdown result={result}/>
        </>}</div>
      </div> : <>
        <Places choose={p=>{setResult(null);setPlace(p)}}/>
        {status || <>
          <div className="current-pair">
            <Readout result={result} manual={false}/>
            <Weather result={result}/>
          </div>
          <Outlook result={result} count={count} onCount={setCount} onRetry={refresh}/>
          {result.sub_indices && <Breakdown result={result}/>}
        </>}
        <p className="source-note">City searches and selected coordinates go to Open-Meteo. Device location is only used when you request it.</p>
      </>}
          {!demo && result?.sub_indices && <section className="panel">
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
