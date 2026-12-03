"""Trust boundary for offline Kexing source files. A review is a human assertion, not proof by software."""

import hashlib
import json
import re
import shutil
import struct
import subprocess
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
FORMATS = {"ifc", "glb", "gltf", "obj"}
KINDS = {"as-built-bim", "survey", "drawing", "mesh"}
MAX_INPUT = 1024**3
TOKEN = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}\Z")
IDENTIFIER = re.compile(r"[a-zA-Z0-9_$][a-zA-Z0-9_$-]{0,79}\Z")
SHA256 = re.compile(r"[0-9a-f]{64}\Z")


def iso_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("Expected a source date in YYYY-MM-DD format.")
    return date.fromisoformat(value)


def public_url(value):
    if not isinstance(value, str) or any(char.isspace() or char == "\\" for char in value):
        raise ValueError("Expected a public HTTPS URL.")
    url = urlsplit(value)
    if url.scheme != "https" or not url.hostname or url.username is not None or url.password is not None:
        raise ValueError("Expected a public HTTPS URL without credentials.")
    return url


def assert_private(path):
    if "public" in path.resolve().parts or (ROOT / "dist") in path.resolve().parents:
        raise ValueError("Keep original and private review files outside public and dist.")


def campus_data():
    return json.loads((ROOT / "public/kexing/campus.json").read_text(encoding="utf-8"))


def read_review(path):
    assert_private(path)
    review = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(review, dict) or review.get("schema") != 1 or review.get("site") != "kexing-nanshan":
        raise ValueError("A reviewed Nanshan Kexing source (schema 1) is required.")
    for field in ("buildingId", "version", "name", "license", "identityEvidence", "authorizationEvidence"):
        if not isinstance(review.get(field), str) or not review[field].strip():
            raise ValueError(f"Missing reviewed source field: {field}.")
    campus = campus_data()
    if review["buildingId"] not in {item["id"] for item in campus["features"] if item.get("campus")}:
        raise ValueError("Source does not identify a named building in the Nanshan campus.")
    if not TOKEN.fullmatch(review["version"]) or review.get("format") not in FORMATS or review.get("kind") not in KINDS:
        raise ValueError("Invalid reviewed version, format or model kind.")
    if review["format"] != "ifc" and review["kind"] == "as-built-bim":
        raise ValueError("A triangle mesh is not an as-built BIM model.")
    if review.get("access") not in {"open", "authorized-local", "manual"}:
        raise ValueError("Unknown source access state.")
    for field in ("url", "licenseUrl"):
        url = public_url(review.get(field))
        if url.query or url.fragment:
            raise ValueError("Use canonical source/licence links without tokens or queries.")
    iso_date(review.get("updated"))
    if (not SHA256.fullmatch(str(review.get("sha256"))) or type(review.get("bytes")) is not int or
            not 0 < review["bytes"] <= MAX_INPUT):
        raise ValueError("Review must bind the exact file SHA-256 and byte size.")
    return review


def gltf_document(path, fmt):
    if fmt == "gltf":
        # This workflow accepts embedded data: the reviewed hash covers every texture and buffer.
        if path.stat().st_size > 128 * 1024**2:
            raise ValueError("Large embedded glTF must be provided as a self-contained GLB.")
        document = json.loads(path.read_text(encoding="utf-8"))
    else:
        with path.open("rb") as stream:
            header = stream.read(20)
            if len(header) != 20:
                raise ValueError("Truncated GLB header.")
            magic, version, total, size, kind = struct.unpack("<4sIII4s", header)
            if (magic, version, kind) != (b"glTF", 2, b"JSON") or total != path.stat().st_size or \
                    not 0 < size <= min(total - 20, 32 * 1024**2) or size % 4:
                raise ValueError("Invalid GLB header or JSON chunk.")
            document = json.loads(stream.read(size))
            if stream.tell() != total:
                binary_header = stream.read(8)
                if len(binary_header) != 8:
                    raise ValueError("Truncated GLB binary chunk.")
                length, kind = struct.unpack("<I4s", binary_header)
                if kind != b"BIN\0" or length % 4 or stream.tell() + length != total:
                    raise ValueError("Invalid GLB binary chunk.")
                buffers = document.get("buffers", [])
                if not buffers or not 0 <= length - buffers[0]["byteLength"] <= 3 or "uri" in buffers[0]:
                    raise ValueError("GLB binary chunk does not match its declared buffer.")
            elif any("uri" not in item for item in document.get("buffers", [])):
                raise ValueError("GLB declares a missing binary chunk.")
    if not isinstance(document, dict) or document.get("asset", {}).get("version") != "2.0" or not document.get("meshes"):
        raise ValueError("Expected glTF 2.0 with geometry.")
    for key in ("buffers", "images"):
        for item in document.get(key, []):
            if "uri" in item and not str(item["uri"]).startswith("data:"):
                raise ValueError("External glTF buffers or images are not included in the reviewed checksum.")
    if any(document.get(key) for key in ("extensionsUsed", "extensionsRequired", "skins", "animations")):
        raise ValueError("Export static core glTF 2.0 geometry without extensions, skins or animation.")
    for material in document.get("materials", []):
        textures = [value for key, value in material.items() if key.endswith("Texture")]
        textures += [value for key, value in material.get("pbrMetallicRoughness", {}).items() if key.endswith("Texture")]
        if any(value.get("texCoord", 0) != 0 for value in textures):
            raise ValueError("Only TEXCOORD_0 is supported.")
    if any(sampler.get(f"wrap{axis}", 10497) != 10497 for sampler in document.get("samplers", []) for axis in "ST"):
        raise ValueError("Re-export with repeat wrapping for runtime textures.")
    if any(primitive.get("targets") or primitive.get("mode", 4) != 4
           for mesh in document["meshes"] for primitive in mesh["primitives"]):
        raise ValueError("Only static triangle primitives are supported.")
    return document


def sha256_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024**2), b""):
            digest.update(block)
    return digest.hexdigest()


def inspect(path, review, scan=False):
    fmt = review["format"]
    size = path.stat().st_size
    if size != review["bytes"] or sha256_file(path) != review["sha256"]:
        raise ValueError("File size or SHA-256 does not match the source review.")
    with path.open("rb") as stream:
        head = stream.read(4096).lstrip()
        stream.seek(max(0, size - 4096))
        tail = stream.read().rstrip()
    malware = "not-run"
    if scan:
        scanner = shutil.which("clamscan")
        if not scanner:
            raise ValueError("ClamAV is unavailable; malware check was not performed.")
        result = subprocess.run([scanner, "--no-summary", str(path.resolve())], capture_output=True, timeout=300)
        if result.returncode:
            raise ValueError(f"ClamAV rejected the file or failed (exit {result.returncode}).")
        malware = "passed-clamav"
    if fmt == "ifc" and not (head.startswith(b"ISO-10303-21;") and tail.endswith(b"END-ISO-10303-21;")):
        raise ValueError("Not a complete IFC STEP file.")
    if fmt == "obj":
        # OBJ may reference arbitrary local files via an MTL. Require closed geometry-only OBJ.
        with path.open("rb") as stream:
            prefixes = {fields[0].lower() for row in stream if (fields := row.split(None, 1))}
        if not {b"v", b"f"} <= prefixes or prefixes & {b"mtllib", b"call", b"csh"} or b"\0" in head:
            raise ValueError("Expected geometry-only OBJ without external dependencies.")
    gltf = gltf_document(path, fmt) if fmt in {"glb", "gltf"} else None
    return {"sha256": review["sha256"], "bytes": size, "malware": malware}, gltf
