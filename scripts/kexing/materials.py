"""Pack the source's authored surfaces; fallback values are not measured materials."""

import hashlib
from io import BytesIO

import numpy as np

MAPS = ("baseColor", "metallicRoughness", "normal", "occlusion", "emissive")


class Materials:
    def __init__(self):
        self.items = []
        self.textures = {}
        self.keys = {}
        self.add("fallback", [.55, .60, .57, 1], .74, 0)

    def add(self, origin, color, roughness, metallic, *, alpha="OPAQUE", emissive=(0, 0, 0), cutoff=.5,
            normal_scale=1, occlusion_strength=1, double_sided=True, maps=None):
        if (alpha not in {"OPAQUE", "MASK", "BLEND"} or len(color) != 4 or len(emissive) != 3 or
                not all(np.isfinite(value) and 0 <= value <= 1 for value in
                        [*color, *emissive, roughness, metallic, cutoff, occlusion_strength]) or
                not np.isfinite(normal_scale) or normal_scale < 0):
            raise ValueError("Invalid source material parameters.")
        key = (origin, tuple(color), roughness, metallic, alpha, tuple(emissive), cutoff,
               normal_scale, occlusion_strength, double_sided, tuple((maps or {}).items()))
        if key not in self.keys:
            self.keys[key] = len(self.items)
            self.items.append({
                "origin": origin, "color": list(color), "roughness": roughness, "metallic": metallic,
                "alpha": alpha, "emissive": list(emissive), "cutoff": cutoff, "normalScale": normal_scale,
                "occlusionStrength": occlusion_strength, "doubleSided": double_sided, "maps": maps or {},
            })
        return self.keys[key]

    def image(self, image):
        if not image or image.width * image.height > 25_000_000:
            raise ValueError("Missing or oversized source texture; prepare a reviewed image before conversion.")
        output = BytesIO()
        image = image.convert("RGBA")
        image.thumbnail((2048, 2048))
        image.info.clear()
        image.save(output, format="PNG")
        data = output.getvalue()
        sha = hashlib.sha256(data).hexdigest()
        file = f"tex-{sha[:24]}.png"
        self.textures.setdefault(file, ({"bytes": len(data), "sha256": sha, "width": image.width,
                                         "height": image.height}, data))
        return file

    def gltf(self, raw, visual):
        pbr = raw.get("pbrMetallicRoughness", {})
        maps = {}
        for key in MAPS:
            if f"{key}Texture" in raw or f"{key}Texture" in pbr:
                maps[key] = self.image(getattr(visual, f"{key}Texture", None))
        return self.add(
            "gltf-source" if raw else "gltf-default", pbr.get("baseColorFactor", [1, 1, 1, 1]),
            pbr.get("roughnessFactor", 1), pbr.get("metallicFactor", 1), maps=maps,
            alpha=raw.get("alphaMode", "OPAQUE"), cutoff=raw.get("alphaCutoff", .5),
            emissive=raw.get("emissiveFactor", [0, 0, 0]), double_sided=raw.get("doubleSided", False),
            normal_scale=raw.get("normalTexture", {}).get("scale", 1),
            occlusion_strength=raw.get("occlusionTexture", {}).get("strength", 1),
        )

    def ifc(self, styles, index):
        if not 0 <= index < len(styles) or not (color := styles[index].get_color()):
            return 0
        if not all(np.isfinite(value) and 0 <= value <= 1 for value in (color.r(), color.g(), color.b())):
            return 0
        alpha = 1 - styles[index].transparency if styles[index].has_transparency() else 1
        return self.add("ifc-surface", [color.r(), color.g(), color.b(), alpha], .74, 0,
                        alpha="BLEND" if alpha < 1 else "OPAQUE")
