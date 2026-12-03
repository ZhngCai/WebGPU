"""Coverage and dimension comparisons are independent of the source grade."""

import json
import math
from collections import defaultdict

from source_review import assert_private, iso_date, public_url

METRICS = {"extentX", "extentY", "extentZ", "storeyCount", "elevation", "height",
           "nextStoreySpacing", "overallWidth", "overallHeight", "wallThickness"}


def summarize(records, is_ifc):
    scopes = defaultdict(list)
    for record in records.values():
        for key in {record.get("storey"), record["id"], *record.get("spaces", [])} - {None}:
            scopes[key].append(record)

    def counts(items):
        def total(flag):
            return sum(bool(item.get(flag)) for item in items)

        return {
            "elements": total("element"), "rendered": total("rendered"),
            "spaces": total("space") if is_ifc else None, "outlines": total("outline") if is_ifc else None,
            "walls": total("wall") if is_ifc else None, "doors": total("door") if is_ifc else None,
            "windows": total("window") if is_ifc else None, "styled": total("styled"), "textured": total("textured"),
        }

    def scope(record, items):
        bounds = record.get("bounds")
        metrics = {key: record[key] for key in ("elevation", "height", "nextStoreySpacing") if key in record}
        if bounds is not None:
            metrics.update({key: bounds[1][axis] - bounds[0][axis] for axis, key in
                            enumerate(("extentX", "extentY", "extentZ"))})
        return {"counts": counts(items), "metrics": metrics}

    return {key: scope(record, scopes[key]) for key, record in records.items()
            if record.get("storeyRecord") or record.get("space")}, counts(records.values())


def compare_measurements(path, review, scopes):
    if not path:
        return []
    assert_private(path)
    raw = json.loads(path.read_text(encoding="utf-8"))
    if raw.get("buildingId") != review["buildingId"] or raw.get("version") != review["version"]:
        raise ValueError("Measurements do not match the building and model version.")
    rows = []
    seen = set()
    for item in raw["measurements"]:
        key = (item["scope"], item["metric"])
        if key in seen or key[1] not in METRICS or not isinstance(key[0], str):
            raise ValueError("Use one measurement of a supported metric per object.")
        seen.add(key)
        source = item["source"]
        if not isinstance(source, str) or not source.strip() or not isinstance(item["method"], str) or not item["method"].strip():
            raise ValueError("Each measurement needs a source and its matching definition/method.")
        if "url" in item:
            url = public_url(item["url"])
            if url.query or url.fragment:
                raise ValueError("Do not publish signed or private measurement URLs.")
        iso_date(item["date"])
        unit = item["unit"]
        raw_value = item["value"]
        if type(raw_value) not in {int, float} or not math.isfinite(raw_value):
            raise ValueError("Measurement must be a finite number.")
        if key[1] == "storeyCount":
            if unit != "count" or raw_value < 0 or raw_value != int(raw_value):
                raise ValueError("Storey count requires a nonnegative integer and the count unit.")
            measured = raw_value
        else:
            if unit not in {"m", "cm", "mm"} or (key[1] != "elevation" and raw_value <= 0):
                raise ValueError("Dimensions must be positive with explicit m, cm or mm units.")
            measured = raw_value * {"m": 1, "cm": .01, "mm": .001}[unit]
        reference = item["reference"]
        if reference not in {"as-built-measurement", "reference-only"}:
            raise ValueError("Mark the datum as as-built-measurement or reference-only.")
        model = scopes.get(key[0], {}).get("metrics", {}).get(key[1])
        delta = abs(model - measured) if model is not None and reference == "as-built-measurement" else None
        relative = delta / abs(measured) if delta is not None and measured else None
        rows.append({
            **{field: item[field] for field in ("scope", "metric", "unit", "value", "source", "date", "method", "reference")},
            **({"url": item["url"]} if "url" in item else {}),
            "model": model, "referenceValue": measured, "absoluteError": delta, "relativeError": relative,
            "status": "compared" if delta is not None else "unverified",
        })
    return rows
