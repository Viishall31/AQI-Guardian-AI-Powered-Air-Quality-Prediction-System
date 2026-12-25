// Numeric LightGBM regression forests exported by backend/export_demo.py.
export function predict(model, values) {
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
  const result = calculate(model, extract(k => current?.[k]))
  const days = new Map()
  hourly?.time?.forEach((timestamp, i) => {
    const day = timestamp.slice(0, 10)
    if (!days.has(day)) days.set(day, [])
    days.get(day).push(i)
  })
  const forecast = []
  for (const [date, indices] of days) {
    const means = extract(k => {
      const series = indices.map(i => hourly[k]?.[i]).filter(Number.isFinite)
      return series.reduce((sum, x) => sum + x, 0) / series.length
    })
    if (Object.keys(means).length) {
      const day = calculate(model, means)
      forecast.push({date, predicted_aqi: day.formula_aqi, category: day.category})
    }
  }
  return {...result, forecast, timestamp: current.time}
}

export async function getJson(url, signal, payload) {
  const res = await fetch(url, {signal, ...(payload && {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
  })})
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw new Error(data?.reason || data?.error || 'Service unavailable. Please retry.')
  return data
}

export async function live(model, lat, lon, signal) {
  const metrics = Object.values(fields).join(',')
  const query = new URLSearchParams({latitude: lat, longitude: lon, current: metrics,
    hourly: metrics, timezone: 'auto', forecast_days: 5})
  return parseLocation(model, await getJson('https://air-quality-api.open-meteo.com/v1/air-quality?' + query, signal))
}
