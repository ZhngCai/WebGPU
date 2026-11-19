@group(0) @binding(2) var shadowMap: texture_depth_2d;
@group(0) @binding(3) var shadowSampler: sampler_comparison;

struct MeshVertex {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) @interpolate(flat) id: u32,
}

fn meshPoint(p: vec3f, s: Subject) -> vec3f {
  var scale = s.shape.xyz;
  if (s.position.w == 0.0) { scale = vec3f(s.shape.x); }
  if (s.position.w == 2.0) { scale = vec3f(1.0); }
  return s.position.xyz + rotation(s) * (p * scale);
}

@vertex
fn drawRaster(@location(0) p: vec3f, @location(1) n: vec3f, @builtin(instance_index) id: u32) -> MeshVertex {
  let subject = subjects[id];
  let world = meshPoint(p, subject);
  return MeshVertex(studio.vp * vec4f(world, 1.0), world, rotation(subject) * n, id);
}

@vertex
fn drawShadow(@location(0) p: vec3f, @builtin(instance_index) id: u32) -> @builtin(position) vec4f {
  return studio.lightVP * vec4f(meshPoint(p, subjects[id]), 1.0);
}

fn shadow(p: vec3f, n: vec3f) -> f32 {
  let quality = studio.options.y;
  if (quality < 0.5) { return 1.0; }
  let clip = studio.lightVP * vec4f(p + n * 0.013, 1.0);
  let uvz = clip.xyz / clip.w;
  let uv = uvz.xy * vec2f(0.5, -0.5) + 0.5;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)) || uvz.z < 0.0 || uvz.z > 1.0) { return 1.0; }
  if (quality < 1.5) { return textureSampleCompareLevel(shadowMap, shadowSampler, uv, uvz.z - 0.0012); }
  let taps = select(1, 2, quality > 2.5);
  let stride = select(1.5, 1.9, quality > 2.5) / vec2f(textureDimensions(shadowMap));
  var result = 0.0;
  for (var y = -taps; y <= taps; y++) {
    for (var x = -taps; x <= taps; x++) {
      result += textureSampleCompareLevel(shadowMap, shadowSampler, uv + vec2f(f32(x), f32(y)) * stride, uvz.z - 0.0012);
    }
  }
  return result / f32((taps * 2 + 1) * (taps * 2 + 1));
}

@fragment
fn rasterSolid(input: MeshVertex) -> @location(0) vec4f {
  let id = input.id;
  let s = subjects[id];
  let p = input.world;
  let n = normalize(input.normal);
  let view = normalize(studio.eye.xyz - p);
  let tint = pigment(id, p);
  let ao = contact(p, n, id);
  let f = fresnel(dot(view, n), baseReflectance(s, tint)) * studio.options.z;
  let reflected = mix(gallery(reflect(-view, n)), gallery(n) * 0.75, s.color.w * s.color.w);
  var color = tint * vec3f(0.22, 0.27, 0.39) * ao * (1.0 - s.optical.x) + reflected * f;
  if (s.optical.z > 0.5) {
    let direction = refract(-view, n, 1.0 / s.optical.y);
    color = mix(gallery(direction) * tint, gallery(-n) * tint, s.color.w * s.color.w) * (1.0 - f) + reflected * f;
  }
  for (var i = 0u; i < 2u; i++) {
    let lamp = studio.lights[i];
    var visible = 1.0;
    if (i == 0u) { visible = shadow(p, n); }
    color += directMaterial(p, n, view, id, lamp, normalize(lamp.point.xyz - p)) * visible;
  }
  if (id == FLOOR) { color = mix(color, gallery(-view), smoothstep(8.0, 19.0, distance(p, studio.eye.xyz))); }
  return vec4f(pixelColor(color), 1.0);
}

@fragment
fn rasterBackdrop(v: ScreenVertex) -> @location(0) vec4f {
  return vec4f(pixelColor(gallery(studioRay(v.uv))), 1.0);
}
