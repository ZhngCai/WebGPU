"""Pack public Overpass JSON for the Kexing campus. See public/kexing/ATTRIBUTION.md."""

import argparse
import json
from pathlib import Path

CAMPUS = 435010330
NAMED_MASSINGS = {456347491, 456347492, 456347494, 533912152, 533912153, 533912154}
BOUNDS = [113.9363, 22.5489, 113.9412, 22.5532]
ORIGIN = [113.93865, 22.55105]
ROAD_WIDTH = {
    "primary": 10, "secondary": 8, "tertiary": 7, "residential": 5,
    "unclassified": 5, "service": 4, "pedestrian": 3, "footway": 1.6,
    "path": 1.6, "living_street": 5, "steps": 1.6, "cycleway": 2,
}


def positive_number(value):
    try:
        number = float(str(value).removesuffix(" m"))
        return number if 0 < number < 500 else None
    except ValueError:
        return None


def in_extent(point):
    return BOUNDS[0] <= point[0] <= BOUNDS[2] and BOUNDS[1] <= point[1] <= BOUNDS[3]


def clip_segment(a, b):
    start, end = 0, 1
    for axis in range(2):
        low, high = BOUNDS[axis], BOUNDS[axis + 2]
        delta = b[axis] - a[axis]
        if delta == 0:
            if not low <= a[axis] <= high:
                return []
            continue
        first, last = sorted(((low - a[axis]) / delta, (high - a[axis]) / delta))
        start, end = max(start, first), min(end, last)
    return [[round(x + (y - x) * t, 7) for x, y in zip(a, b)] for t in (start, end)] if start < end else []


def clip_polygon(points):
    for axis, edge, sign in ((0, BOUNDS[0], 1), (0, BOUNDS[2], -1), (1, BOUNDS[1], 1), (1, BOUNDS[3], -1)):
        output = []
        for a, b in zip(points[-1:] + points[:-1], points):
            inside_a, inside_b = sign * (a[axis] - edge) >= 0, sign * (b[axis] - edge) >= 0
            if inside_a != inside_b:
                t = (edge - a[axis]) / (b[axis] - a[axis])
                output.append([round(x + (y - x) * t, 7) for x, y in zip(a, b)])
            if inside_b:
                output.append(b)
        points = output
    return points


def compact(entry):
    tags = entry.get("tags", {})
    return {
        "id": f"{entry['type']}/{entry['id']}",
        **({"name": tags["name"]} if "name" in tags else {}),
        **({"nameEn": tags["name:en"]} if "name:en" in tags else {}),
    }


def extract(snapshots):
    ways = {e["id"]: e for snapshot in snapshots for e in snapshot["elements"] if e["type"] == "way"}
    features = []
    boundary = None
    for way in sorted(ways.values(), key=lambda item: item["id"]):
        tags = way.get("tags", {})
        points = [[p["lon"], p["lat"]] for p in way.get("geometry", ()) if p and "lon" in p]
        if len(points) < 2:
            continue
        item = compact(way)
        if way["id"] == CAMPUS:
            boundary = {**item, "points": points}
        elif tags.get("highway") in ROAD_WIDTH and tags.get("location") != "underground" and not tags.get("tunnel"):
            for i, a in enumerate(points[:-1]):
                segment = clip_segment(a, points[i + 1])
                if segment:
                    features.append({
                        **item, "kind": "road", "segment": i, "points": segment,
                        "width": ROAD_WIDTH[tags["highway"]],
                    })
        elif len(points) >= 4 and points[0] == points[-1]:
            item["points"] = points[:-1]
            if tags.get("building") or tags.get("building:part"):
                if not any(in_extent(p) for p in points) or tags.get("location") == "underground" or tags.get("layer") == "-1":
                    continue
                fields = {
                    "height": positive_number(tags.get("height")),
                    "minHeight": positive_number(tags.get("min_height")),
                    "levels": positive_number(tags.get("building:levels")),
                    "material": tags.get("building:material"),
                }
                features.append({
                    **item, "kind": "building", "campus": way["id"] in NAMED_MASSINGS,
                    **{key: value for key, value in fields.items() if value is not None},
                })
                continue
            item["points"] = clip_polygon(item["points"])
            if len(item["points"]) < 3:
                continue
            if tags.get("natural") == "water":
                features.append({**item, "kind": "water"})
            elif tags.get("amenity") == "parking":
                if tags.get("parking") not in {"underground", "multi-storey"} and tags.get("location") != "underground":
                    features.append({**item, "kind": "parking"})
            elif tags.get("leisure") in {"park", "garden"} or tags.get("landuse") == "grass":
                features.append({**item, "kind": "green"})

    if not boundary or len([f for f in features if f.get("campus")]) != len(NAMED_MASSINGS):
        raise ValueError("The snapshot does not include the mapped campus and all six named outlines.")
    updated = min(s["osm3s"]["timestamp_osm_base"] for s in snapshots)
    return {"schema": 1, "updated": updated, "origin": ORIGIN, "bounds": BOUNDS,
            "boundary": boundary, "features": features}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshots", nargs="+", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    data = extract([json.loads(path.read_text(encoding="utf-8")) for path in args.snapshots])
    args.out.write_text(json.dumps(data, ensure_ascii=True, separators=(",", ":")) + "\n", encoding="utf-8")
