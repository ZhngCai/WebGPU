struct Light {
  point: vec4f,
  emission: vec4f,
}
struct Studio {
  vp: mat4x4f,
  inverse: mat4x4f,
  lightVP: mat4x4f,
  eye: vec4f,
  size: vec4f,
  options: vec4f,
  lights: array<Light, 2>,
}
struct Subject {
  position: vec4f,
  shape: vec4f,
  color: vec4f,
  optical: vec4f,
  x: vec4f,
  y: vec4f,
  z: vec4f,
}
@group(0) @binding(0) var<uniform> studio: Studio;
@group(0) @binding(1) var<storage, read> subjects: array<Subject>;
const FLOOR = 5u;

fn rotation(s: Subject) -> mat3x3f { return mat3x3f(s.x.xyz, s.y.xyz, s.z.xyz); }

fn studioRay(uv: vec2f) -> vec3f {
  let ndc = uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0);
  let point = studio.inverse * vec4f(ndc, 1.0, 1.0);
  return normalize(point.xyz / point.w - studio.eye.xyz);
}

fn gallery(ray: vec3f) -> vec3f {
  let up = smoothstep(-0.55, 0.87, ray.y);
  let window = pow(max(0.0, dot(ray, normalize(vec3f(-0.52, 0.62, 0.63)))), 23.0);
  let strip = pow(max(0.0, dot(ray, normalize(vec3f(0.50, 0.34, -0.71)))), 12.0);
  let overhead = exp(-pow((ray.x + ray.y * 0.53 - 0.16) * 14.0, 2.0)) * smoothstep(0.32, 0.96, ray.y);
  let floorGlow = exp(-pow((ray.y + 0.12) * 5.2, 2.0));
  return mix(vec3f(0.013, 0.018, 0.036), vec3f(0.080, 0.113, 0.172), up)
    + window * vec3f(3.5, 2.5, 1.69) + strip * vec3f(0.30, 0.98, 2.04)
    + overhead * vec3f(0.90, 1.28, 1.65) + floorGlow * vec3f(0.049, 0.035, 0.076);
}

fn pixelColor(color: vec3f) -> vec3f {
  let x = max(vec3f(0.0), color);
  return pow(x / (x + 0.65), vec3f(0.55));
}

fn pigment(id: u32, p: vec3f) -> vec3f {
  if (id != FLOOR) { return subjects[id].color.rgb; }
  let tile = p.xz * 1.20;
  let f = abs(fract(tile + 0.5) - 0.5);
  let line = 1.0 - smoothstep(0.013, 0.046, min(f.x, f.y));
  let checker = fract((floor(tile.x) + floor(tile.y)) * 0.5) * 2.0;
  return mix(vec3f(0.062, 0.078, 0.12), vec3f(0.103, 0.117, 0.16), checker) + line * vec3f(0.046, 0.058, 0.082);
}

fn fresnel(cosine: f32, base: vec3f) -> vec3f {
  return base + (1.0 - base) * pow(1.0 - clamp(cosine, 0.0, 1.0), 5.0);
}

fn baseReflectance(s: Subject, tint: vec3f) -> vec3f {
  let f = (s.optical.y - 1.0) / (s.optical.y + 1.0);
  return mix(vec3f(f * f), tint, s.optical.x);
}

fn directMaterial(p: vec3f, n: vec3f, view: vec3f, id: u32, light: Light, l: vec3f) -> vec3f {
  let s = subjects[id];
  let tint = pigment(id, p);
  let facing = max(0.0, dot(n, l));
  if (facing <= 0.0) { return vec3f(0.0); }
  let rough = max(s.color.w, 0.045);
  let halfway = normalize(view + l + vec3f(0.00002));
  let gloss = min(210.0, 2.0 / (rough * rough) - 1.0);
  let reflection = fresnel(dot(view, halfway), baseReflectance(s, tint));
  let specular = reflection * pow(max(0.0, dot(n, halfway)), gloss) * min(19.0, 0.21 * gloss + 1.0) * studio.options.z;
  let diffuse = tint * (1.0 - s.optical.x) * (1.0 - s.optical.z) * (1.0 - reflection) * 0.72;
  let delta = light.point.xyz - p;
  return (diffuse + specular) * light.emission.rgb * (light.emission.w * facing / (1.0 + dot(delta, delta)));
}

// Approximate contact occlusion from nearby bounding spheres, shared with the raster reference.
fn contact(p: vec3f, n: vec3f, id: u32) -> f32 {
  var occlusion = 0.0;
  for (var i = 0u; i < FLOOR; i++) {
    if (i == id) { continue; }
    let s = subjects[i];
    let d = s.position.xyz - p;
    let bound = s.shape.w;
    let distance = max(bound, length(d));
    occlusion += max(0.0, dot(n, d / distance)) * pow(bound / distance, 3.0);
  }
  return clamp(1.0 - occlusion * studio.options.w * 0.82, 0.26, 1.0);
}
