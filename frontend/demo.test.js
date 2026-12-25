import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {calculate,parseLocation} from './src/demo.js'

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
