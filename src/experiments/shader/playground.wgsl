struct Uniforms {
  vp: mat4x4f,
  model: mat4x4f,
  eye: vec4f,
  params: vec4f,
}

@group(0) @binding(0) var<uniform> u: Uniforms;

struct Surface {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) local: vec3f,
  @location(2) normal: vec3f,
}

fn displacement(p: vec3f) -> f32 {
  return (noise3(p * u.params.y * 1.35 + vec3f(0.0, u.params.x * 0.35, u.params.x * 0.19)) - 0.5) * 0.23;
}

@vertex
fn mesh(@location(0) p: vec3f, @location(1) normal: vec3f) -> Surface {
  var point = p;
  var n = normal;
  if (u.params.z > 0.5) {
    let amount = displacement(p);
    let tangent = normalize(cross(normal, select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(normal.y) > 0.92)));
    let bitangent = cross(normal, tangent);
    let along = displacement(p + tangent * 0.018);
    let across = displacement(p + bitangent * 0.018);
    point += normal * amount;
    n = normalize(normal - (tangent * (along - amount) + bitangent * (across - amount)) / 0.018);
  }
  let world = u.model * vec4f(point, 1.0);
  return Surface(u.vp * world, world.xyz, p, (u.model * vec4f(n, 0.0)).xyz);
}

fn kaleido(t: f32) -> vec3f {
  return 0.55 + 0.42 * cos(6.28318 * (t + vec3f(0.12, 0.43, 0.73)));
}

fn finish(surface: Surface, albedo: vec3f, shine: f32) -> vec3f {
  let n = normalize(surface.normal);
  let v = normalize(u.eye.xyz - surface.world);
  let key = normalize(vec3f(-0.68, 0.8, 0.63));
  let rim = normalize(vec3f(0.47, 0.16, -0.79));
  let direct = 0.20 + max(0.0, dot(n, key)) * 0.72;
  let fresnel = pow(1.0 - max(0.0, dot(n, v)), 2.8);
  let specular = pow(max(0.0, dot(n, normalize(key + v))), 19.0) * shine;
  let edge = pow(max(0.0, dot(n, rim)), 2.0) * (0.3 + fresnel * 0.5);
  return albedo * direct + specular * vec3f(0.80, 0.90, 1.0) + edge * vec3f(0.26, 0.38, 0.78)
    + fresnel * vec3f(0.12, 0.17, 0.23);
}

@fragment
fn spectral(surface: Surface) -> @location(0) vec4f {
  let p = surface.local * u.params.y;
  let t = u.params.x * 0.27;
  let a = noise3(p + vec3f(t, -t, 0.0));
  let b = noise3(p * 2.3 + vec3f(3.2, a, t * 0.5));
  let color = kaleido(a * 0.54 + b * 0.18 + p.y * 0.064 - t * 0.15);
  return vec4f(finish(surface, color * vec3f(0.89, 0.90, 1.0), 0.52), 1.0);
}

@fragment
fn contour(surface: Surface) -> @location(0) vec4f {
  let p = surface.local * u.params.y;
  let flow = noise3(p * 0.66 + vec3f(0.0, u.params.x * 0.31, 0.0));
  let band = p.y * 2.8 + p.x * 0.75 + flow * 1.9;
  let distance = abs(fract(band) - 0.5);
  let line = 1.0 - smoothstep(0.046, 0.074 + fwidth(band), distance);
  let color = mix(vec3f(0.045, 0.095, 0.15), vec3f(0.35, 0.92, 0.81), line);
  return vec4f(finish(surface, color, 0.26) + line * vec3f(0.08, 0.24, 0.18), 1.0);
}

@fragment
fn alloy(surface: Surface) -> @location(0) vec4f {
  let n = normalize(surface.normal);
  let v = normalize(u.eye.xyz - surface.world);
  let angle = max(0.0, dot(n, v));
  let thickness = noise3(surface.local * u.params.y + vec3f(0.0, 2.0, u.params.x * 0.19));
  let interference = kaleido((0.54 + thickness * 0.62) * angle + 0.25);
  let darkMetal = mix(vec3f(0.27, 0.20, 0.39), vec3f(0.95, 0.68, 0.89), interference);
  return vec4f(finish(surface, darkMetal, 0.91), 1.0);
}

@fragment
fn backdrop(vertex: ScreenVertex) -> @location(0) vec4f {
  let p = vertex.uv - vec2f(0.5, 0.48);
  let halo = exp(-dot(p * vec2f(1.21, 1.0), p) * 10.0);
  let grid = abs(fract(vertex.uv * vec2f(22.0, 13.0) + 0.5) - 0.5);
  let ticks = (1.0 - smoothstep(0.008, 0.027, min(grid.x, grid.y))) * halo;
  return vec4f(vec3f(0.032, 0.038, 0.068) + halo * vec3f(0.083, 0.063, 0.135) + ticks * vec3f(0.024, 0.025, 0.038), 1.0);
}
