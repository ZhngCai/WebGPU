"""Pack approved IFC/GLB/glTF/OBJ geometry as versioned WebGPU building assets."""

import argparse
import json
import re
from collections import defaultdict
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

import numpy as np
import trimesh
from shapely import Polygon, union_all

MAX_ASSET_BYTES = 32 * 1024 * 1024
TOKEN = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}\Z")
IDENTIFIER = re.compile(r"[a-zA-Z0-9_$][a-zA-Z0-9_$-]{0,79}\Z")
IFC_DETAILS = {
    "IfcWall": "wall", "IfcWallStandardCase": "wall", "IfcDoor": "door", "IfcWindow": "window",
    "IfcStair": "stair", "IfcStairFlight": "stair", "IfcTransportElement": "lift",
}


def coordinates(points, args, z_up=False):
    points = np.asarray(points, dtype=np.float64) * args.scale - args.source_origin
    if z_up:
        points = points[:, [0, 2, 1]] * [1, 1, -1]
    theta = np.deg2rad(args.yaw)
    cosine, sine = np.cos(theta), np.sin(theta)
    points = points @ np.array([[cosine, 0, sine], [0, 1, 0], [-sine, 0, cosine]])
    if not np.isfinite(points).all() or np.max(np.abs(points), initial=0) > 50000:
        raise ValueError("Invalid coordinates. Supply a nearby source origin in metres.")
    return points


def pack_triangles(vertices, faces, rgb, roughness, metallic, emission=0):
    triangles = vertices[faces]
    if not len(triangles):
        return np.empty((0, 13), dtype="<f4")
    normals = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    lengths = np.linalg.norm(normals, axis=1)
    valid = lengths > 1e-10
    normals = normals[valid] / lengths[valid, None]
    output = np.empty((len(normals) * 3, 13), dtype="<f4")
    output[:, :3] = triangles[valid].reshape(-1, 3)
    output[:, 3:6] = np.repeat(normals, 3, axis=0)
    output[:, 6:9] = np.clip(rgb, 0, 1)
    output[:, 9:] = [0, roughness, metallic, emission]
    return output


def outline(triangles):
    # Unions preserve concavities. Do not invent a rectangle for unsupported rooms.
    polygons = [Polygon(t[:, [0, 2]]) for t in triangles]
    merged = union_all([shape for shape in polygons if shape.is_valid and shape.area > 1e-7], grid_size=.001)
    if merged.geom_type != "Polygon" or len(merged.interiors) or merged.is_empty:
        return None
    return [list(point) for point in list(merged.exterior.coords)[:-1]]


def from_ifc(args):
    import ifcopenshell
    import ifcopenshell.geom
    from ifcopenshell.util import element, placement, unit

    model = ifcopenshell.open(str(args.input))
    buildings = [item for item in model.by_type("IfcBuilding") if not args.ifc_building or item.GlobalId == args.ifc_building]
    if len(buildings) != 1:
        raise ValueError("Provide a unique --ifc-building GlobalId for IFC files with multiple buildings.")
    below = element.get_decomposition(buildings[0])
    project_scale = unit.calculate_unit_scale(model)
    geom = ifcopenshell.geom.settings()
    geom.set("use-world-coords", True)
    floors = {}
    parts = defaultdict(list)
    properties = {}
    skipped = []
    for item in sorted(below, key=lambda obj: obj.id()):
        guid = getattr(item, "GlobalId", None)
        if not guid:
            continue
        kind = item.is_a()
        if args.properties_out:
            properties[guid] = {"expressId": item.id(), "class": kind, "properties": element.get_psets(item)}
        if kind == "IfcBuildingStorey":
            if item.ObjectPlacement:
                native = placement.get_local_placement(item.ObjectPlacement)[:3, 3] * project_scale
            elif item.Elevation is not None:
                native = [0, 0, item.Elevation * project_scale]
            else:
                skipped.append(guid)
                continue
            elevation = float(coordinates([native], args, z_up=True)[0, 1])
            floors[guid] = {"id": guid, "name": item.Name or guid, "elevation": elevation, "spaces": [], "features": []}
    for item in sorted(below, key=lambda obj: obj.id()):
        if not item.is_a("IfcProduct") or not getattr(item, "Representation", None) or item.is_a("IfcOpeningElement"):
            continue
        if not (item.is_a("IfcSpace") or item.is_a("IfcElement")):
            continue
        guid, kind = item.GlobalId, item.is_a()
        storey = element.get_container(item, ifc_class="IfcBuildingStorey")
        if item.is_a("IfcSpace"):
            parent = element.get_aggregate(item)
            storey = parent if parent and parent.is_a("IfcBuildingStorey") else storey
        floor = floors.get(storey.GlobalId) if storey else None
        try:
            shape = ifcopenshell.geom.create_shape(geom, item)
        except RuntimeError:
            skipped.append(guid)
            continue
        geometry = shape.geometry
        vertices = coordinates(np.asarray(geometry.verts).reshape(-1, 3), args, z_up=True)
        faces = np.asarray(geometry.faces, dtype=np.int64).reshape(-1, 3)
        if not len(faces):
            skipped.append(guid)
            continue
        if item.is_a("IfcSpace"):
            if floor:
                low = float(vertices[:, 1].min())
                bottom = faces[np.all(np.abs(vertices[faces, 1] - low) < .008, axis=1)]
                ring = outline(vertices[bottom])
                if ring:
                    floor["spaces"].append({"id": guid, "name": item.Name or guid,
                                            "boundary": ring, "elevation": low, "height": float(vertices[:, 1].max() - low)})
                else:
                    skipped.append(guid)
            continue
        triangles = []
        style_ids = np.asarray(geometry.material_ids)
        for index in np.unique(style_ids):
            rgb = (.55, .60, .57)
            if 0 <= index < len(geometry.materials):
                color = geometry.materials[int(index)].diffuse
                if color:
                    rgb = (color.r(), color.g(), color.b())
            triangles.append(pack_triangles(vertices, faces[style_ids == index], rgb, .74, 0))
        vertices_packed = np.concatenate(triangles) if triangles else pack_triangles(vertices, faces, (.55, .60, .57), .74, 0)
        group = floor["id"] if floor else "exterior"
        parts[group].append((guid, kind, vertices_packed))
        feature_type = IFC_DETAILS.get(kind)
        if floor and feature_type and (ring := outline(vertices[faces])):
            floor["features"].append({"id": guid, "type": feature_type, "boundary": ring})
    if args.properties_out:
        with args.properties_out.open("x", encoding="utf-8") as output:
            json.dump(properties, output, ensure_ascii=True, default=str)
    print(f"IFC: {len(floors)} storeys, {sum(len(f['spaces']) for f in floors.values())} room outlines, {len(skipped)} unsupported items.")
    return parts, floors


def from_mesh(args):
    model = trimesh.load_scene(args.input, process=False)
    components = []
    for key in model.graph.nodes_geometry:
        transform, geometry_name = model.graph[key]
        mesh = model.geometry[geometry_name]
        if not isinstance(mesh, trimesh.Trimesh):
            continue
        vertices = coordinates(trimesh.transform_points(mesh.vertices, transform), args, z_up=args.z_up)
        style = getattr(mesh.visual, "material", None)
        color = getattr(style, "baseColorFactor", None)
        if color is None:
            color = getattr(style, "diffuse", [145, 158, 145, 255])
        rgb = np.asarray(color[:3], dtype=np.float64)
        if rgb.max() > 1:
            rgb /= 255
        roughness = getattr(style, "roughnessFactor", None)
        metallic = getattr(style, "metallicFactor", None)
        emissive = getattr(style, "emissiveFactor", None)
        faces = mesh.faces[:, ::-1] if np.linalg.det(transform[:3, :3]) < 0 else mesh.faces
        packed = pack_triangles(vertices, faces, rgb, .74 if roughness is None else roughness,
                                0 if metallic is None else metallic, 0 if emissive is None else max(emissive))
        components.append((str(key), "Mesh", packed))
    return {"exterior": components}, {}


def write_assets(args, groups, floors):
    all_points = []
    assets = {}
    for group, items in groups.items():
        if not IDENTIFIER.fullmatch(group):
            raise ValueError(f"Unsupported group ID {group!r}.")
        first = 0
        parts = []
        arrays = []
        for guid, kind, data in items:
            if not len(data):
                continue
            parts.append({"id": guid, "type": kind, "first": first, "count": len(data)})
            first += len(data)
            arrays.append(data)
        if not first:
            continue
        if first * 13 * 4 > MAX_ASSET_BYTES:
            raise ValueError(f"Group {group} exceeds 32 MiB; simplify or split the authorized source.")
        array = np.concatenate(arrays)
        low, high = array[:, :3].min(axis=0), array[:, :3].max(axis=0)
        all_points.extend((low, high))
        asset = {"file": f"{group}.f32", "bytes": array.nbytes, "parts": parts}
        assets[group] = (asset, array)
        if group in floors:
            floor = floors[group]
            floor["asset"] = asset
            plan_points = np.asarray([[low[0], low[2]], [high[0], high[2]]] +
                                     [point for room in floor["spaces"] for point in room["boundary"]])
            floor["bounds"] = [*plan_points.min(axis=0).tolist(), *plan_points.max(axis=0).tolist()]
    if not assets:
        raise ValueError("The input contains no exportable triangle surfaces.")
    low, high = np.min(all_points, axis=0), np.max(all_points, axis=0)
    source = {"name": args.source}
    if args.source_url:
        source["url"] = args.source_url
    manifest = {
        "schema": 1, "buildingId": args.building, "version": args.version,
        "accuracy": args.accuracy, "updated": args.updated, "source": source,
        "anchor": args.anchor, "datum": args.datum, "sourceOrigin": args.source_origin, "yaw": args.yaw,
        "bounds": [float(low[0]), float(low[2]), float(high[0]), float(high[2])], "yRange": [float(low[1]), float(high[1])],
        "floors": sorted((floor for floor in floors.values() if "asset" in floor), key=lambda floor: floor["elevation"]),
    }
    if "exterior" in assets:
        manifest["exterior"] = assets["exterior"][0]
    args.out.mkdir(parents=True, exist_ok=False)
    for asset, array in assets.values():
        array.tofile(args.out / asset["file"])
    (args.out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=True, allow_nan=False) + "\n", encoding="utf-8")
    print(f"{len(assets)} assets written under {args.out}. Review before adding to the model index.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--out", required=True, type=Path, help="New version directory; never overwritten")
    parser.add_argument("--building", required=True, help="Canonical OSM way/<ID> from campus.json")
    parser.add_argument("--version", required=True)
    parser.add_argument("--accuracy", required=True, choices=["A", "B", "C"])
    parser.add_argument("--source", required=True, help="Authorized, public-facing attribution")
    parser.add_argument("--source-url")
    parser.add_argument("--updated", required=True, help="Source date YYYY-MM-DD")
    parser.add_argument("--anchor", required=True, nargs=2, type=float, metavar=("LON", "LAT"))
    parser.add_argument("--datum", required=True, type=float, help="Registration height in viewer metres")
    parser.add_argument("--source-origin", required=True, nargs=3, type=float, metavar=("X", "Y", "Z"))
    parser.add_argument("--yaw", type=float, default=0, help="Degrees about Y, from +X toward +Z")
    parser.add_argument("--scale", type=float, help="Source-to-metre factor for unitless OBJ")
    parser.add_argument("--z-up", action="store_true", help="OBJ source uses Z-up rather than Y-up")
    parser.add_argument("--ifc-building", help="IfcBuilding GlobalId for files with multiple buildings")
    parser.add_argument("--properties-out", type=Path, help="Optional private IFC property file, never public")
    parser.add_argument("--approved", action="store_true", required=True, help="Confirm authorization and redaction")
    args = parser.parse_args()
    try:
        source_format = args.input.suffix.lower()
        if args.out.exists():
            raise ValueError("The version directory already exists.")
        if source_format not in {".ifc", ".glb", ".gltf", ".obj"}:
            raise ValueError("Expected IFC, GLB, glTF or OBJ. Convert other formats before packing.")
        if source_format == ".obj" and (args.scale is None or args.scale <= 0):
            raise ValueError("Provide the explicit --scale for OBJ.")
        if source_format != ".obj" and (args.scale is not None or args.z_up):
            raise ValueError("IFC and glTF already supply a unit and axis; --scale/--z-up are for OBJ only.")
        if not re.fullmatch(r"way/\d+", args.building) or not TOKEN.fullmatch(args.version):
            raise ValueError("Invalid building ID or version.")
        if not np.isfinite([*args.anchor, *args.source_origin, args.datum, args.yaw, args.scale or 1]).all():
            raise ValueError("Registration values must be finite.")
        if abs(args.anchor[0]) > 180 or abs(args.anchor[1]) > 90:
            raise ValueError("Anchor must be WGS84 longitude and latitude.")
        date.fromisoformat(args.updated)
        if args.source_url:
            url = urlsplit(args.source_url)
            if url.scheme not in {"https", "http"} or not url.hostname or url.username or url.password:
                raise ValueError("Public source URL must be HTTP(S) without credentials.")
        if args.properties_out and (source_format != ".ifc" or args.out.resolve() in args.properties_out.resolve().parents
                                    or "public" in args.properties_out.resolve().parts):
            raise ValueError("IFC properties must be exported outside any public folder or asset directory.")
        args.scale = args.scale or 1
        groups, floors = from_ifc(args) if source_format == ".ifc" else from_mesh(args)
        write_assets(args, groups, floors)
    except (ValueError, OSError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
