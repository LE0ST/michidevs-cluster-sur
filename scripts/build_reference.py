
import json
import hashlib
import math

from pathlib import Path
from collections import Counter
from statistics import mean

DATA_DIR = Path(__file__).resolve().parent.parent / "data"

PROTECTED_FIELDS = [
    "id", "timeUtc", "lat", "lon", "depthKm",
    "mag", "magType", "place", "type"
]

NUMERIC_FIELDS = {"lat", "lon", "depthKm", "mag"}


def sha256_json(value, sort_keys=False):
    payload = json.dumps(
        value,
        sort_keys=sort_keys,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False
    )

    return hashlib.sha256(
        payload.encode("utf-8")
    ).hexdigest()


def canonicalize_record(event):
    record = []

    for field in PROTECTED_FIELDS:
        value = event[field]

        if field in NUMERIC_FIELDS and value is not None:
            value = f"{float(value):.6f}"

            if value == "-0.000000":
                value = "0.000000"

        record.append(value)

    return record


def records_hash(events):
    ids = [event["id"] for event in events]

    if len(ids) != len(set(ids)):
        raise ValueError("IDs duplicados")

    ordered = sorted(events, key=lambda event: event["id"])

    return sha256_json([
        canonicalize_record(event)
        for event in ordered
    ])


def magnitude_category(mag):
    if mag < 4.5:
        raise ValueError("Magnitud fuera del rango")
    if mag < 5:
        return "4.5-4.9"
    if mag < 6:
        return "5.0-5.9"
    if mag < 7:
        return "6.0-6.9"
    if mag < 8:
        return "7.0-7.9"

    return "8.0+"


def depth_category(depth):
    if depth < 70:
        return "shallow"
    if depth < 300:
        return "intermediate"

    return "deep"


def build_reference(events):

    if not events:
        raise ValueError("Catálogo vacío")

    monthly = Counter()

    magnitudes = {
        "4.5-4.9": 0,
        "5.0-5.9": 0,
        "6.0-6.9": 0,
        "7.0-7.9": 0,
        "8.0+": 0
    }

    depths = {
        "shallow": 0,
        "intermediate": 0,
        "deep": 0
    }

    for event in events:

        if not event["id"]:
            raise ValueError("ID vacío")

        for field in NUMERIC_FIELDS:
            if not math.isfinite(event[field]):
                raise ValueError(f"Valor inválido: {field}")

        monthly[event["timeUtc"][:7]] += 1

        magnitudes[
            magnitude_category(event["mag"])
        ] += 1

        depths[
            depth_category(event["depthKm"])
        ] += 1

    aggregates = {
        "totalEvents": len(events),
        "monthlyCounts": dict(sorted(monthly.items())),
        "magnitudeCounts": magnitudes,
        "depthCounts": depths
    }

    mag_values = [event["mag"] for event in events]
    depth_values = [event["depthKm"] for event in events]

    return {
        "schemaVersion": "1.0",
        **aggregates,
        "statistics": {
            "minMagnitude": min(mag_values),
            "maxMagnitude": max(mag_values),
            "meanMagnitude": round(mean(mag_values), 4),
            "minDepthKm": min(depth_values),
            "maxDepthKm": max(depth_values),
            "meanDepthKm": round(mean(depth_values), 4)
        },
        "integrity": {
            "algorithm": "SHA-256",
            "canonicalizationVersion": "1.0",
            "recordsHash": records_hash(events),
            "aggregatesHash": sha256_json(
                aggregates, sort_keys=True
            )
        }
    }


def main():

    with open(DATA_DIR / "events.json", encoding="utf-8") as f:
        events = json.load(f)

    reference = build_reference(events)

    output = DATA_DIR / "reference_rebuilt.json"

    with open(output, "w", encoding="utf-8") as f:
        json.dump(
            reference,
            f,
            indent=2,
            ensure_ascii=False,
            allow_nan=False
        )

    print("Total de eventos:", reference["totalEvents"])
    print("Referencia generada:", output)


if __name__ == "__main__":
    main()
