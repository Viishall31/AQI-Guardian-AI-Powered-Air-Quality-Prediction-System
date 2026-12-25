import { LineChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from 'recharts'
import { tint } from './Gauge'

const fmt = (n, unit = '') => Number.isFinite(n) ? Math.round(n) + unit : '—'
const localDate = (d, options) => new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{...options,timeZone:'UTC'})
const shortDate = d => localDate(d,{day:'numeric',month:'short'})
const weekday = d => localDate(d,{weekday:'short'})

function condition(code) {
  if (!Number.isFinite(code)) return ['Unavailable','unknown']
  if (code === 0) return ['Clear','sun']
  if (code === 1) return ['Mostly clear','part']
  if (code === 2) return ['Partly cloudy','part']
  if (code === 3) return ['Overcast','cloud']
  if (code === 45 || code === 48) return ['Fog','fog']
  if (code >= 95) return ['Thunderstorms','storm']
  if ([71,73,75,77,85,86].includes(code)) return ['Snow','snow']
  if ([56,57,66,67].includes(code)) return ['Freezing rain','rain']
  if (code >= 80) return ['Showers','rain']
  if (code >= 61) return ['Rain','rain']
  if (code >= 51) return ['Drizzle','rain']
  return ['Unavailable','unknown']
}

function Sky({code}) {
  const [,kind] = condition(code)
  return <svg className="sky" viewBox="0 0 64 54" aria-hidden="true" fill="none" strokeLinecap="round" strokeWidth="3">
    {['sun','part'].includes(kind) && <g transform={kind==='part'?'translate(0 -2) scale(.78)':'translate(8 3)'}>
      <circle cx="24" cy="24" r="13" fill="#ffcc5a"/>
      {Array.from({length:8},(_,i)=><path key={i} d="M24 2v4" stroke="#ffdb80" transform={`rotate(${i*45} 24 24)`}/>)}
    </g>}
    {!['sun','unknown'].includes(kind) && <path fill="#c3d9ed"
      d="M14 39a10 10 0 0 1 1-20 16 16 0 0 1 31-1 11 11 0 1 1 3 21Z"/>}
    {kind==='rain' && <path stroke="#55c9ff" d="M21 43l-3 6m15-6-3 6m15-6-3 6"/>}
    {kind==='fog' && <path stroke="#95b4ca" d="M11 44h41M20 50h25"/>}
    {kind==='storm' && <path fill="#ffd365" d="M30 29h10l-6 10h7L25 54l4-12h-7Z"/>}
    {kind==='snow' && <path stroke="white" d="M22 46h.1M32 50h.1M42 46h.1"/>}
    {kind==='unknown' && <path stroke="#91a4b4" d="M26 28h12"/>}
  </svg>
}

export function Weather({result}) {
  const now = result.weather || {}
  const today = result.today || {}
  return <section className="panel current-weather">
    <div className="heading"><h2>Current weather</h2><small>{now.time?.slice(11,16)} local time</small></div>
    <div className="now">
      <Sky code={now.weather_code}/>
      <div><strong>{fmt(now.temperature_2m,'°C')}</strong>{condition(now.weather_code)[0]}</div>
      <div className="highlow">High {fmt(today.high,'°')}<br/>Low {fmt(today.low,'°')}</div>
    </div>
    <div className="weather-stats">
      <div>Humidity<b>{fmt(now.relative_humidity_2m,'%')}</b></div>
      <div>Wind<b>{fmt(now.wind_speed_10m,' km/h')}</b></div>
      <div>Precip. today<b>{fmt(today.rain,'%')}</b></div>
    </div>
  </section>
}

export function Outlook({result, count, onCount, onRetry}) {
  const days = result.forecast.slice(0,count)
  const hasProjection = days.some(d=>d.projected)
  const weatherMatch = days.some(d=>d.method==='weather')
  const average = days.some(d=>d.method==='average')
  const missing = result.missingAir || result.missingWeather
  const chart = days.map((d,i)=>({...d, modeled:d.projected ? null : d.predicted_aqi,
    projection:d.projected || days[i+1]?.projected ? d.predicted_aqi : null}))
  return <section className="panel outlook" aria-label="AQI and weather forecast">
    <div className="heading">
      <div><h2>AQI &amp; weather forecast</h2>
        <small>Tomorrow through {shortDate(days.at(-1).date)} · Local dates</small>
      </div>
      <nav aria-label="Forecast length">
        {[5,7].map(n=><button key={n} aria-pressed={count===n} onClick={()=>onCount(n)}>{n} days</button>)}
      </nav>
    </div>
    {missing && <p role="status">{result.missingAir?'Some air quality readings are unavailable. ':''}
      {result.missingWeather?'Weather data unavailable. ':''}<button className="reset" onClick={onRetry}>Retry</button></p>}
    <div className="week" style={{'--days':count}}>
      {days.map(d=>{
        const color = Number.isFinite(d.predicted_aqi) ? tint(d.predicted_aqi) : '#9aabba'
        return <article className="day" key={d.date} style={{'--aqi':color}}>
          <time dateTime={d.date}><b>{weekday(d.date)}</b> {shortDate(d.date)}</time>
          <div className="sky-row">
            <Sky code={d.code}/><div><div className="temperatures">{fmt(d.high,'°')} <span>{fmt(d.low,'°')}</span></div>
            <span className="condition">{condition(d.code)[0]}</span></div>
          </div>
          <div className="day-score">
            <b>{d.predicted_aqi ?? '—'} <small>AQI</small></b>
            <span>{d.category || 'Unavailable'}</span>
            {d.projected && <em>Projection</em>}
          </div>
          <div className="daily-metrics">
            <div><span>Precip.</span> {fmt(d.rain,'%')}</div>
            <div><span>Humidity</span> {fmt(d.humidity,'%')}</div>
            <div><span>Wind</span> {fmt(d.wind,' km/h')}</div>
          </div>
        </article>
      })}
    </div>
    {hasProjection && <p className="source-note">Beyond the pollution forecast, AQI projections use {weatherMatch && 'the five most similar days of weather from the past four weeks'}{weatherMatch && average && ' or '}{average && 'the last three forecast days’ average when history is incomplete'}. These estimates are experimental.</p>}
    <p className="source-note">Daily high and low in °C, maximum precipitation probability, mean humidity and peak wind. AQI uses daily mean CAMS pollutant levels.</p>
    {chart.some(d=>Number.isFinite(d.modeled)) && <details className="trend">
      <summary>View AQI trend</summary>
      <ResponsiveContainer width="100%" height={175}>
        <LineChart data={chart} margin={{top:12,right:28,left:0,bottom:0}}>
          <CartesianGrid vertical={false} stroke="#273846"/>
          <XAxis dataKey="date" tickFormatter={shortDate} stroke="#aac0d0" fontSize={12}/>
          <YAxis width={38} stroke="#aac0d0" fontSize={12}/>
          <Tooltip labelFormatter={shortDate} contentStyle={{background:'#12222f'}}/>
          <Line dataKey="modeled" name="Forecast AQI" stroke="#53dbdc" strokeWidth={3}/>
          {hasProjection && <Line dataKey="projection" name="Projected AQI"
            strokeDasharray="5 4" stroke="#ffd263" strokeWidth={2}/>}
        </LineChart>
      </ResponsiveContainer>
    </details>}
  </section>
}
