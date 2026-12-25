import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {calculate,parseLocation, nextDates, combineForecast, live} from './src/demo.js'

const model = JSON.parse(readFileSync(new URL('./public/inference.json', import.meta.url)))

test('slider sample uses the exported model and ranks PM2.5 first', () => {
  const values = {pm25:78,pm10:145,no2:55,so2:20,co:1.4,o3:65,nh3:90,temperature:30,humidity:70,wind_speed:2.1}
  const result = calculate(model,values)
  assert.equal(result.formula_aqi,159)
  assert.equal(result.dominant_pollutant,'pm25')
  assert.equal(result.ml_predicted_aqi,159.3)
})
test('decimal readings in every breakpoint gap', () => {
  for (const [key,rows] of Object.entries(model.breakpoints)) {
    rows.slice(1).forEach(([low],i) => {
      const value = (low + rows[i][1])/2
      assert.equal(calculate(model,{[key]:value}).formula_aqi,rows[i][3]+0.5)
    })
  }
})
test('city data ignores missing pollutants and converts CO units', () => {
  const result = parseLocation(model, {current:{carbon_monoxide:1050,ammonia:null},
    hourly:{time:['2026-01-01T01:00','2026-01-01T02:00'],pm2_5:[30,31]}})
  assert.equal(result.formula_aqi,50.5)
  assert.equal(result.forecast[0].category,'Satisfactory')
  assert.equal(result.ml_predicted_aqi,null)
})


const today = '2026-12-25'
const future = nextDates(today)
const weather = {current:{time:today+'T10:30'},daily:{time:[today,...future],
  temperature_2m_max:[30,28,29,31,30,27,25,22],
  temperature_2m_min:[21,20,22,21,22,20,17,15],
  precipitation_probability_max:[30,10,40,0,10,20,30,40],
  wind_speed_10m_max:[8,10,15,8,7,14,15,14]},
  hourly:{time:future.map(d=>d+'T01:00'),relative_humidity_2m:[52,63,41,50,61,78,82]}}
const air = {timestamp:today+'T10:00',forecast:[today,...future.slice(0,4)].map((date,i)=>({date,predicted_aqi:10*i}))}

test('seven future local dates exclude today and cross year and leap boundaries',()=>{
  assert.equal(future.length,7)
  assert.equal(future[0],'2026-12-26')
  assert.equal(future.at(-1),'2027-01-01')
  assert.equal(nextDates('2028-02-28')[0],'2028-02-29')
})
test('both feeds join by city date and a missing interior day stays missing',()=>{
  const {forecast} = combineForecast(model,{...air,forecast:air.forecast.slice(2)},weather)
  assert.equal(forecast[0].predicted_aqi,undefined)
  assert.equal(forecast[0].high,28)
  assert.equal(forecast[1].humidity,63)
  assert.equal(forecast[2].rain,0)
  assert.equal(forecast[3].predicted_aqi,40)
  assert.equal(forecast[4].predicted_aqi,30)
  assert.equal(forecast[6].method,'average')
  assert.equal(forecast[6].wind,14)
})
test('weather matching uses past days, not projected AQI',()=>{
  const w=structuredClone(weather), a=structuredClone(air)
  for(let i=1;i<=20;i++) {
    const date='2026-12-'+String(i).padStart(2,'0')
    const t=i<=10?4:6
    a.forecast.push({date,predicted_aqi:t===4?95:155})
    w.daily.time.push(date)
    for (const k of ['temperature_2m_max','temperature_2m_min','wind_speed_10m_max']) w.daily[k].push(w.daily[k][t+1])
    w.hourly.time.push(date+'T00:00')
    w.hourly.relative_humidity_2m.push(w.hourly.relative_humidity_2m[t])
  }
  const {forecast}=combineForecast(model,a,w)
  assert.equal(forecast[4].method,'weather')
  assert.equal(forecast[4].predicted_aqi,95)
  assert.equal(forecast[6].predicted_aqi,155)
  assert.equal(forecast[6].category,'Moderate')
})
test('partial outages retain available data and never substitute zero for missing AQI',()=>{
  assert.equal(combineForecast(model,null,weather).forecast[1].predicted_aqi,undefined)
  assert.equal(combineForecast(model,air,null).forecast[1].predicted_aqi,20)
  assert.equal(combineForecast(model,{...air,forecast:air.forecast.slice(0,2)},weather).forecast[2].predicted_aqi,undefined)
  assert.throws(()=>combineForecast(model,null,null))
})
test('weather remains when the air endpoint is unavailable',async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    if (url.includes('air-quality')) throw new Error('Temporary failure')
    assert.equal(new URL(url).searchParams.get('forecast_days'),'8')
    return Response.json(weather)
  })
  const result = await live(model,22,75,new AbortController().signal)
  assert.equal(result.forecast.length,7)
  assert.equal(result.missingAir,true)
  assert.equal(result.forecast[6].low,15)
})
