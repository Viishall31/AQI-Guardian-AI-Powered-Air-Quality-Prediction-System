"""Export trusted, locally trained numerical LightGBM trees for the browser."""
import json
from pathlib import Path

import joblib

from aqi_calculator import BREAKPOINTS, CATEGORIES

ROOT = Path(__file__).resolve().parent


def compact(node):
    if "leaf_value" in node:
        return node["leaf_value"]
    assert node["decision_type"] == "<="
    return [node["split_feature"], node["threshold"],
            compact(node["left_child"]), compact(node["right_child"])]


def export():
    model = joblib.load(ROOT / "aqi_model.joblib")
    dump = model.booster_.dump_model()
    data = {
        "features": dump["feature_names"],
        "trees": [compact(tree["tree_structure"]) for tree in dump["tree_info"]],
        "breakpoints": BREAKPOINTS, "categories": CATEGORIES,
        "benchmark": json.loads((ROOT / "model_comparison.json").read_text()),
    }
    dest = ROOT.parent / "frontend" / "public" / "inference.json"
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False))


if __name__ == "__main__":
    export()
