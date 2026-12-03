"""Build synthetic fixtures in a temporary directory. Nothing is a Kexing deliverable."""

import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from email.message import Message
from importlib.util import find_spec
from pathlib import Path
from urllib.error import HTTPError
from unittest.mock import patch

import numpy as np
import trimesh
from PIL import Image
from shapely import Polygon

TOOLS = Path(__file__).resolve().parents[1] / "scripts" / "kexing"
sys.path.insert(0, str(TOOLS))
from acquire import download
from scan import compare_scan
from source_review import campus_data, inspect, read_review

FIXTURE_BUILDING = "way/456347491"


def sha(data):
    return hashlib.sha256(data).hexdigest()


class PipelineTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.path = Path(temporary.name)
        self.out = self.path / "stage"
        self.private = self.path / "audit.json"
        self.review_path = self.path / "review.json"
        feature = next(item for item in campus_data()["features"] if item["id"] == FIXTURE_BUILDING)
        self.anchor = list(Polygon(feature["points"]).representative_point().coords[0])

    def source_review(self, source, **changes):
        review = {
            "schema": 1, "site": "kexing-nanshan", "buildingId": FIXTURE_BUILDING,
            "version": "fixture", "format": source.suffix[1:], "kind": "mesh", "name": "Test-only synthetic source",
            "license": "Synthetic test", "licenseUrl": "https://example.org/licence",
            "url": "https://example.org/source", "updated": "2026-12-03",
            "identityEvidence": "Test fixture only", "authorizationEvidence": "Test fixture only",
            "access": "authorized-local", "allowPublication": True, "sha256": sha(source.read_bytes()),
            "bytes": source.stat().st_size, "registration": {
                "anchor": self.anchor, "datum": 1, "originM": [0, 0, 0], "yaw": 0,
                "evidence": "Synthetic local-frame control point for this test only",
            },
            **changes,
        }
        self.review_path.write_text(json.dumps(review), encoding="utf-8")
        return review

    def convert(self, source, *extra):
        env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}
        return subprocess.run([
            sys.executable, str(TOOLS / "import_model.py"), str(source),
            "--review", str(self.review_path), "--out", str(self.out), "--audit-out", str(self.private),
            "--approved", "--accuracy", "A", *extra,
        ], capture_output=True, text=True, env=env, timeout=60)

    def test_declines_manual_sources_and_does_not_retry_authorization_errors(self):
        source = self.path / "fixture.ifc"
        source.write_text("ISO-10303-21;\nEND-ISO-10303-21;\n", encoding="ascii")
        url = "https://example.org/fixture.ifc"
        manual = self.source_review(source, access="manual", allowDownload=True, downloadUrl=url)
        with patch("acquire.request") as request:
            with self.assertRaisesRegex(ValueError, "paused"):
                download(manual, self.path / "downloads", False)
            request.assert_not_called()
            request.side_effect = HTTPError(url, 403, "Forbidden", {}, None)
            with self.assertRaisesRegex(ValueError, "authorization"):
                download({**manual, "access": "open"}, self.path / "downloads", False)
            request.assert_called_once()
        self.assertFalse(list(self.path.rglob("receipt.json")))

    def test_retries_only_transient_failures_and_records_private_receipt(self):
        source = self.path / "fixture.obj"
        source.write_text("v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n", encoding="ascii")
        url = "https://example.org/fixture.obj"
        review = self.source_review(source, access="open", allowDownload=True, downloadUrl=url)
        response = io.BytesIO(source.read_bytes())
        response.status = 200
        response.headers = Message()
        response.headers["Content-Type"] = "application/octet-stream"
        response.headers["Content-Length"] = str(review["bytes"])
        with patch("acquire.request", side_effect=[HTTPError(url, 503, "Retry", {}, None), response]) as request, \
                patch("acquire.time.sleep"):
            receipt = download(read_review(self.review_path), self.path / "downloads", False)
            self.assertEqual(request.call_count, 2)
        self.assertEqual(receipt["malware"], "not-run")
        self.assertEqual(receipt["sha256"], review["sha256"])
        self.assertEqual(receipt["state"], "private-quarantine")
        self.assertEqual(Path(receipt["file"]).read_bytes(), source.read_bytes())

    def test_rejects_other_sites_hash_mismatch_and_external_gltf(self):
        model = self.path / "fixture.gltf"
        model.write_text(json.dumps({"asset": {"version": "2.0"}, "meshes": [{"primitives": [{}]}],
                                     "buffers": [{"uri": "other.bin"}]}), encoding="ascii")
        self.source_review(model, site="kexing-qianhai")
        self.assertNotEqual(self.convert(model).returncode, 0)
        review = self.source_review(model)
        with self.assertRaisesRegex(ValueError, "External glTF"):
            inspect(model, review)
        model.write_bytes(model.read_bytes() + b" ")
        result = self.convert(model)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("SHA-256", result.stderr)
        self.assertFalse(self.out.exists())

    def test_converts_ifc_in_millimetres_and_keeps_private_identity_and_relationships(self):
        from ifcopenshell.api import aggregate, context, geometry, material, project, pset, root, spatial, style, unit

        model = project.create_file()
        project_id, site, building, level, next_level, room, wall = (
            root.create_entity(model, cls, name=name) for cls, name in [
                ("IfcProject", "Private fixture"), ("IfcSite", "Test site"), ("IfcBuilding", "Fixture only"),
                ("IfcBuildingStorey", "Ground"), ("IfcBuildingStorey", "Upper"),
                ("IfcSpace", "Review-cleared space"), ("IfcWall", "Private wall name"),
            ]
        )
        unit.assign_unit(model, units=[unit.add_si_unit(model, prefix="MILLI")])
        parent = context.add_context(model, context_type="Model")
        body = context.add_context(model, context_type="Model", context_identifier="Body", target_view="MODEL_VIEW", parent=parent)
        for member, host in [(site, project_id), (building, site), (level, building), (next_level, building), (room, level)]:
            aggregate.assign_object(model, products=[member], relating_object=host)
        containment = spatial.assign_container(model, products=[wall], relating_structure=room)
        for item, height in [(level, 0), (next_level, 4.2), (wall, 0), (room, 0)]:
            matrix = np.eye(4)
            matrix[2, 3] = height
            geometry.edit_object_placement(model, product=item, matrix=matrix)
        assignment = material.add_material(model, name="Fixture material")
        material.assign_material(model, products=[wall], material=assignment)
        appearance = style.add_style(model, name="Fixture style")
        style.add_surface_style(model, style=appearance, attributes={"SurfaceColour": {"Red": .2, "Green": .5, "Blue": .4}, "Transparency": .25})
        for item, thickness in [(wall, .24), (room, 2.9)]:
            shape = geometry.add_wall_representation(model, context=body, length=4, height=3.15, thickness=thickness)
            geometry.assign_representation(model, product=item, representation=shape)
            if item == wall:
                style.assign_representation_styles(model, shape_representation=shape, styles=[appearance])
        pset.edit_pset(model, pset=pset.add_pset(model, product=wall, name="Pset_TestFixture"),
                       properties={"Identifier": "Private-property-not-for-runtime"})
        source = self.path / "fixture.ifc"
        model.write(str(source))
        self.source_review(source, kind="as-built-bim")
        observations = self.path / "measurements.json"
        measurements = {"buildingId": FIXTURE_BUILDING, "version": "fixture", "measurements": [
            {"scope": "building", "metric": "extentY", "value": 3200, "unit": "mm",
             "method": "Synthetic aligned vertical extent", "reference": "as-built-measurement"},
            {"scope": "building", "metric": "extentX", "value": 5, "unit": "m",
             "method": "Synthetic phase value, not building measurement", "reference": "reference-only"},
            {"scope": level.GlobalId, "metric": "elevation", "value": 0, "unit": "m",
             "method": "Synthetic local elevation, same datum", "reference": "as-built-measurement"},
        ]}
        for observation in measurements["measurements"]:
            observation.update(source="Synthetic measurements only", date="2026-12-03")
        observations.write_text(json.dumps(measurements), encoding="utf-8")
        result = self.convert(source, "--measurements", str(observations))
        self.assertEqual(result.returncode, 0, result.stderr)
        manifest = json.loads((self.out / "manifest.json").read_bytes())
        audit = json.loads(self.private.read_bytes())
        quality = json.loads((self.out / "quality.json").read_bytes())
        self.assertEqual(audit["units"]["sourceToMetre"], .001)
        self.assertEqual(audit["objects"][site.GlobalId]["type"], "IfcSite")
        self.assertEqual(audit["objects"][wall.GlobalId]["spaces"], [room.GlobalId])
        self.assertIn("IfcRelContainedInSpatialStructure", audit["relationships"][str(containment.id())])
        self.assertEqual(audit["objects"][wall.GlobalId]["properties"]["Pset_TestFixture"]["Identifier"], "Private-property-not-for-runtime")
        self.assertEqual(manifest["floors"][0]["spaces"][0]["id"], room.GlobalId)
        self.assertEqual(manifest["floors"][0]["assets"][0]["parts"][0]["id"], wall.GlobalId)
        self.assertNotIn("Private-property", (self.out / "manifest.json").read_text())
        self.assertAlmostEqual(manifest["yRange"][1], 3.15, places=5)
        self.assertTrue(any(surface["origin"] == "ifc-surface" and surface["alpha"] == "BLEND" for surface in manifest["materials"]))
        self.assertEqual(quality["scopes"]["building"]["metrics"]["storeyCount"], 2)
        self.assertAlmostEqual(quality["scopes"][level.GlobalId]["metrics"]["nextStoreySpacing"], 4.2)
        self.assertAlmostEqual(quality["measurements"][0]["absoluteError"], .05, places=5)
        self.assertIsNone(quality["measurements"][1]["absoluteError"])
        self.assertIsNone(quality["measurements"][2]["relativeError"])

    def test_preserves_embedded_maps_and_transforms_but_does_not_promote_mesh_to_bim(self):
        color = Image.new("RGBA", (4, 4), (194, 36, 64, 236))
        normal = Image.new("RGB", (4, 4), (128, 128, 255))
        surface = trimesh.visual.material.PBRMaterial(baseColorTexture=color, normalTexture=normal,
                                                     roughnessFactor=.37, metallicFactor=.13, alphaMode="MASK")
        model = trimesh.creation.box(extents=(4, 3, 2))
        model.visual = trimesh.visual.texture.TextureVisuals(uv=np.tile([.25, .6], (len(model.vertices), 1)), material=surface)
        source = self.path / "fixture.glb"
        source.write_bytes(trimesh.Scene(model).export(file_type="glb"))
        self.source_review(source, kind="as-built-bim")
        self.assertIn("not an as-built BIM", self.convert(source).stderr)
        self.source_review(source)
        result = self.convert(source)
        self.assertEqual(result.returncode, 0, result.stderr)
        manifest = json.loads((self.out / "manifest.json").read_bytes())
        style_spec = manifest["materials"][1]
        self.assertEqual(style_spec["alpha"], "MASK")
        self.assertAlmostEqual(style_spec["roughness"], .37)
        self.assertEqual(set(style_spec["maps"]), {"baseColor", "normal"})
        for file, texture in manifest["textures"].items():
            self.assertEqual(sha((self.out / file).read_bytes()), texture["sha256"])
        vertices = np.fromfile(self.out / manifest["exterior"][0]["file"], dtype="<f4").reshape(-1, 8)
        np.testing.assert_allclose(vertices[:, 6:], np.tile([.25, .4], (len(vertices), 1)), atol=1e-6)
        self.assertEqual(json.loads((self.out / "quality.json").read_bytes())["measurements"], [])

    @unittest.skipUnless(find_spec("rtree") and find_spec("scipy"), "optional scan validation needs rtree and scipy")
    def test_scan_checks_independent_controls_and_surface_distance_without_rescaling(self):
        points = self.path / "scan.csv"
        points.write_text("100,100,15\n200,100,25\n", encoding="ascii")
        review = {"buildingId": FIXTURE_BUILDING, "version": "fixture"}
        observations = {
            **review, "publishSummary": True, "authorizationEvidence": "Generated in test",
            "source": "Synthetic only", "license": "Test only", "date": "2026-12-03", "unit": "cm", "method": "Synthetic scan",
            "url": "https://example.org/scan", "points": points.name, "sha256": sha(points.read_bytes()),
            "pairs": [{"scan": [p[0] * 100, p[1] * 100, 0], "model": [*p, 0], "use": "fit" if i < 3 else "check"}
                      for i, p in enumerate([(0, 0), (3, 0), (0, 3), (1, 1)])],
        }
        fixture = self.path / "scan.json"
        fixture.write_text(json.dumps(observations), encoding="utf-8")
        surface = np.zeros((3, 8), dtype=np.float32)
        surface[:, :3] = [[0, 0, 0], [5, 0, 0], [0, 5, 0]]
        result, private = compare_scan(fixture, review, {"exterior": [("fixture", "Mesh", 0, surface)]})
        self.assertAlmostEqual(result["meanDistanceM"], .2)
        self.assertAlmostEqual(result["checkRmseM"], 0)
        self.assertAlmostEqual(np.linalg.det(private["rotation"]), 1)
