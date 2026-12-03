"""Rigid, unit-preserving point cloud alignment with independent control checks."""

import json
from pathlib import Path

import numpy as np
import trimesh

from source_review import assert_private, iso_date, public_url, sha256_file


def xyz(values):
    points = np.asarray(values, dtype=np.float64)
    if points.ndim != 2 or points.shape[1] != 3 or not len(points) or not np.isfinite(points).all():
        raise ValueError("Expected finite XYZ points.")
    return points


def compare_scan(path, review, groups):
    assert_private(path)
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("buildingId") != review["buildingId"] or data.get("version") != review["version"] or \
            data.get("publishSummary") is not True or not data.get("authorizationEvidence", "").strip():
        raise ValueError("The scan needs matching building/version and authorization for the derived report.")
    for field in ("source", "license", "method"):
        if not isinstance(data[field], str) or not data[field].strip():
            raise ValueError(f"Missing scan {field}.")
    url = public_url(data["url"])
    if url.query or url.fragment:
        raise ValueError("Use an unsigned public-facing scan source URL.")
    iso_date(data["date"])
    source = (path.parent / Path(data["points"])).resolve()
    assert_private(source)
    if not 0 < source.stat().st_size <= 64 * 1024**2 or sha256_file(source) != data["sha256"]:
        raise ValueError("Prepared scan CSV exceeds the budget or differs from the reviewed checksum.")
    scale = {"m": 1, "cm": .01, "mm": .001}[data["unit"]]
    pairs = data["pairs"]
    measured = xyz([item["scan"] for item in pairs]) * scale
    expected = xyz([item["model"] for item in pairs])
    fit = np.asarray([item["use"] == "fit" for item in pairs])
    if any(item["use"] not in {"fit", "check"} for item in pairs) or sum(fit) < 3 or fit.all() or \
            len(np.unique(measured, axis=0)) != len(pairs) or len(np.unique(expected, axis=0)) != len(pairs):
        raise ValueError("Provide at least three distinct fit points and at least one separate check point.")
    m = measured[fit].mean(axis=0)
    e = expected[fit].mean(axis=0)
    if min(np.linalg.matrix_rank(measured[fit] - m), np.linalg.matrix_rank(expected[fit] - e)) < 2:
        raise ValueError("Control points cannot be collinear.")
    u, _, vt = np.linalg.svd((measured[fit] - m).T @ (expected[fit] - e))
    handedness = np.linalg.det(u @ vt)
    rotation = u @ np.diag([1, 1, np.sign(handedness)]) @ vt
    translation = e - m @ rotation
    residual = np.linalg.norm(measured @ rotation + translation - expected, axis=1)
    scope = data.get("scope", "building")
    arrays = [array[:, :3] for items in groups.values() for guid, _, _, array in items
              if scope == "building" or guid == scope]
    if not arrays:
        raise ValueError("Scan scope must be the building or a rendered component.")
    vertices = np.concatenate(arrays)
    mesh = trimesh.Trimesh(vertices=vertices, faces=np.arange(len(vertices)).reshape(-1, 3), process=False)
    points = xyz(np.loadtxt(source, delimiter=",", ndmin=2)) * scale
    try:
        # Batch nearest-triangle queries so large prepared samples do not occupy the browser or unbounded RAM.
        distances = np.concatenate([
            trimesh.proximity.closest_point(mesh, batch @ rotation + translation)[1]
            for batch in np.array_split(points, (len(points) + 511) // 512)
        ])
    except ModuleNotFoundError as error:
        raise ValueError("Install the optional rtree and scipy packages for scan-to-triangle validation.") from error
    summary = {
        **{key: data[key] for key in ("source", "url", "license", "date", "method", "sha256")},
        "scope": scope, "points": len(points), "checkPoints": int((~fit).sum()),
        "fitRmseM": float(np.sqrt(np.mean(residual[fit] ** 2))), "checkRmseM": float(np.sqrt(np.mean(residual[~fit] ** 2))),
        "meanDistanceM": float(distances.mean()), "p95DistanceM": float(np.percentile(distances, 95)),
        "maxDistanceM": float(distances.max()),
    }
    return summary, {"review": data, "rotation": rotation.tolist(), "translation": translation.tolist(),
                     "controlResidualMetres": residual.tolist()}
