#!/usr/bin/env python3
"""Build the offline Shenzhen Digital Twin dataset from licensed open sources.

Inputs are cached OpenFreeMap vector tiles (OpenStreetMap ODbL), a DataV
GeoAtlas district boundary file (GCJ-02, converted here to WGS84), and
Mapzen Terrarium DEM tiles.  The output is a set of gzip-compressed JSON
files plus a manifest.  No POI, road, building or place is invented: every
feature comes from one of those sources and retains its source label.
"""

from __future__ import annotations

import argparse
import collections
import concurrent.futures
import gzip
import heapq
import json
import math
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

import mapbox_vector_tile
import numpy as np
from PIL import Image
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, box, mapping, shape
from shapely.ops import transform, unary_union
from shapely.prepared import prep

R = 6378137.0
ORIGIN = (114.06, 22.55)
BBOX = (113.70, 22.33, 114.70, 22.92)
TILE_Z = 14
EXTENT = 4096
ROAD_WIDTHS = {
    "motorway": 18.0, "trunk": 15.0, "primary": 12.0, "secondary": 9.0,
    "tertiary": 7.0, "residential": 5.0, "service": 3.5, "living_street": 4.0,
    "pedestrian": 3.0, "footway": 2.0, "cycleway": 2.0, "path": 1.5,
    "steps": 1.5, "track": 2.0, "unclassified": 4.0, "busway": 5.0,
}
MAJOR_ROADS = {"motorway", "trunk", "primary", "secondary", "tertiary"}
DISTRICT_EN = {
    "罗湖区": "Luohu", "福田区": "Futian", "南山区": "Nanshan", "宝安区": "Bao'an",
    "龙岗区": "Longgang", "盐田区": "Yantian", "龙华区": "Longhua",
    "坪山区": "Pingshan", "光明区": "Guangming", "大鹏新区": "Dapeng",
}
CATEGORY = {
    "restaurant": "dining", "cafe": "dining", "fast_food": "dining", "bar": "dining",
    "pub": "dining", "bakery": "dining", "ice_cream": "dining", "food_court": "dining",
    "shop": "shopping", "grocery": "shopping", "mall": "shopping", "department_store": "shopping",
    "supermarket": "shopping", "convenience": "shopping", "clothing_store": "shopping",
    "electronics": "shopping", "furniture": "shopping", "marketplace": "shopping",
    "hairdresser": "life", "beauty": "life", "laundry": "life", "dry_cleaning": "life",
    "fitness": "life", "fitness_centre": "life", "pharmacy": "medical", "bank": "life",
    "post": "life", "post_office": "life", "office": "office", "company": "office",
    "school": "education", "kindergarten": "education", "college": "education",
    "university": "education", "library": "education", "hospital": "medical",
    "clinic": "medical", "doctors": "medical", "dentist": "medical", "healthcare": "medical",
    "town_hall": "public", "police": "public", "fire_station": "public", "museum": "public",
    "attraction": "public", "park": "public", "railway": "public", "bus": "public",
    "public_transport": "public", "place_of_worship": "public", "fuel": "public",
    "parking": "public", "information": "public", "art_gallery": "public",
    "sports_centre": "public", "swimming_pool": "public", "pitch": "public",
}
CATEGORY_LABELS = {
    "dining": "Dining", "shopping": "Shopping & malls", "life": "Life services",
    "office": "Office & business", "education": "Education", "medical": "Medical",
    "public": "Public facilities", "other": "Other",
}
SKIP_POI_CLASSES = {"gate", "entrance", "shelter", "bollard", "lift_gate", "waste_basket", "bicycle_parking", "toilets"}
PLACE_CLASSES = {"city", "town", "suburb", "quarter", "neighbourhood", "village", "hamlet", "island"}


def project(lon: float, lat: float) -> tuple[float, float]:
    x = math.radians(lon - ORIGIN[0]) * R * math.cos(math.radians(ORIGIN[1]))
    z = -math.radians(lat - ORIGIN[1]) * R
    return x, z


def local_to_lonlat(x: float, z: float) -> tuple[float, float]:
    lon = ORIGIN[0] + math.degrees(x / (R * math.cos(math.radians(ORIGIN[1]))))
    lat = ORIGIN[1] - math.degrees(z / R)
    return lon, lat


def tile_bounds(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    n = 2 ** z

    def lon(px: float) -> float:
        return px / n * 360.0 - 180.0

    def lat(py: float) -> float:
        return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * py / n))))

    return lon(x), lat(y + 1), lon(x + 1), lat(y)


def tile_origin(z: int, x: int, y: int) -> tuple[float, float]:
    west, north, _, _ = tile_bounds(z, x, y)
    return project(west, north)


def mvt_lonlat(px: float, py: float, z: int, x: int, y: int) -> tuple[float, float]:
    """MVT decoders return y-up tile coordinates; convert to WGS84."""
    n = 2 ** z
    lon = (x + px / EXTENT) / n * 360.0 - 180.0
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + (EXTENT - py) / EXTENT) / n))))
    return lon, lat


def _china_delta(lon: float, lat: float) -> tuple[float, float]:
    a = 6378245.0
    ee = 0.00669342162296594323

    def transform_lat(x: float, y: float) -> float:
        ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * math.sqrt(abs(x))
        ret += (20.0 * math.sin(6.0 * x * math.pi) + 20.0 * math.sin(2.0 * x * math.pi)) * 2.0 / 3.0
        ret += (20.0 * math.sin(y * math.pi) + 40.0 * math.sin(y / 3.0 * math.pi)) * 2.0 / 3.0
        ret += (160.0 * math.sin(y / 12.0 * math.pi) + 320 * math.sin(y * math.pi / 30.0)) * 2.0 / 3.0
        return ret

    def transform_lon(x: float, y: float) -> float:
        ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * math.sqrt(abs(x))
        ret += (20.0 * math.sin(6.0 * x * math.pi) + 20.0 * math.sin(2.0 * x * math.pi)) * 2.0 / 3.0
        ret += (20.0 * math.sin(x * math.pi) + 40.0 * math.sin(x / 3.0 * math.pi)) * 2.0 / 3.0
        ret += (150.0 * math.sin(x / 12.0 * math.pi) + 300.0 * math.sin(x / 30.0 * math.pi)) * 2.0 / 3.0
        return ret

    dlat = transform_lat(lon - 105.0, lat - 35.0)
    dlon = transform_lon(lon - 105.0, lat - 35.0)
    radlat = lat / 180.0 * math.pi
    magic = math.sin(radlat)
    magic = 1 - ee * magic * magic
    sqrtmagic = math.sqrt(magic)
    dlat = (dlat * 180.0) / ((a * (1 - ee)) / (magic * sqrtmagic) * math.pi)
    dlon = (dlon * 180.0) / (a / sqrtmagic * math.cos(radlat) * math.pi)
    return dlon, dlat


def gcj_to_wgs84(lon: float, lat: float) -> tuple[float, float]:
    """Iterative inverse of the GCJ-02 obfuscation used by DataV GeoAtlas."""
    wlon, wlat = lon, lat
    for _ in range(4):
        dlon, dlat = _china_delta(wlon, wlat)
        wlon, wlat = lon - dlon, lat - dlat
    return wlon, wlat


def local_ring(ring, origin: tuple[float, float], z: int, x: int, y: int, quantize: float = 0.1) -> list[int]:
    ox, oz = origin
    out = [len(ring)]
    for px, py in ring:
        lon, lat = mvt_lonlat(px, py, z, x, y)
        lx, lz = project(lon, lat)
        out.extend((round((lx - ox) / quantize), round((lz - oz) / quantize)))
    return out


def polygon_parts(geometry) -> list[list[list[tuple[float, float]]]]:
    if geometry["type"] == "Polygon":
        return [geometry["coordinates"]]
    if geometry["type"] == "MultiPolygon":
        return geometry["coordinates"]
    return []


def line_parts(geometry) -> list[list[tuple[float, float]]]:
    if geometry["type"] == "LineString":
        return [geometry["coordinates"]]
    if geometry["type"] == "MultiLineString":
        return geometry["coordinates"]
    return []


def valid_polygon(rings, origin, z, x, y):
    if not rings:
        return None
    ox, oz = origin
    shell = []
    for px, py in rings[0]:
        lon, lat = mvt_lonlat(px, py, z, x, y)
        lx, lz = project(lon, lat)
        shell.append((lx, lz))
    if len(shell) < 3:
        return None
    holes = []
    for ring in rings[1:]:
        hole = []
        for px, py in ring:
            lon, lat = mvt_lonlat(px, py, z, x, y)
            lx, lz = project(lon, lat)
            hole.append((lx, lz))
        if len(hole) >= 3:
            holes.append(hole)
    try:
        poly = Polygon(shell, holes)
        if not poly.is_valid:
            poly = poly.buffer(0)
        if poly.is_empty:
            return None
        if poly.geom_type == "MultiPolygon":
            poly = max(poly.geoms, key=lambda p: p.area)
        return poly if poly.area >= 3 else None
    except Exception:
        return None


def quantized_rings(poly: Polygon, origin, quantize=0.1) -> list[int]:
    rings = [list(poly.exterior.coords)]
    rings.extend(list(interior.coords) for interior in poly.interiors)
    out = []
    for ring in rings:
        if len(ring) > 1 and ring[0] == ring[-1]:
            ring = ring[:-1]
        if len(ring) < 3:
            continue
        out.append(len(ring))
        for lx, lz in ring:
            out.extend((round((lx - origin[0]) / quantize), round((lz - origin[1]) / quantize)))
    return out


def simplify_poly(poly: Polygon, tolerance: float) -> Polygon:
    simple = poly.simplify(tolerance, preserve_topology=True)
    if simple.is_empty:
        return poly
    if simple.geom_type == "MultiPolygon":
        return max(simple.geoms, key=lambda p: p.area)
    return simple


def height_of(props: dict, area: float) -> tuple[float, int]:
    raw = props.get("render_height")
    flags = 0
    try:
        h = float(raw)
    except (TypeError, ValueError):
        h = 0
    if not h or h <= 0:
        h = 6 if area < 500 else 12 if area < 2500 else 24
        flags |= 1
    if h > 300:
        h = 300
        flags |= 2
    return max(2.0, h), flags


def category_of(klass: str | None, subclass: str | None) -> str:
    return CATEGORY.get(subclass or "", CATEGORY.get(klass or "", "other"))


def name_of(props: dict) -> str:
    return (props.get("name") or props.get("name:zh") or props.get("name:en") or props.get("name_en") or "").strip()


def english_of(props: dict) -> str:
    return (props.get("name:en") or props.get("name_en") or "").strip()


def add_name(names: list[str], lookup: dict[str, int], value: str) -> int:
    if value in lookup:
        return lookup[value]
    index = len(names)
    names.append(value)
    lookup[value] = index
    return index


def haversine(points) -> float:
    total = 0.0
    for (lon1, lat1), (lon2, lat2) in zip(points, points[1:]):
        p1, p2 = math.radians(lat1), math.radians(lat2)
        dp = p2 - p1
        dl = math.radians(lon2 - lon1)
        a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
        total += 2 * R * math.asin(min(1.0, math.sqrt(a)))
    return total


def load_datav(path: Path):
    data = json.loads(path.read_text())
    districts = []
    for feature in data["features"]:
        props = feature["properties"]
        geom = feature["geometry"]
        parts = []
        for polygon in polygon_parts(geom):
            rings = []
            for ring in polygon:
                rings.append([gcj_to_wgs84(lon, lat) for lon, lat in ring])
            parts.append(rings)
        if not parts:
            continue
        name = props.get("name", "")
        center = props.get("center")
        center_wgs = gcj_to_wgs84(*center) if center else None
        districts.append({
            "name": name,
            "nameEn": DISTRICT_EN.get(name, props.get("name_en") or name),
            "adcode": str(props.get("adcode", "")),
            "centerGcj": center,
            "center": center_wgs,
            "parts": parts,
        })
    return districts


def build_admin(districts, out: Path, places, generated: str, dapeng_path: Path | None = None):
    prepared = []
    for district in districts:
        polys = []
        for rings in district["parts"]:
            shell = rings[0]
            holes = rings[1:]
            try:
                poly = Polygon(shell, holes)
                if not poly.is_valid:
                    poly = poly.buffer(0)
                if poly.geom_type == "MultiPolygon":
                    polys.extend(poly.geoms)
                elif not poly.is_empty:
                    polys.append(poly)
            except Exception:
                continue
        union = unary_union(polys) if polys else Polygon()
        prepared.append(union)
        district["_poly"] = union
    city = unary_union([p for p in prepared if not p.is_empty])
    city_local = transform(lambda x, y, z=None: project(x, y), city) if not city.is_empty else city
    dapeng_place = next((p for p in places if "大鹏" in p["name"]), None)
    admin = {
        "crs": "WGS84",
        "sourceCrs": "GCJ-02",
        "conversion": "Iterative inverse of GCJ-02 (4 iterations); source centre retained as centerGcj.",
        "city": {
            "name": "深圳市", "nameEn": "Shenzhen", "adcode": "440300",
            "rings": [[[round(lon, 6), round(lat, 6)] for lon, lat in part.exterior.coords]
                      for part in (list(city.geoms) if city.geom_type == "MultiPolygon" else [city] if not city.is_empty else [])],
            "center": list(project(*ORIGIN)),
            "areaKm2": round(city_local.area / 1e6, 1) if not city_local.is_empty else None,
        },
        "districts": [],
        "functionalZones": [],
        "subdistrictCoverage": "OSM admin_level=8 boundary lines are bundled as a street-boundary layer; subdistrict polygons are not present in the selected sources.",
    }
    for district in districts:
        poly = district["_poly"]
        local_poly = transform(lambda x, y, z=None: project(x, y), poly) if not poly.is_empty else poly
        cx, cz = project(*(district["center"] or ORIGIN))
        entry = {
            "name": district["name"], "nameEn": district["nameEn"], "adcode": district["adcode"],
            "center": [round(cx, 1), round(cz, 1)], "centerLonLat": district["center"],
            "centerGcj": district["centerGcj"], "areaKm2": round(local_poly.area / 1e6, 1) if not local_poly.is_empty else None,
            "rings": [],
            "subdistricts": None,
        }
        if not poly.is_empty:
            polys = list(poly.geoms) if poly.geom_type == "MultiPolygon" else [poly]
            for part in polys:
                rings = [list(part.exterior.coords)] + [list(interior.coords) for interior in part.interiors]
                entry["rings"].append([[round(x, 6), round(z, 6)] for x, z in rings[0]])
                if len(rings) > 1:
                    entry.setdefault("holes", []).extend([[round(x, 6), round(z, 6)] for x, z in ring] for ring in rings[1:])
        admin["districts"].append(entry)
    dapeng_poly = None
    if dapeng_path and dapeng_path.exists():
        dapeng_data = json.loads(dapeng_path.read_text())
        shapes = []
        for polygon in polygon_parts(dapeng_data):
            try:
                shape_poly = Polygon(polygon[0], polygon[1:])
                if not shape_poly.is_valid:
                    shape_poly = shape_poly.buffer(0)
                if shape_poly.geom_type == "MultiPolygon":
                    shapes.extend(shape_poly.geoms)
                elif not shape_poly.is_empty:
                    shapes.append(shape_poly)
            except Exception:
                continue
        if shapes:
            dapeng_poly = unary_union(shapes)
            if not city.is_empty:
                dapeng_poly = dapeng_poly.intersection(city)
                if not dapeng_poly.is_valid:
                    dapeng_poly = dapeng_poly.buffer(0)
            if dapeng_poly.is_empty:
                dapeng_poly = None
        if dapeng_poly is not None:
            local_zone = transform(lambda x, y, z=None: project(x, y), dapeng_poly)
            point = dapeng_poly.representative_point()
            dx, dz = project(point.x, point.y)
            admin["functionalZones"].append({
                "name": "大鹏新区", "nameEn": "Dapeng New District",
                "center": [round(dx, 1), round(dz, 1)], "centerLonLat": [point.x, point.y],
                "boundary": "OpenStreetMap relation 3536166 (WGS84)",
                "areaKm2": round(local_zone.area / 1e6, 1),
                "rings": [[[round(lon, 6), round(lat, 6)] for lon, lat in part.exterior.coords]
                          for part in (list(dapeng_poly.geoms) if dapeng_poly.geom_type == "MultiPolygon" else [dapeng_poly])],
                "holes": [[[round(lon, 6), round(lat, 6)] for lon, lat in interior.coords]
                          for part in (list(dapeng_poly.geoms) if dapeng_poly.geom_type == "MultiPolygon" else [dapeng_poly])
                          for interior in part.interiors],
                "stats": {"buildings": 0, "pois": 0, "roads": 0},
                "note": "OpenStreetMap relation 3536166 clipped to the DataV Shenzhen land boundary; the OSM relation also contains maritime area. The DataV administrative layer groups Dapeng under Longgang, so this overlay is shown separately.",
            })
    if not admin["functionalZones"] and dapeng_place:
        dx, dz = project(dapeng_place["lon"], dapeng_place["lat"])
        admin["functionalZones"].append({
            "name": "大鹏新区", "nameEn": "Dapeng New District", "center": [round(dx, 1), round(dz, 1)],
            "centerLonLat": [dapeng_place["lon"], dapeng_place["lat"]], "boundary": None,
            "note": "Functional zone. The bundled DataV administrative dataset groups Dapeng under Longgang; no separate boundary polygon is bundled.",
        })
    write_gz(out / "admin.json.gz", admin)
    return admin, prepared, city, dapeng_poly


def build_terrain(dem_root: Path, out: Path, size: int = 256):
    x0, y0 = tile_xy(BBOX[0], BBOX[3], 12)
    x1, y1 = tile_xy(BBOX[2], BBOX[1], 12)
    images = {}
    for tx in range(x0, x1 + 1):
        for ty in range(y0, y1 + 1):
            path = dem_root / "12" / str(tx) / f"{ty}.png"
            if path.exists():
                images[(tx, ty)] = np.asarray(Image.open(path).convert("RGB"), dtype=np.float32)
    heights = []
    min_h, max_h = 9999, -9999
    for gy in range(size):
        lat = BBOX[3] - (BBOX[3] - BBOX[1]) * (gy + 0.5) / size
        for gx in range(size):
            lon = BBOX[0] + (BBOX[2] - BBOX[0]) * (gx + 0.5) / size
            tx, ty = tile_xy(lon, lat, 12)
            image = images.get((tx, ty))
            if image is None:
                h = 0.0
            else:
                fx = (lon + 180) / 360 * 2 ** 12 - tx
                fy = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * 2 ** 12 - ty
                px = min(255, max(0, int(fx * 256)))
                py = min(255, max(0, int(fy * 256)))
                r, g, b = image[py, px]
                h = float(r * 256 + g + b / 256) - 32768.0
            min_h = min(min_h, h)
            max_h = max(max_h, h)
            heights.append(int(round(h * 10)))
    data = {
        "width": size, "height": size, "bounds": list(BBOX),
        "min": round(min_h, 1), "max": round(max_h, 1), "heights": heights,
        "source": "Mapzen Terrarium terrain tiles via AWS Open Data (SRTM/ASTER/ETOPO composite)",
        "resolution": "256 x 256 samples across the Shenzhen bbox (~350 m spacing)",
    }
    write_gz(out / "terrain.json.gz", data)
    return data


def tile_xy(lon: float, lat: float, z: int) -> tuple[int, int]:
    n = 2 ** z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n)
    return x, y


def write_gz(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(path, "wb", compresslevel=9) as handle:
        handle.write(raw)
    return len(raw)


def process_tile(path: Path, z: int, x: int, y: int, global_state):
    raw = path.read_bytes()
    if not raw:
        return None
    tile = mapbox_vector_tile.decode(raw)
    origin = tile_origin(z, x, y)
    names: list[str] = []
    name_lookup: dict[str, int] = {}
    buildings, buildings_low, roads, named_roads, road_areas = [], [], [], [], []
    pois, water, green, waterways, boundaries = [], [], [], [], []

    for feature in tile.get("building", {}).get("features", []):
        props = feature["properties"]
        parts = polygon_parts(feature["geometry"])
        for rings in parts:
            poly = valid_polygon(rings, origin, z, x, y)
            if poly is None:
                continue
            area = poly.area
            if area < 4:
                continue
            h, flags = height_of(props, area)
            try:
                mh = max(0.0, min(h - 1, float(props.get("render_min_height") or 0)))
            except (TypeError, ValueError):
                mh = 0.0
            centroid = poly.centroid
            centroid_lon, centroid_lat = local_to_lonlat(centroid.x, centroid.y)
            if not global_state["city"].contains(Point(centroid_lon, centroid_lat)):
                continue
            global_state["buildings"].append({"lon": centroid_lon, "lat": centroid_lat, "height": h, "area": area})
            high = simplify_poly(poly, 0.25)
            low = simplify_poly(poly, 2.2)
            if low.area >= 8:
                buildings.append([round(h * 10), round(mh * 10), flags, quantized_rings(high, origin)])
                if low.area >= 18:
                    buildings_low.append([round(h * 10), round(mh * 10), flags, quantized_rings(low, origin)])
            # Keep a global sample for the city overview skyline.
            if h >= 45:
                cx, cz = poly.centroid.x, poly.centroid.y
                global_state["landmarks"].append((h, area, cx, cz, quantized_rings(low, (0, 0), 1)))

    for feature in tile.get("transportation", {}).get("features", []):
        props = feature["properties"]
        klass = props.get("class") or "unclassified"
        width = ROAD_WIDTHS.get(klass, 3.0)
        geom = feature["geometry"]
        if geom["type"] in ("LineString", "MultiLineString"):
            for part in line_parts(geom):
                points = [mvt_lonlat(px, py, z, x, y) for px, py in part]
                if len(points) < 2:
                    continue
                length = haversine(points)
                if length < 2:
                    continue
                mid = points[len(points) // 2]
                if not global_state["city"].contains(Point(*mid)):
                    continue
                local = [project(lon, lat) for lon, lat in points]
                coords = []
                for lx, lz in local:
                    coords.extend((round((lx - origin[0]) * 10), round((lz - origin[1]) * 10)))
                roads.append([klass, round(width * 10), -1, len(points), *coords])
        elif geom["type"] in ("Polygon", "MultiPolygon"):
            for rings in polygon_parts(geom):
                poly = valid_polygon(rings, origin, z, x, y)
                if poly is not None and poly.area >= 4:
                    road_areas.append([klass, round(width * 10), quantized_rings(simplify_poly(poly, 0.4), origin)])

    for feature in tile.get("transportation_name", {}).get("features", []):
        props = feature["properties"]
        name = name_of(props)
        geom = feature["geometry"]
        if not name or geom["type"] not in ("LineString", "MultiLineString"):
            continue
        klass = props.get("class") or "unclassified"
        width = ROAD_WIDTHS.get(klass, 3.0)
        for part in line_parts(geom):
            points = [mvt_lonlat(px, py, z, x, y) for px, py in part]
            if len(points) < 2:
                continue
            length = haversine(points)
            if length < 3:
                continue
            mid = points[len(points) // 2]
            if not global_state["city"].contains(Point(*mid)):
                continue
            local = [project(lon, lat) for lon, lat in points]
            coords = []
            for lx, lz in local:
                coords.extend((round((lx - origin[0]) * 10), round((lz - origin[1]) * 10)))
            idx = add_name(names, name_lookup, name)
            named_roads.append([klass, round(width * 10), idx, len(points), *coords])
            key = (name, klass, round(mid[0], 4), round(mid[1], 4))
            if key not in global_state["road_keys"] and len(global_state["roads"]) < 60000:
                global_state["road_keys"].add(key)
                global_state["roads"].append({
                    "name": name, "en": english_of(props), "klass": klass,
                    "lon": mid[0], "lat": mid[1], "length": round(length, 1),
                    "tile": [z, x, y],
                })

    for feature in tile.get("poi", {}).get("features", []):
        props = feature["properties"]
        name = name_of(props)
        if not name or feature["geometry"]["type"] != "Point":
            continue
        klass = props.get("class") or "other"
        subclass = props.get("subclass") or ""
        if klass in SKIP_POI_CLASSES:
            continue
        px, py = feature["geometry"]["coordinates"]
        lon, lat = mvt_lonlat(px, py, z, x, y)
        if not (BBOX[0] <= lon <= BBOX[2] and BBOX[1] <= lat <= BBOX[3]):
            continue
        if not global_state["city"].contains(Point(lon, lat)):
            continue
        key = (re.sub(r"\s+", "", name).lower(), round(lon, 5), round(lat, 5))
        if key in global_state["poi_keys"]:
            continue
        global_state["poi_keys"].add(key)
        lx, lz = project(lon, lat)
        cat = category_of(klass, subclass)
        cat_idx = global_state["categories"].setdefault(cat, len(global_state["categories"]))
        klass_idx = add_name(names, name_lookup, klass)
        subclass_idx = add_name(names, name_lookup, subclass) if subclass else -1
        name_idx = add_name(names, name_lookup, name)
        rank = int(props.get("rank") or 30)
        pois.append([cat_idx, klass_idx, subclass_idx, name_idx, round((lx - origin[0]) * 10), round((lz - origin[1]) * 10), rank])
        if len(global_state["pois"]) < 120000:
            global_state["pois"].append({
                "name": name, "en": english_of(props), "class": klass, "subclass": subclass,
                "category": cat, "lon": lon, "lat": lat, "rank": rank, "tile": [z, x, y],
            })

    for feature in tile.get("water", {}).get("features", []):
        props = feature["properties"]
        klass = props.get("class") or "water"
        for rings in polygon_parts(feature["geometry"]):
            poly = valid_polygon(rings, origin, z, x, y)
            if poly is not None and poly.area >= 20:
                water.append([klass, quantized_rings(simplify_poly(poly, 1.2), origin)])

    for feature in tile.get("waterway", {}).get("features", []):
        props = feature["properties"]
        name = name_of(props)
        geom = feature["geometry"]
        if geom["type"] not in ("LineString", "MultiLineString"):
            continue
        idx = add_name(names, name_lookup, name) if name else -1
        for part in line_parts(geom):
            points = [mvt_lonlat(px, py, z, x, y) for px, py in part]
            if len(points) < 2:
                continue
            local = [project(lon, lat) for lon, lat in points]
            coords = []
            for lx, lz in local:
                coords.extend((round((lx - origin[0]) * 10), round((lz - origin[1]) * 10)))
            waterways.append([props.get("class") or "stream", idx, len(points), *coords])

    for layer, kind in (("park", "park"), ("landuse", "landuse"), ("landcover", "landcover")):
        for feature in tile.get(layer, {}).get("features", []):
            props = feature["properties"]
            klass = props.get("class") or props.get("subclass") or kind
            if kind == "landuse" and klass not in ("park", "grass", "forest", "cemetery", "recreation_ground", "village_green"):
                continue
            if kind == "landcover" and klass not in ("wood", "grass", "scrub"):
                continue
            name = name_of(props)
            for rings in polygon_parts(feature["geometry"]):
                poly = valid_polygon(rings, origin, z, x, y)
                if poly is not None and poly.area >= 30:
                    c = poly.centroid
                    clon, clat = local_to_lonlat(c.x, c.y)
                    if not global_state["city"].contains(Point(clon, clat)):
                        continue
                    idx = add_name(names, name_lookup, name) if name else -1
                    green.append([kind, klass, idx, quantized_rings(simplify_poly(poly, 1.5), origin)])

    for feature in tile.get("boundary", {}).get("features", []):
        props = feature["properties"]
        level = props.get("admin_level")
        if level not in (8, 9, 10):
            continue
        for part in line_parts(feature["geometry"]):
            points = [mvt_lonlat(px, py, z, x, y) for px, py in part]
            if len(points) < 2:
                continue
            mid = points[len(points) // 2]
            if not global_state["city"].contains(Point(*mid)):
                continue
            local = [project(lon, lat) for lon, lat in points]
            coords = []
            for lx, lz in local:
                coords.extend((round((lx - origin[0]) * 10), round((lz - origin[1]) * 10)))
            boundaries.append([level, len(points), *coords])

    if not (buildings or roads or named_roads or pois or water or green or boundaries):
        return None
    tile_data = {
        "b": buildings, "bl": buildings_low, "r": roads, "rn": named_roads, "ra": road_areas,
        "p": pois, "w": water, "g": green, "wl": waterways, "l": boundaries, "n": names,
    }
    out_path = Path(global_state["out"]) / "tiles" / str(z) / str(x) / f"{y}.json.gz"
    write_gz(out_path, tile_data)
    return {
        "z": z, "x": x, "y": y,
        "file": f"tiles/{z}/{x}/{y}.json.gz",
        "counts": {
            "buildings": len(buildings), "roads": len(roads) + len(named_roads),
            "pois": len(pois), "water": len(water), "green": len(green), "boundaries": len(boundaries),
        },
    }


def process_tiles(cache: Path, out: Path, global_state):
    tiles = []
    files = sorted((cache / str(TILE_Z)).glob("*/*.pbf"))
    for index, path in enumerate(files, 1):
        x = int(path.parent.name)
        y = int(path.stem)
        try:
            result = process_tile(path, TILE_Z, x, y, global_state)
            if result:
                tiles.append(result)
        except Exception as error:
            print(f"tile {x}/{y} skipped: {error}", file=sys.stderr)
        if index % 100 == 0:
            print(f"processed {index}/{len(files)} tiles", file=sys.stderr)
    return tiles


def load_places(cache: Path, global_state):
    places = {}
    for path in sorted((cache / "13").glob("*/*.pbf")):
        raw = path.read_bytes()
        if not raw:
            continue
        x = int(path.parent.name)
        y = int(path.stem)
        tile = mapbox_vector_tile.decode(raw)
        for feature in tile.get("place", {}).get("features", []):
            props = feature["properties"]
            name = name_of(props)
            klass = props.get("class") or ""
            if not name or klass not in PLACE_CLASSES or feature["geometry"]["type"] != "Point":
                continue
            px, py = feature["geometry"]["coordinates"]
            lon, lat = mvt_lonlat(px, py, 13, x, y)
            if not (BBOX[0] <= lon <= BBOX[2] and BBOX[1] <= lat <= BBOX[3]):
                continue
            key = (name, round(lon, 4), round(lat, 4))
            if key in places:
                continue
            rank = int(props.get("rank") or 30)
            if rank > 22 and klass not in ("suburb", "quarter", "neighbourhood"):
                continue
            places[key] = {
                "name": name, "en": english_of(props), "class": klass, "rank": rank,
                "lon": lon, "lat": lat,
            }
    return list(places.values())


def build_overview(cache: Path, out: Path, global_state, places):
    roads = []
    water = []
    green = []
    seen_roads = set()
    for path in sorted((cache / "13").glob("*/*.pbf")):
        raw = path.read_bytes()
        if not raw:
            continue
        x = int(path.parent.name)
        y = int(path.stem)
        tile = mapbox_vector_tile.decode(raw)
        for feature in tile.get("transportation", {}).get("features", []):
            props = feature["properties"]
            klass = props.get("class") or ""
            if klass not in MAJOR_ROADS or feature["geometry"]["type"] not in ("LineString", "MultiLineString"):
                continue
            for part in line_parts(feature["geometry"]):
                points = [mvt_lonlat(px, py, 13, x, y) for px, py in part]
                if len(points) < 2:
                    continue
                mid = points[len(points) // 2]
                if not global_state["city"].contains(Point(*mid)):
                    continue
                local = [project(lon, lat) for lon, lat in points]
                key = (klass, round(local[0][0], 1), round(local[0][1], 1), round(local[-1][0], 1), round(local[-1][1], 1))
                if key in seen_roads:
                    continue
                seen_roads.add(key)
                coords = []
                for lx, lz in local[:: max(1, len(local) // 18)]:
                    coords.extend((round(lx, 1), round(lz, 1)))
                roads.append([klass, round(ROAD_WIDTHS.get(klass, 5) * 18), coords])
        for feature in tile.get("water", {}).get("features", []):
            props = feature["properties"]
            klass = props.get("class") or "water"
            for rings in polygon_parts(feature["geometry"]):
                poly = valid_polygon(rings, (0, 0), 13, x, y)
                if poly is not None and poly.area >= 500:
                    water.append([klass, quantized_rings(simplify_poly(poly, 6), (0, 0), 1)])
        for feature in tile.get("park", {}).get("features", []):
            props = feature["properties"]
            name = name_of(props)
            for rings in polygon_parts(feature["geometry"]):
                poly = valid_polygon(rings, (0, 0), 13, x, y)
                if poly is not None and poly.area >= 500:
                    c = poly.centroid
                    clon, clat = local_to_lonlat(c.x, c.y)
                    if not global_state["city"].contains(Point(clon, clat)):
                        continue
                    green.append(["park", name, quantized_rings(simplify_poly(poly, 6), (0, 0), 1)])
    landmarks = []
    for h, area, cx, cz, rings in sorted(global_state["landmarks"], key=lambda item: item[0], reverse=True)[:3500]:
        landmarks.append([round(h * 10), rings])
    cluster = collections.Counter()
    for poi in global_state["pois"]:
        cx = round(poi["lon"] * 100) / 100
        cy = round(poi["lat"] * 100) / 100
        cluster[(cx, cy, poi["category"])] += 1
    clusters = []
    for (lon, lat, cat), count in cluster.items():
        x, z = project(lon, lat)
        clusters.append([round(x, 0), round(z, 0), cat, count])
    overview = {
        "roads": roads, "water": water, "green": green, "buildings": landmarks,
        "places": [{**p, "x": round(project(p["lon"], p["lat"])[0], 1), "z": round(project(p["lon"], p["lat"])[1], 1)} for p in places],
        "clusters": clusters,
    }
    write_gz(out / "overview.json.gz", overview)
    return overview


def assign_districts(admin, prepared, global_state, dapeng_poly=None):
    counts = {d["name"]: {"buildings": 0, "pois": 0, "roads": 0} for d in admin["districts"]}
    for building in global_state["buildings"]:
        point = Point(building["lon"], building["lat"])
        for district, poly in zip(admin["districts"], prepared):
            if not poly.is_empty and poly.contains(point):
                counts[district["name"]]["buildings"] += 1
                break
    for poi in global_state["pois"]:
        point = Point(poi["lon"], poi["lat"])
        for district, poly in zip(admin["districts"], prepared):
            if not poly.is_empty and poly.contains(point):
                poi["district"] = district["name"]
                counts[district["name"]]["pois"] += 1
                break
    for road in global_state["roads"]:
        point = Point(road["lon"], road["lat"])
        for district, poly in zip(admin["districts"], prepared):
            if not poly.is_empty and poly.contains(point):
                road["district"] = district["name"]
                counts[district["name"]]["roads"] += 1
                break
    for district in admin["districts"]:
        district["stats"] = counts[district["name"]]
    if dapeng_poly is not None and admin["functionalZones"]:
        zone_counts = {"buildings": 0, "pois": 0, "roads": 0}
        for building in global_state["buildings"]:
            if dapeng_poly.contains(Point(building["lon"], building["lat"])):
                zone_counts["buildings"] += 1
        for poi in global_state["pois"]:
            if dapeng_poly.contains(Point(poi["lon"], poi["lat"])):
                zone_counts["pois"] += 1
        for road in global_state["roads"]:
            if dapeng_poly.contains(Point(road["lon"], road["lat"])):
                zone_counts["roads"] += 1
        admin["functionalZones"][0]["stats"] = zone_counts
    write_gz(Path(global_state["out"]) / "admin.json.gz", admin)


def build_index(admin, places, global_state):
    entries = []
    for district in admin["districts"]:
        entries.append({
            "type": "district", "name": district["name"], "en": district["nameEn"],
            "category": "district", "lon": district["centerLonLat"][0], "lat": district["centerLonLat"][1],
            "x": district["center"][0], "z": district["center"][1], "adcode": district["adcode"],
        })
    for zone in admin["functionalZones"]:
        entries.append({
            "type": "district", "name": zone["name"], "en": zone["nameEn"], "category": "functional zone",
            "lon": zone["centerLonLat"][0], "lat": zone["centerLonLat"][1],
            "x": zone["center"][0], "z": zone["center"][1],
        })
    for place in places:
        entries.append({
            "type": "place", "name": place["name"], "en": place["en"], "category": place["class"],
            "lon": place["lon"], "lat": place["lat"], "x": round(project(place["lon"], place["lat"])[0], 1),
            "z": round(project(place["lon"], place["lat"])[1], 1), "rank": place["rank"],
        })
    for road in global_state["roads"]:
        entries.append({
            "type": "road", "name": road["name"], "en": road["en"], "category": road["klass"],
            "lon": road["lon"], "lat": road["lat"], "x": round(project(road["lon"], road["lat"])[0], 1),
            "z": round(project(road["lon"], road["lat"])[1], 1),
            "length": road["length"], "district": road.get("district"),
        })
    for poi in global_state["pois"]:
        entries.append({
            "type": "poi", "name": poi["name"], "en": poi["en"], "category": poi["category"],
            "class": poi["class"], "subclass": poi["subclass"], "lon": poi["lon"], "lat": poi["lat"],
            "x": round(project(poi["lon"], poi["lat"])[0], 1), "z": round(project(poi["lon"], poi["lat"])[1], 1),
            "rank": poi["rank"], "district": poi.get("district"),
        })
    write_gz(Path(global_state["out"]) / "index.json.gz", {"entries": entries})
    return entries


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--datav", type=Path, required=True)
    parser.add_argument("--dem", type=Path, required=True)
    parser.add_argument("--dapeng", type=Path, default=None)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    generated = datetime.now(timezone.utc).isoformat(timespec="seconds")
    districts = load_datav(args.datav)
    global_state = {
        "out": str(args.out), "landmarks": [], "poi_keys": set(), "pois": [],
        "road_keys": set(), "roads": [],
        "categories": {name: index for index, name in enumerate(["dining", "shopping", "life", "office", "education", "medical", "public", "other"])},
        "buildings": [], "city": prep(Polygon()),
    }
    places = load_places(args.cache, global_state)
    print(f"places: {len(places)}", file=sys.stderr)
    admin, prepared, city, dapeng_poly = build_admin(districts, args.out, places, generated, args.dapeng)
    global_state["city"] = prep(city.buffer(0.0015))
    places = [p for p in places if global_state["city"].contains(Point(p["lon"], p["lat"]))]
    print(f"districts: {len(admin['districts'])}; places in city: {len(places)}", file=sys.stderr)
    tiles = process_tiles(args.cache, args.out, global_state)
    print(f"tiles: {len(tiles)}; POIs: {len(global_state['pois'])}; roads: {len(global_state['roads'])}", file=sys.stderr)
    overview = build_overview(args.cache, args.out, global_state, places)
    assign_districts(admin, prepared, global_state, dapeng_poly)
    entries = build_index(admin, places, global_state)
    terrain = build_terrain(args.dem, args.out)
    manifest = {
        "generated": generated,
        "origin": {"lon": ORIGIN[0], "lat": ORIGIN[1]},
        "bbox": list(BBOX),
        "tileZ": TILE_Z,
        "tiles": tiles,
        "overview": "overview.json.gz",
        "admin": "admin.json.gz",
        "terrain": "terrain.json.gz",
        "index": "index.json.gz",
        "categories": list(global_state["categories"].keys()),
        "counts": {
            "districts": len(admin["districts"]),
            "buildings": sum(t["counts"]["buildings"] for t in tiles),
            "pois": len(global_state["pois"]),
            "roads": len(global_state["roads"]),
            "places": len(places),
            "indexEntries": len(entries),
        },
        "sources": [
            {"name": "OpenFreeMap vector tiles", "url": "https://openfreemap.org/", "version": "20261122_124456_pt",
             "license": "OpenStreetMap ODbL", "note": "Buildings, roads, POIs, water, green space and street boundary lines."},
            {"name": "DataV GeoAtlas", "url": "https://geo.datav.aliyun.com/areas_v3/bound/440300_full.json",
             "license": "Public GeoAtlas boundary file", "note": "District polygons in GCJ-02, converted to WGS84."},
            {"name": "OpenStreetMap Dapeng boundary", "url": "https://www.openstreetmap.org/relation/3536166",
             "license": "OpenStreetMap ODbL", "note": "Functional-zone polygon for Dapeng New District (WGS84)."},
            {"name": "Mapzen Terrarium / AWS Open Data", "url": "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/",
             "license": "Open terrain tiles", "note": "256 x 256 elevation samples, approximately 350 m spacing."},
        ],
        "coverage": {
            "buildingNames": "Not present in the OpenFreeMap building layer.",
            "poiContact": "Phone, opening hours and street addresses are not present in the vector-tile POI schema.",
            "subdistricts": "Only OSM admin_level=8 boundary lines are bundled; subdistrict polygons are unavailable.",
            "dapeng": "Dapeng New District is a functional zone. Its OSM boundary is bundled after clipping to the DataV Shenzhen land boundary; the DataV administrative file still groups it under Longgang.",
            "heights": "Building heights are OpenMapTiles render_height values derived from OSM height/levels; the tile schema does not expose whether each value was estimated.",
            "materials": "No BIM, textured 3D model or facade material tags are available. Facade materials, window patterns and the base-color texture atlas are procedural approximations, not surveyed textures.",
            "trees": "Tree instances are placed procedurally inside mapped parks and green polygons; they are not surveyed tree locations.",
            "buildingCount": "OSM building coverage in Shenzhen is incomplete; only mapped footprints are shown.",
        },
    }
    (args.out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2))
    print(json.dumps(manifest["counts"], ensure_ascii=False), file=sys.stderr)
    print(f"terrain {terrain['min']}..{terrain['max']} m", file=sys.stderr)


if __name__ == "__main__":
    main()
