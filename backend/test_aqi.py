import unittest
from unittest.mock import patch

import pandas as pd

import app
from aqi_calculator import BREAKPOINTS, calculate_aqi, sub_index
from forecast_api import fetch_historical_data


class CalculatorTests(unittest.TestCase):
    def test_every_gap(self):
        for name, table in BREAKPOINTS.items():
            for left, right in zip(table, table[1:]):
                midpoint = (left[1] + right[0]) / 2
                with self.subTest(name=name, midpoint=midpoint):
                    self.assertEqual(sub_index(name, midpoint), left[3] + .5)
                    self.assertEqual(sub_index(name, right[0]), right[2])
            self.assertEqual(sub_index(name, 1e5), 600)

    def test_decimal_category(self):
        result = calculate_aqi({"pm25": 30.5, "pm10": 12})
        self.assertEqual(result["aqi"], 50.5)
        self.assertEqual(result["category"], "Satisfactory")
        self.assertEqual(result["dominant_pollutant"], "pm25")


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.client = app.app.test_client()

    def test_invalid(self):
        for bad in [-1, "inf", "NA", True, [], "NaN"]:
            self.assertEqual(self.client.post("/api/predict", json={"pm25":bad}).status_code, 400)
        self.assertEqual(self.client.get("/api/locations/predict?lat=91&lon=0").status_code, 400)

    def test_partial(self):
        data = self.client.post("/api/predict", json={"co":1.05}).get_json()
        self.assertIsNone(data["ml_predicted_aqi"])
        self.assertEqual(data["formula_aqi"], 50.5)

    def test_saved_model(self):
        values = dict(pm25=78, pm10=145, no2=55, so2=20, co=1.4, o3=65, nh3=90,
                      temperature=30, humidity=70, wind_speed=2.1)
        data = self.client.post("/api/predict", json=values).get_json()
        self.assertEqual(data["formula_aqi"], 159)
        self.assertIsInstance(data["ml_predicted_aqi"], float)

    @patch("forecast_api.requests.get")
    def test_missing_ammonia_and_co_units(self, get):
        get.return_value.status_code = 200
        get.return_value.json.return_value = {"hourly": {
            "time":["2026-12-23T01:00"], "ammonia":[None], "carbon_monoxide":[1050]}}
        history = fetch_historical_data(20, 80)
        self.assertEqual(history.aqi.tolist(), [50.5])

    @patch("app.fetch_weather_forecast")
    @patch("app.fetch_historical_data")
    @patch("app.forecast_model")
    def test_recursive_forecast(self, model, history, weather):
        history.return_value = pd.DataFrame({"date":pd.date_range("2026-01-01", periods=8),
                                             "aqi": [10,20,30,40,50,60,70,999]})
        weather.return_value = pd.DataFrame({"date":pd.date_range("2026-01-08", periods=2),
            "temperature_max":26,"temperature_min":12,"humidity":50,"wind_speed":3,"precipitation":0})
        model.predict.side_effect = [[80.0], [122.0]]
        results = self.client.get("/api/forecast?lat=20&lon=80&days=2").get_json()
        self.assertEqual([r["category"] for r in results], ["Satisfactory", "Moderate"])
        self.assertEqual(model.predict.call_args_list[0].args[0].aqi_lag_1.iloc[0], 70)
        self.assertEqual(model.predict.call_args_list[1].args[0].aqi_lag_1.iloc[0], 80)

    @patch("forecast_api.requests.get")
    def test_all_missing(self, get):
        get.return_value.status_code = 200
        get.return_value.json.return_value = {"hourly": {
            "time":["2026-12-23T01:00"], "ammonia":[None]}}
        self.assertIn("error", fetch_historical_data(20, 80))

    def test_empty_chat(self):
        for bad in [{"message":35}, ["hello"], {}]:
            self.assertEqual(self.client.post("/api/chat", json=bad).status_code, 400)
