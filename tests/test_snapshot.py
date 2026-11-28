import hashlib
import json
import runpy
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"


def load(path):
    return json.loads(path.read_bytes())


def test_manifest():
    files = load(DATA / "manifest.json")["files"]
    assert set(files) == {
        "events.json", "reference.json", "events_enriched.csv",
        "usgs_raw.csv", "plates.geojson", "boundaries.geojson",
    }
    for name, entry in files.items():
        data = (DATA / name).read_bytes()
        assert len(data) == entry["sizeBytes"], name
        assert hashlib.sha256(data).hexdigest() == entry["sha256"], name


@pytest.mark.parametrize("fixture", [None, "parity_fixture", "edge_cases_fixture"])
def test_python_reference(fixture):
    build = runpy.run_path(str(ROOT / "scripts/build_reference.py"))["build_reference"]
    if fixture:
        case = load(ROOT / "tests" / f"{fixture}.json")
        events, expected = case["events"], case["expected"]
    else:
        events, expected = load(DATA / "events.json"), load(DATA / "reference.json")
        assert len(events) == len({row["id"] for row in events}) == 1901
    assert build(events) == expected
