struct Studio {
  vp: mat4x4f,
  lightVP: mat4x4f,
  eye: vec4f,
  sun: vec4f,
  lamp: vec4f,
  params: vec4f,
}

struct Object {
  model: mat4x4f,
  tint: vec4f,
}

@group(0) @binding(0) var<uniform> studio: Studio;
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowSampler: sampler_comparison;
@group(1) @binding(0) var<uniform> subject: Object;
@group(2) @binding(0) var sceneColor: texture_2d<f32>;
@group(2) @binding(1) var glassSampler: sampler;

struct Surface {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
}

@vertex
fn drawMesh(@location(0) point: vec3f, @location(1) normal: vec3f) -> Surface {
  let world = subject.model * vec4f(point, 1.0);
  return Surface(studio.vp * world, world.xyz, (subject.model * vec4f(normal, 0.0)).xyz);
}

@vertex
fn drawShadow(@location(0) point: vec3f) -> @builtin(position) vec4f {
  return studio.lightVP * subject.model * vec4f(point, 1.0);
}

fn shadow(world: vec3f, n: vec3f) -> f32 {
  if (studio.params.y < 0.5) { return 1.0; }
  let clip = studio.lightVP * vec4f(world + n * 0.008, 1.0);
  let ndc = clip.xyz / clip.w;
  let uv = ndc.xy * vec2f(0.5, -0.5) + 0.5;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)) || ndc.z > 1.0) { return 1.0; }
  let texel = 1.0 / vec2f(textureDimensions(shadowMap));
  var lit = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      lit += textureSampleCompareLevel(shadowMap, shadowSampler, uv + vec2f(f32(x), f32(y)) * texel, ndc.z - 0.0008);
    }
  }
  return lit / 9.0;
}

fn environment(ray: vec3f) -> vec3f {
  let warm = 0.5 + 0.5 * cos(studio.params.x * 0.59);
  let horizon = 0.5 + 0.5 * ray.y;
  let sky = mix(vec3f(0.16, 0.13, 0.25), vec3f(0.28, 0.43, 0.66), horizon);
  let window = pow(max(0.0, dot(ray, normalize(vec3f(-0.64, 0.54, 0.67)))), 30.0);
  let strip = pow(max(0.0, dot(ray, normalize(vec3f(0.65, 0.35, -0.62)))), 15.0);
  let floor = smoothstep(0.17, 0.24, -ray.y) * smoothstep(-0.97, -0.87, ray.y);
  return sky * (0.76 + warm * 0.19) + vec3f(0.97, 0.92, 0.87) * window
    + vec3f(0.39, 0.67, 1.0) * strip + vec3f(0.11, 0.14, 0.20) * floor;
}

fn lampAt(world: vec3f) -> vec4f {
  let offset = studio.lamp.xyz - world;
  let d2 = max(0.06, dot(offset, offset));
  return vec4f(offset * inverseSqrt(d2), studio.lamp.w * 1.7 / (1.0 + d2));
}

fn gloss(n: vec3f, v: vec3f, l: vec3f, tightness: f32) -> f32 {
  return pow(max(0.0, dot(n, normalize(v + l + vec3f(0.00001)))), tightness);
}

@fragment
fn opaque(surface: Surface) -> @location(0) vec4f {
  let n = normalize(surface.normal);
  let v = normalize(studio.eye.xyz - surface.world);
  let lamp = lampAt(surface.world);
  let visibility = shadow(surface.world, n);
  let directional = studio.sun.w * max(0.0, dot(n, studio.sun.xyz)) * (0.12 + 0.88 * visibility);
  let local = lamp.w * max(0.0, dot(n, lamp.xyz));
  let material = subject.tint.w;
  let warm = vec3f(1.0, 0.64, 0.40);
  let cool = vec3f(0.79, 0.88, 1.0);
  let albedo = subject.tint.xyz;
  var color = albedo * (vec3f(0.24, 0.23, 0.30) + directional * 0.66 * cool + local * warm);
  if (material < 0.5) {
    let relative = clamp(dot(n, v), 0.0, 1.0);
    let fresnel = pow(1.0 - relative, 4.0);
    let reflection = environment(reflect(-v, n)) * (0.68 + fresnel * 0.47);
    let highlight = gloss(n, v, studio.sun.xyz, 76.0) * directional * cool
      + gloss(n, v, lamp.xyz, 53.0) * local * warm;
    color = reflection * (0.55 + 0.45 * albedo) + highlight * 0.58 + color * 0.095;
  } else if (material > 2.5) {
    let coordinate = surface.world.xz * 1.18;
    let edge = abs(fract(coordinate + 0.5) - 0.5);
    let grid = clamp((1.0 - smoothstep(0.007, 0.020 + fwidth(coordinate.x), edge.x))
      + (1.0 - smoothstep(0.007, 0.020 + fwidth(coordinate.y), edge.y)), 0.0, 1.0);
    color = mix(color, color + vec3f(0.065, 0.075, 0.097), grid * 0.5);
    let haze = smoothstep(8.0, 19.0, length(surface.world - studio.eye.xyz));
    color = mix(color, vec3f(0.085, 0.10, 0.15), haze);
  } else {
    color += gloss(n, v, studio.sun.xyz, 12.0) * directional * 0.17 * cool
      + gloss(n, v, lamp.xyz, 9.0) * local * 0.13 * warm;
  }
  return vec4f(color * (0.96 + 0.04 * cos(studio.params.x * 0.6)), 1.0);
}

@fragment
fn glass(surface: Surface) -> @location(0) vec4f {
  let n = normalize(surface.normal);
  let v = normalize(studio.eye.xyz - surface.world);
  let incoming = max(0.0, dot(n, v));
  let fresnel = 0.042 + 0.958 * pow(1.0 - incoming, 4.0);
  let ray = refract(-v, n, 1.0 / 1.45);
  let projected = studio.vp * vec4f(surface.world + ray * 0.66, 1.0);
  let origin = surface.position.xy * studio.params.zw;
  let shifted = projected.xy / projected.w * vec2f(0.5, -0.5) + 0.5;
  let offset = (shifted - origin) * 1.35;
  let green = textureSample(sceneColor, glassSampler, origin + offset).g;
  let red = textureSample(sceneColor, glassSampler, origin + offset * 1.06).r;
  let blue = textureSample(sceneColor, glassSampler, origin + offset * 0.94).b;
  let transmission = vec3f(red, green, blue) * vec3f(0.70, 0.92, 1.05) + vec3f(0.035, 0.085, 0.12) * incoming;
  let reflection = environment(reflect(-v, n));
  let lamp = lampAt(surface.world);
  let key = studio.sun.w * gloss(n, v, studio.sun.xyz, 64.0) * shadow(surface.world, n);
  let bloom = lamp.w * gloss(n, v, lamp.xyz, 37.0);
  return vec4f(mix(transmission, reflection, min(1.0, fresnel + 0.17)) + key * 0.59 + bloom * vec3f(1.0, 0.71, 0.53), 1.0);
}

@fragment
fn backdrop(vertex: ScreenVertex) -> @location(0) vec4f {
  let halo = exp(-dot(vertex.uv - 0.5, vertex.uv - 0.5) * 5.0);
  let tint = mix(vec3f(0.13, 0.13, 0.18), vec3f(0.13, 0.15, 0.23), 0.5 + 0.5 * sin(studio.params.x * 0.42));
  return vec4f(vec3f(0.038, 0.043, 0.064) + tint * halo * 0.65, 1.0);
}
