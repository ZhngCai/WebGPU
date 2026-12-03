"""Stage a reviewed IFC/GLB/glTF/OBJ version for inspection, never directly for public deployment."""

import argparse
import hashlib
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import trimesh
from shapely import Polygon, box, union_all

from materials import Materials
from quality import compare_measurements, summarize
from scan import compare_scan
from source_review import IDENTIFIER, assert_private, campus_data, inspect, read_review

CHUNK_BYTES = 8 * 1024**2
STRIDE = 8
IFC_FEATURES = {"IfcWall": "wall", "IfcDoor": "door", "IfcWindow": "window",
                "IfcStair": "stair", "IfcStairFlight": "stair", "IfcTransportElement": "lift"}


def transform(args, z_up):
    theta = np.deg2rad(args.yaw)
    cosine, sine = np.cos(theta), np.sin(theta)
    axes = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]]) if z_up else np.eye(3)
    return axes @ np.array([[cosine, 0, sine], [0, 1, 0], [-sine, 0, cosine]])


def coordinates(points, args, basis):
    points = (np.asarray(points, dtype=np.float64) * args.scale - args.source_origin) @ basis
    if not np.isfinite(points).all() or np.max(np.abs(points), initial=0) > 50000:
        raise ValueError("Invalid coordinates. Verify units and use a nearby reviewed source origin in metres.")
    return points


def pack(vertices, faces, uv=None, smooth=None):
    triangles = vertices[faces]
    normals = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    lengths = np.linalg.norm(normals, axis=1)
    valid = lengths > 1e-10
    normals = normals[valid] / lengths[valid, None]
    output = np.zeros((len(normals) * 3, STRIDE), dtype="<f4")
    output[:, :3] = triangles[valid].reshape(-1, 3)
    output[:, 3:6] = np.repeat(normals, 3, axis=0) if smooth is None else smooth[faces[valid]].reshape(-1, 3)
    if uv is not None:
        output[:, 6:] = uv[faces[valid]].reshape(-1, 2)
    if not np.isfinite(output).all():
        raise ValueError("Non-finite mesh data.")
    return output


def outline(triangles):
    polygons = [Polygon(t[:, [0, 2]]) for t in triangles]
    merged = union_all([shape for shape in polygons if shape.is_valid and shape.area > 1e-7])
    if merged.geom_type != "Polygon" or merged.interiors or merged.is_empty:
        return None
    return [list(point) for point in list(merged.exterior.coords)[:-1]]


def bounds(vertices):
    return [vertices.min(axis=0).tolist(), vertices.max(axis=0).tolist()]


def check_registration(building_id, anchor, low, high):
    campus = campus_data()
    lon, lat = campus["origin"]
    radians = math.pi / 180
    flattening = 1 / 298.257223563
    eccentricity_squared = flattening * (2 - flattening)
    w = math.sqrt(1 - eccentricity_squared * math.sin(lat * radians) ** 2)
    east = 6378137 / w * math.cos(lat * radians) * radians
    north = 6378137 * (1 - eccentricity_squared) / w**3 * radians

    def project(point):
        return ((point[0] - lon) * east, (lat - point[1]) * north)

    x, z = project(anchor)
    outline = next(item["points"] for item in campus["features"] if item["id"] == building_id)
    if not Polygon([project(point) for point in outline]).intersects(box(low[0] + x, low[2] + z, high[0] + x, high[2] + z)):
        raise ValueError("Georeferenced geometry does not intersect the reviewed building footprint. Check the control points.")


def ifc_geometry(args, materials):
    import ifcopenshell
    import ifcopenshell.geom
    from ifcopenshell.util import element, placement, unit

    model = ifcopenshell.open(str(args.input))
    buildings = model.by_type("IfcBuilding")
    chosen = [item for item in buildings if not args.ifc_building or item.GlobalId == args.ifc_building]
    if len(chosen) != 1:
        raise ValueError("Provide the verified --ifc-building GlobalId when the IFC contains multiple buildings.")
    building = chosen[0]
    below = sorted(element.get_decomposition(building), key=lambda obj: obj.id())
    ancestry = [building]
    while parent := element.get_aggregate(ancestry[-1]):
        if parent in ancestry:
            raise ValueError("Invalid cyclic IFC spatial hierarchy.")
        ancestry.append(parent)
    projects = model.by_type("IfcProject")
    if not projects:
        raise ValueError("Missing IfcProject/units.")
    project_scale = unit.calculate_unit_scale(model)
    length_unit = unit.get_project_unit(model, "LENGTHUNIT")
    if length_unit is None or not np.isfinite(project_scale) or project_scale <= 0:
        raise ValueError("IFC length unit is missing or invalid.")
    basis = transform(args, z_up=True)
    geom = ifcopenshell.geom.settings()
    geom.set("use-world-coords", True)
    geom.set("apply-default-materials", False)
    records, floors = {}, {}
    groups = defaultdict(list)
    spaces_by_element = defaultdict(set)
    for obj in below:
        if obj.is_a("IfcSpace"):
            for rel in getattr(obj, "BoundedBy", ()):
                if rel.RelatedBuildingElement:
                    spaces_by_element[rel.RelatedBuildingElement.id()].add(obj.GlobalId)

    selected = list(dict.fromkeys([*ancestry, *projects, *below]))
    for obj in selected:
        guid = getattr(obj, "GlobalId", None)
        if not guid:
            continue
        if not IDENTIFIER.fullmatch(guid) or guid in records:
            raise ValueError("Invalid or duplicate IFC GlobalId.")
        record = records[guid] = {
            "id": guid, "expressId": obj.id(), "type": obj.is_a(), "name": getattr(obj, "Name", None),
            "step": str(obj), "properties": element.get_psets(obj),
            "relations": sorted(rel.id() for rel in model.get_inverse(obj) if rel.is_a("IfcRelationship")),
            "materialRefs": [str(item) for item in element.get_materials(obj)],
        }
        pos = getattr(obj, "ObjectPlacement", None)
        if pos and pos.is_a("IfcLocalPlacement"):
            record["placement"] = placement.get_local_placement(pos).tolist()
        if obj.is_a("IfcBuildingStorey"):
            record["storeyRecord"] = True
            if "placement" in record or obj.Elevation is not None:
                native = np.asarray(record["placement"])[:3, 3] if "placement" in record else [0, 0, obj.Elevation]
                elevation = float(coordinates([np.asarray(native) * project_scale], args, basis)[0, 1])
                record.update(elevation=elevation, originalElevation=obj.Elevation,
                              elevationBasis="placement" if "placement" in record else "IfcBuildingStorey.Elevation")
                floors[guid] = {"id": guid, "name": obj.Name or guid, "elevation": elevation, "spaces": [], "features": []}
        if obj.is_a("IfcSpace"):
            record["space"] = True
        if obj.is_a("IfcElement") and not obj.is_a("IfcOpeningElement"):
            record["element"] = True
            for cls in ("Wall", "Door", "Window"):
                if obj.is_a(f"Ifc{cls}"):
                    record[cls.lower()] = True
            for attr, name in (("OverallWidth", "overallWidth"), ("OverallHeight", "overallHeight")):
                if (value := getattr(obj, attr, None)) is not None:
                    record[name] = value * project_scale
            if obj.is_a("IfcWall"):
                for rel in getattr(obj, "IsDefinedBy", ()):
                    quantities = getattr(rel, "RelatingPropertyDefinition", None)
                    if not quantities or not quantities.is_a("IfcElementQuantity") or \
                            quantities.Name not in {"Qto_WallBaseQuantities", "BaseQuantities"}:
                        continue
                    for quantity in quantities.Quantities:
                        if quantity.is_a("IfcQuantityLength") and quantity.Name == "Width" and not quantity.Unit:
                            record["wallThickness"] = quantity.LengthValue * project_scale
        storey = element.get_container(obj, ifc_class="IfcBuildingStorey")
        parent = element.get_aggregate(obj)
        if parent and obj.is_a("IfcSpace") and parent.is_a("IfcBuildingStorey"):
            storey = parent
        if storey:
            record["storey"] = storey.GlobalId
        container = element.get_container(obj)
        space_ids = spaces_by_element[obj.id()]
        if container and container.is_a("IfcSpace"):
            space_ids.add(container.GlobalId)
        record["spaces"] = sorted(space_ids)
        record["spaceReferences"] = [item.GlobalId for item in element.get_referenced_structures(obj)
                                     if item.is_a("IfcSpace")]

    for index, obj in enumerate(below, 1):
        record = records.get(getattr(obj, "GlobalId", None))
        if index % 250 == 0:
            print(f"IFC geometry {index}/{len(below)}", file=sys.stderr)
        if not record or not (record.get("element") or record.get("space")):
            continue
        if not obj.Representation:
            record["geometry"] = "no-representation"
            continue
        try:
            shape = ifcopenshell.geom.create_shape(geom, obj)
        except RuntimeError:
            record["geometry"] = "tessellation-failed"
            continue
        geometry = shape.geometry
        vertices = coordinates(np.asarray(geometry.verts).reshape(-1, 3), args, basis)
        faces = np.asarray(geometry.faces, dtype=np.int64).reshape(-1, 3)
        if not len(faces):
            record["geometry"] = "no-triangle-surface"
            continue
        guid, kind = record["id"], record["type"]
        floor = floors.get(record.get("storey"))
        record["bounds"] = bounds(vertices[faces].reshape(-1, 3))
        if record.get("space"):
            low, high = (row[1] for row in record["bounds"])
            # Use numerical noise tolerance only to identify coplanar bottom faces, not as a survey tolerance.
            bottom = faces[np.isclose(vertices[faces, 1], low, atol=1e-7, rtol=0).all(axis=1)]
            ring = outline(vertices[bottom])
            record.update(outline=bool(ring), height=high - low, elevation=low, geometry="space-volume")
            if floor and ring:
                floor["spaces"].append({"id": guid, "name": obj.Name or guid, "boundary": ring,
                                        "elevation": low, "height": high - low})
            continue
        style_ids = np.asarray(geometry.material_ids)
        if len(style_ids) != len(faces):
            style_ids = np.full(len(faces), -1)
        for index in np.unique(style_ids):
            data = pack(vertices, faces[style_ids == index])
            if not len(data):
                continue
            material = materials.ifc(geometry.materials, int(index))
            record.update(rendered=True, geometry="tessellated", styled=record.get("styled", False) or material != 0)
            groups[floor["id"] if floor else "exterior"].append((guid, kind, material, data))
        if not record.get("rendered"):
            record["geometry"] = "degenerate"
        feature = "wall" if obj.is_a("IfcWall") else IFC_FEATURES.get(kind)
        if floor and feature and (ring := outline(vertices[faces])):
            floor["features"].append({"id": guid, "type": feature, "boundary": ring})

    def by_type(name):
        try:
            return model.by_type(name)
        except RuntimeError:  # Entity unavailable in some IFC schema versions.
            return []

    units = {"sourceToMetre": project_scale, "lengthUnit": str(length_unit),
             "sourceAxes": "IFC Z-up", "renderAxes": "X east, Y up, Z south"}
    geo = {"units": units, "ifcSchema": model.schema, "buildingCount": len(buildings), "buildingGlobalId": building.GlobalId,
           "buildingName": building.Name, "storeyCount": sum(bool(item.get("storeyRecord")) for item in records.values())}
    refs = {ref for item in records.values() for ref in item["relations"]}
    private = {
        "relationships": {ref: str(model.by_id(ref)) for ref in sorted(refs)},
        "materialEntities": [str(item) for name in ("IfcMaterialDefinition", "IfcMaterial", "IfcSurfaceStyle",
                                                    "IfcSurfaceTexture") for item in by_type(name)],
        "coordinateEntities": [str(item) for name in ("IfcGeometricRepresentationContext", "IfcProjectedCRS",
                                                      "IfcCoordinateOperation") for item in by_type(name)],
        "worldCoordinateOrigins": [placement.get_axis2placement(item.WorldCoordinateSystem).tolist()
                                   for item in by_type("IfcGeometricRepresentationContext")
                                   if item.is_a() == "IfcGeometricRepresentationContext" and item.WorldCoordinateSystem],
        "sourceMaterialCount": len(by_type("IfcMaterial")),
        "sourceTextureCount": len(by_type("IfcSurfaceTexture")),
    }
    ordered = sorted(floors.values(), key=lambda item: item["elevation"])
    for low, high in zip(ordered, ordered[1:]):
        spacing = high["elevation"] - low["elevation"]
        if spacing > 0:
            records[low["id"]]["nextStoreySpacing"] = spacing
    return groups, floors, records, geo, private


def mesh_geometry(args, materials, document):
    model = trimesh.load_scene(args.input, process=False, resolver={})
    basis = transform(args, z_up=args.z_up)
    components, records = [], {}
    indices = {}
    if document:
        primitives = [p for mesh in document["meshes"] for p in mesh["primitives"]]
        if len(model.geometry) != len(primitives):
            raise ValueError("The reader did not preserve all source glTF primitives.")
        indices = dict(zip(model.geometry, primitives))
    style_cache = {}
    for index, key in enumerate(model.graph.nodes_geometry):
        matrix, name = model.graph[key]
        mesh = model.geometry[name]
        if not isinstance(mesh, trimesh.Trimesh):
            continue
        vertices = coordinates(trimesh.transform_points(mesh.vertices, matrix), args, basis)
        determinant = np.linalg.det(matrix[:3, :3])
        if not np.isfinite(determinant) or abs(determinant) < 1e-14:
            raise ValueError("Invalid or singular source mesh instance transform.")
        faces = mesh.faces[:, ::-1] if determinant < 0 else mesh.faces
        material, uv, normals = 0, None, None
        if document:
            primitive = indices[name]
            if "COLOR_0" in primitive["attributes"]:
                raise ValueError("Bake glTF vertex colours into the material before conversion.")
            raw_id = primitive.get("material")
            if raw_id not in style_cache:
                raw = document["materials"][raw_id] if raw_id is not None else {}
                style_cache[raw_id] = materials.gltf(raw, getattr(mesh.visual, "material", None))
            material = style_cache[raw_id]
            if materials.items[material]["maps"]:
                uv = getattr(mesh.visual, "uv", None)
                if uv is None:
                    raise ValueError("Textured primitive has no supported TEXCOORD_0.")
                uv = uv.copy()
                uv[:, 1] = 1 - uv[:, 1]
            if "NORMAL" in primitive["attributes"]:
                normals = trimesh.util.unitize(mesh.vertex_normals @ np.linalg.inv(matrix[:3, :3]) @ basis)
        data = pack(vertices, faces, uv, normals)
        if len(data):
            guid = f"mesh-{index}"
            components.append((guid, "Mesh", material, data))
            records[guid] = {"id": guid, "type": "Mesh", "sourceNode": str(key), "sourceTransform": matrix.tolist(),
                             "bounds": bounds(data[:, :3]), "element": True, "rendered": True,
                             "styled": materials.items[material]["origin"] == "gltf-source",
                             "textured": bool(materials.items[material]["maps"])}
    units = {"sourceToMetre": args.scale, "sourceAxes": "Z-up" if args.z_up else "Y-up",
             "renderAxes": "X east, Y up, Z south"}
    return {"exterior": components}, {}, records, {"units": units, "storeyCount": None, "buildingCount": None}, {}


def split_assets(out, group, items):
    if not IDENTIFIER.fullmatch(group):
        raise ValueError("Invalid storey ID.")
    capacity = CHUNK_BYTES // (STRIDE * 4 * 3) * 3
    assets, arrays, parts = [], [], {}
    first = 0

    def flush():
        nonlocal first
        if not first:
            return
        array = np.concatenate(arrays)
        data = array.tobytes()
        file = f"{group}-{len(assets)}.f32"
        (out / file).write_bytes(data)
        assets.append({"file": file, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(),
                       "parts": list(parts.values()), "bounds": bounds(array[:, :3])})
        first = 0
        arrays.clear()
        parts.clear()

    for guid, kind, material, data in items:
        for offset in range(0, len(data), capacity):
            block = data[offset:offset + capacity]
            if first + len(block) > capacity:
                flush()
            if guid not in parts:
                parts[guid] = {"id": guid, "type": kind, "bounds": bounds(block[:, :3]), "ranges": []}
            part = parts[guid]
            part["bounds"] = [np.min([part["bounds"][0], block[:, :3].min(axis=0)], axis=0).tolist(),
                              np.max([part["bounds"][1], block[:, :3].max(axis=0)], axis=0).tolist()]
            part["ranges"].append({"first": first, "count": len(block), "material": material})
            arrays.append(block)
            first += len(block)
    flush()
    return assets


def stage(args, review, integrity, registration, materials, groups, floors, records, geo, private):
    rendered = [item for item in records.values() if item.get("rendered")]
    if not rendered:
        raise ValueError("No exportable triangle surfaces; nothing has been staged.")
    low = np.min([item["bounds"][0] for item in rendered], axis=0)
    high = np.max([item["bounds"][1] for item in rendered], axis=0)
    if np.any((high - low)[[0, 2]] <= 0):
        raise ValueError("Invalid building geometry bounds.")
    check_registration(review["buildingId"], registration["anchor"], low, high)
    scopes, totals = summarize(records, review["format"] == "ifc")
    metrics = dict(zip(("extentX", "extentY", "extentZ"), (high - low).tolist()))
    if geo["storeyCount"] is not None:
        metrics["storeyCount"] = geo["storeyCount"]
    scopes["building"] = {"counts": totals, "metrics": metrics}
    comparison_scopes = {**scopes}
    for key, record in records.items():
        if key in scopes:
            continue
        values = {field: record[field] for field in ("overallWidth", "overallHeight", "wallThickness") if field in record}
        if "bounds" in record:
            start, end = record["bounds"]
            values.update(zip(("extentX", "extentY", "extentZ"), (b - a for a, b in zip(start, end))))
        comparison_scopes[key] = {"metrics": values}
    source = {key: review[key] for key in ("name", "url", "license", "licenseUrl", "format", "kind", "sha256")}
    version = {key: review[key] for key in ("buildingId", "version", "updated")}
    quality = {"schema": 1, **version, "sourceSha256": review["sha256"], "coordinates": geo["units"],
               "buildingCount": geo["buildingCount"], "sourceMaterialCount": private.get("sourceMaterialCount"),
               "sourceTextureCount": private.get("sourceTextureCount"),
               "renderTextureCount": len(materials.textures), "scopes": scopes,
               "storeys": [{key: item[key] for key in ("id", "elevation", "elevationBasis", "nextStoreySpacing") if key in item}
                           for item in records.values() if item.get("storeyRecord")],
               "measurements": compare_measurements(args.measurements, review, comparison_scopes)}
    if args.scan_comparison:
        quality["scan"], private["scan"] = compare_scan(args.scan_comparison, review, groups)
    with args.audit_out.open("x", encoding="utf-8") as output:
        json.dump({"schema": 1, **version, **geo, **private, "review": review, "integrity": integrity,
                   "objects": records, "quality": quality}, output, default=str, allow_nan=False)
    args.out.mkdir(parents=True, exist_ok=False)
    exterior = []
    for group, items in groups.items():
        assets = split_assets(args.out, group, items)
        if group not in floors:
            exterior.extend(assets)
        elif assets:
            floor = floors[group]
            floor["assets"] = assets
            items = [point for asset in assets for point in asset["bounds"]]
            floor["yRange"] = [min(point[1] for point in items), max(point[1] for point in items)]
            plan = np.asarray([[x, z] for x, _, z in items] +
                              [point for room in floor["spaces"] for point in room["boundary"]])
            floor["bounds"] = [*plan.min(axis=0).tolist(), *plan.max(axis=0).tolist()]
    manifest = {
        "schema": 2, **version, "accuracy": args.accuracy, "source": source,
        "anchor": registration["anchor"], "datum": registration["datum"], "sourceOrigin": registration["originM"],
        "yaw": registration["yaw"], "bounds": [float(low[0]), float(low[2]), float(high[0]), float(high[2])],
        "yRange": [float(low[1]), float(high[1])], "exterior": exterior,
        "floors": sorted((floor for floor in floors.values() if "assets" in floor), key=lambda floor: floor["elevation"]),
        "materials": materials.items, "textures": {key: item[0] for key, item in materials.textures.items()},
    }
    for file, (_, data) in materials.textures.items():
        (args.out / file).write_bytes(data)
    for name, data in (("quality", quality), ("manifest", manifest)):
        (args.out / f"{name}.json").write_text(json.dumps(data, allow_nan=False) + "\n", encoding="utf-8")
    print(f"Staged {len(rendered)} objects. Review manifest, quality report and redaction before deployment.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--review", required=True, type=Path, help="Private source and coordinate review for this SHA-256")
    parser.add_argument("--out", required=True, type=Path, help="A new private staging directory")
    parser.add_argument("--audit-out", required=True, type=Path, help="Private IFC/mesh record alongside, not inside the package")
    parser.add_argument("--accuracy", required=True, choices=["A", "B", "C"], help="Source grade, not dimensional accuracy")
    parser.add_argument("--scale", type=float, help="Reviewed source-to-metre factor for unitless OBJ")
    parser.add_argument("--z-up", action="store_true", help="OBJ source uses Z-up rather than Y-up")
    parser.add_argument("--ifc-building", help="Verified IfcBuilding GlobalId for files with multiple buildings")
    parser.add_argument("--measurements", type=Path, help="Reviewed, publication-cleared measurements for this version")
    parser.add_argument("--scan-comparison", type=Path, help="Reviewed, prepared scan CSV and corresponding control points")
    parser.add_argument("--scan", action="store_true", help="Require a successful ClamAV scan")
    parser.add_argument("--approved", action="store_true", required=True, help="Confirm authorized use and release/redaction review")
    args = parser.parse_args()
    try:
        for path in (args.input, args.out, args.audit_out):
            assert_private(path)
        review = read_review(args.review)
        fmt = review["format"]
        if review["access"] == "manual" or review.get("allowPublication") is not True:
            raise ValueError("Import paused: a reviewed authorization for derived publication is required.")
        if args.input.suffix.lower() != "." + fmt:
            raise ValueError("The input extension does not match the reviewed format.")
        if args.out.exists() or args.audit_out.exists() or args.out.resolve() in args.audit_out.resolve().parents:
            raise ValueError("Use a new private version directory and a separate new audit file.")
        if fmt == "obj" and (args.scale is None or not np.isfinite(args.scale) or args.scale <= 0):
            raise ValueError("Provide the reviewed --scale for OBJ.")
        if fmt != "obj" and (args.scale is not None or args.z_up):
            raise ValueError("IFC and glTF already have units/axes. --scale/--z-up are OBJ only.")
        registration = review["registration"]
        args.source_origin = registration["originM"]
        args.yaw = registration["yaw"]
        if (len(args.source_origin) != 3 or len(registration["anchor"]) != 2 or
                not np.isfinite([*args.source_origin, args.yaw, *registration["anchor"], registration["datum"]]).all() or
                abs(registration["anchor"][0]) > 180 or abs(registration["anchor"][1]) > 90 or
                not registration.get("evidence", "").strip()):
            raise ValueError("Provide reviewed position, unit, rotation, vertical datum and control-point evidence.")
        args.scale = args.scale or 1
        print("Checking source hash, file integrity and review.", file=sys.stderr)
        integrity, document = inspect(args.input, review, args.scan)
        print("Converting geometry and recording source attribution.", file=sys.stderr)
        materials = Materials()
        geometry = ifc_geometry(args, materials) if fmt == "ifc" else mesh_geometry(args, materials, document)
        stage(args, review, integrity, registration, materials, *geometry)
    except (ValueError, OSError, KeyError, TypeError, RuntimeError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
