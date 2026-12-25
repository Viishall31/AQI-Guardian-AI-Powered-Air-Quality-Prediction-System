// Numeric LightGBM regression forests exported by backend/export_demo.py.
export function predict(model, values) {
  if (!model.features) return null
  const row = model.features.map(key => values[key])
  if (!row.every(Number.isFinite)) return null
  let sum = 0
  for (let node of model.trees) {
    while (Array.isArray(node)) {
      node = node[row[node[0]] <= node[1] ? 2 : 3]
    }
    sum += node
  }
  return Number(sum.toFixed(1))
}

function subIndex(table, x) {
  let last = [0, 0]
  for (const [a, b, lo, hi] of table) {
    if (x <= b) {
      const y = x < a
        ? last[1] + (x - last[0]) / (a - last[0]) * (lo - last[1])
        : lo + (x - a) / (b - a) * (hi - lo)
      return Number(y.toFixed(2))
    }
    last = [b, hi]
  }
  return last[1]
}

export function calculate(model, values) {
  const entries = Object.entries(model.breakpoints)
    .filter(([key]) => Number.isFinite(values[key]) && values[key] >= 0)
    .map(([key, table]) => [key, subIndex(table, values[key])])
  if (!entries.length) throw new Error('No pollutant data available for this location.')
  const [key, max] = entries.reduce((a, b) => a[1] >= b[1] ? a : b)
  const aqi = Number(max.toFixed(1))
  const [, , category, color] = model.categories.find(c => aqi <= c[1])
  return {
    formula_aqi: aqi, category, color, dominant_pollutant: key,
    sub_indices: Object.fromEntries(entries), pollutant_readings: values,
    ml_predicted_aqi: predict(model, values),
  }
}

const fields = {
  pm25: 'pm2_5', pm10: 'pm10', no2: 'nitrogen_dioxide', so2: 'sulphur_dioxide',
  co: 'carbon_monoxide', o3: 'ozone', nh3: 'ammonia',
}

function extract(read) {
  const values = {}
  for (const [key, field] of Object.entries(fields)) {
    const v = read(field)
    if (Number.isFinite(v) && v >= 0) values[key] = key === 'co' ? v / 1000 : v
  }
  return values
}

export function parseLocation(model, {current, hourly}) {
  const now = extract(k => current?.[k])
  const result = Object.keys(now).length ? calculate(model, now) : null
  const days = new Map()
  hourly?.time?.forEach((timestamp, i) => {
    const day = timestamp.slice(0, 10)
    if (!days.has(day)) days.set(day, [])
    days.get(day).push(i)
  })
  const forecast = []
  for (const [date, indices] of days) {
    const means = extract(k => {
      const series = indices.map(i => hourly[k]?.[i]).filter(x => Number.isFinite(x) && x >= 0)
      if (series.length < Math.ceil(indices.length * 0.75)) return null
      return series.reduce((sum, x) => sum + x, 0) / series.length
    })
    if (Object.keys(means).length) {
      const day = calculate(model, means)
      forecast.push({date, predicted_aqi: day.formula_aqi, category: day.category})
    }
  }
  return {...result, forecast, timestamp: current?.time}
}

export async function getJson(url, signal, payload) {
  const res = await fetch(url, {signal, ...(payload && {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
  })})
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw new Error(data?.reason || data?.error || 'Service unavailable. Please retry.')
  return data
}

// All dates are calendar dates in the requested city's timezone. Using UTC
// for date arithmetic prevents shifts when the visitor is in another zone.
export function nextDates(today) {
  const start = Date.parse(today + 'T00:00:00Z')
  return Array.from({length: 7}, (_, i) =>
    new Date(start + (i + 1) * 86400000).toISOString().slice(0, 10))
}

function weatherByDate({daily, hourly} = {}) {
  const humidity = new Map()
  hourly?.time?.forEach((time, i) => {
    const date = time.slice(0, 10)
    const value = hourly.relative_humidity_2m?.[i]
    if (!Number.isFinite(value)) return
    if (!humidity.has(date)) humidity.set(date, [])
    humidity.get(date).push(value)
  })
  const days = new Map()
  daily?.time?.forEach((date, i) => {
    const rh = humidity.get(date) || []
    days.set(date, {
      high: daily.temperature_2m_max?.[i], low: daily.temperature_2m_min?.[i],
      code: daily.weather_code?.[i], rain: daily.precipitation_probability_max?.[i],
      wind: daily.wind_speed_10m_max?.[i],
      humidity: rh.length ? Math.round(rh.reduce((a,b) => a+b,0)/rh.length) : null,
    })
  })
  return days
}

// Estimate beyond CAMS coverage from the five recent days most similar
// in high/low temperature, average humidity and peak wind. Scale each
// variable by its local standard deviation with a floor for stable weeks.
function weatherProjector(history) {
  const keys = ['high','low','humidity','wind']
  const complete = row => row && keys.every(k => Number.isFinite(row[k]))
  const rows = history.filter(complete)
  if (rows.length < 14) return () => null
  const scale = keys.map((k,i) => {
    const mean = rows.reduce((s,d) => s + d[k],0) / rows.length
    const sd = Math.sqrt(rows.reduce((s,d) => s + (d[k]-mean)**2,0)/rows.length)
    return Math.max(sd, [2,2,5,3][i])
  })
  return day => {
    if (!complete(day)) return null
    const nearest = rows.map(row => ({
      value:row.predicted_aqi,
      distance:keys.reduce((s,k,i) => s + ((row[k]-day[k])/scale[i])**2,0),
    })).sort((a,b) => a.distance-b.distance).slice(0,5)
    const weight = d => 1 / (1 + d.distance)
    return nearest.reduce((s,d) => s + d.value*weight(d),0)/nearest.reduce((s,d) => s+weight(d),0)
  }
}

export function combineForecast(model, air, weather) {
  const today = (weather?.current?.time || air?.timestamp || weather?.daily?.time?.at(-8))?.slice(0, 10)
  if (!today) throw new Error('No local dates available.')
  const met = weatherByDate(weather || {})
  const dates = nextDates(today)
  const aqi = new Map((air?.forecast || []).map(item => [item.date, item]))
  const project = weatherProjector([...aqi.values()].filter(d=>d.date<today)
    .map(d=>({...d,...met.get(d.date)})))
  const available = dates.filter(d => aqi.has(d))
  const last = available.at(-1)
  const tail = available.slice(-3)
  // Extend only the tail, never fill internal holes or feed estimates back
  // into the mean. A missing or very short forecast stays unavailable.
  const canProject = tail.length === 3 && dates.indexOf(last) - dates.indexOf(tail[0]) === 2
  const mean = canProject ? Number((tail.reduce((s,d) => s+aqi.get(d).predicted_aqi,0)/3).toFixed(1)) : null
  const days = dates.map(date => {
    const row = {date, ...met.get(date)}
    if (aqi.has(date)) return {...row,...aqi.get(date)}
    if (canProject && date > last) {
      const similar = project(row)
      const estimate = similar == null ? mean : Number(similar.toFixed(1))
      return {...row, projected:true, method:similar == null?'average':'weather',
        predicted_aqi:estimate, category:model.categories.find(c => estimate <= c[1])[2]}
    }
    return row
  })
  return {
    ...air, forecast:days, today:met.get(today), weather:weather?.current,
    timestamp: air?.timestamp || weather?.current?.time,
    missingAir: !air?.sub_indices || !available.length,
    missingWeather: !weather?.daily?.time?.length,
  }
}

export async function live(model, lat, lon, signal) {
  const metrics = Object.values(fields).join(',')
  const base = {latitude: lat, longitude: lon, timezone: 'auto', past_days:28}
  const airQuery = new URLSearchParams({...base, current:metrics, hourly:metrics, forecast_days:7})
  const weatherQuery = new URLSearchParams({...base, forecast_days:8, wind_speed_unit:'kmh',
    current:'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code',
    hourly:'relative_humidity_2m',
    daily:'temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max,wind_speed_10m_max'})
  const requestSignal = typeof AbortSignal.any === 'function'
    ? AbortSignal.any([signal, AbortSignal.timeout(16000)].filter(Boolean)) : signal
  const [air, weather] = await Promise.allSettled([
    getJson('https://air-quality-api.open-meteo.com/v1/air-quality?' + airQuery, requestSignal)
      .then(data => parseLocation(model, data)),
    getJson('https://api.open-meteo.com/v1/forecast?' + weatherQuery, requestSignal),
  ])
  signal?.throwIfAborted()
  return combineForecast(model, air.value, weather.value)
}
