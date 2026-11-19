struct Galaxy {
  vp: mat4x4f,
  inverse: mat4x4f,
  eye: vec4f,
  screen: vec4f,
  model: vec4f,
  formation: vec4f,
  style: vec4f,
}
struct Star {
  position: vec4f,
  velocity: vec4f,
  pigment: vec4f,
}
@group(0) @binding(0) var<uniform> u: Galaxy;
@group(0) @binding(1) var<storage, read_write> simulation: array<Star>;
@group(0) @binding(2) var<storage, read> stars: array<Star>;

const TAU = 6.28318531;
const CLUSTERS = array<vec3f,5>(vec3f(-0.43,0.08,-0.25),vec3f(0.44,0.07,0.16),vec3f(-0.12,-0.07,0.49),vec3f(0.10,0.16,-0.50),vec3f(0.59,-0.16,-0.28));
const CORE = array<vec3f,6>(vec3f(1.0,0.73,0.42),vec3f(1.0,0.72,0.57),vec3f(0.67,0.88,1.0),vec3f(1.0,0.68,0.93),vec3f(1.0,0.84,0.46),vec3f(0.65,0.77,1.0));
const ARMS = array<vec3f,6>(vec3f(0.35,0.56,1.0),vec3f(0.76,0.40,0.82),vec3f(0.26,0.78,1.0),vec3f(0.63,0.35,1.0),vec3f(1.0,0.47,0.16),vec3f(0.36,0.49,0.73));
const CORNERS = array<vec2f,6>(vec2f(-1.0,-1.0),vec2f(1.0,-1.0),vec2f(-1.0,1.0),vec2f(-1.0,1.0),vec2f(1.0,-1.0),vec2f(1.0,1.0));

fn turn(p: vec2f, a: f32) -> vec2f {
  let c = cos(a);
  let s = sin(a);
  return vec2f(p.x * c - p.y * s, p.x * s + p.y * c);
}

fn winding(r: f32) -> f32 { return 2.02 * log(1.25 + r * 5.3); }

fn spin(r: f32, t: f32) -> f32 {
  return t * 0.159 + sin(t * 0.35) * 0.42 / (1.0 + r * 1.25);
}

fn seedPhase() -> f32 { return randomStar(u32(u.formation.y) * 11u) * TAU; }

fn spherePoint(seed: u32) -> vec3f {
  let y = randomStar(seed) * 2.0 - 1.0;
  let phi = randomStar(seed + 1u) * TAU;
  let xz = sqrt(1.0 - y * y) * vec2f(cos(phi), sin(phi));
  return vec3f(xz.x, y, xz.y);
}

fn gaussian(seed: u32) -> f32 {
  return cos(randomStar(seed) * TAU) * sqrt(-2.0 * log(max(0.001, randomStar(seed + 1u))));
}

fn born(i: u32) -> Star {
  let seed = i * 29u + u32(u.formation.y) * 1531u;
  let mode = u32(u.model.x);
  let extent = u.model.y;
  let clustering = u.model.z;
  let scatter = u.model.w;
  let phase = seedPhase();
  let nucleus = randomStar(seed + 1u) < clustering;
  let r = pow(randomStar(seed + 4u), 0.72);
  let phi = randomStar(seed + 2u) * TAU;
  var p = vec3f(0.0);
  if (nucleus) {
    p = spherePoint(seed + 6u) * pow(r, 2.7) * vec3f(0.27, 0.19, 0.27);
  } else if (mode == 0u) {
    let arm = floor(randomStar(seed + 9u) * u.formation.x);
    let lane = phase + arm * TAU / u.formation.x + winding(r);
    let spread = gaussian(seed + 11u) * (0.075 + scatter * 0.29) * (1.12 - r * 0.44);
    let a = select(lane + spread, phi, randomStar(seed + 16u) < 0.10 + scatter * 0.15);
    p = vec3f(cos(a) * r, gaussian(seed + 14u) * (0.016 + scatter * 0.037) * (1.25 - r * 0.40), sin(a) * r);
  } else if (mode == 1u) {
    p = spherePoint(seed + 6u) * pow(r, 1.60 - scatter * 0.64) * vec3f(1.0, 0.43 + scatter * 0.20, 0.61);
    let plane = turn(p.xz, phase);
    p = vec3f(plane.x, p.y, plane.y);
  } else if (mode == 2u) {
    let ring = clamp(0.72 + gaussian(seed + 10u) * (0.043 + scatter * 0.074), 0.46, 1.05);
    p = vec3f(cos(phi) * ring, gaussian(seed + 12u) * (0.019 + scatter * 0.027), sin(phi) * ring);
  } else {
    let cell = u32(randomStar(seed + 3u) * 5.0);
    let cluster = CLUSTERS[cell];
    let offset = spherePoint(seed + 6u) * pow(r, 1.8) * (0.22 + scatter * 0.37);
    let point = cluster + offset * vec3f(1.0, 0.57, 0.8);
    let plane = turn(point.xz, phase);
    p = vec3f(plane.x, point.y, plane.y);
  }
  let radius = length(p.xz);
  let rotated = turn(p.xz, spin(radius, u.eye.w));
  p = vec3f(rotated.x, p.y, rotated.y) * extent;
  let temperature = randomStar(seed + 19u);
  let color = mix(vec3f(0.74, 0.85, 1.0), vec3f(1.0, 0.85, 0.72), temperature);
  let brilliance = (0.10 + pow(randomStar(seed + 21u), 5.2) * 0.83) * mix(1.16, 0.70, radius);
  let size = 0.57 + pow(randomStar(seed + 22u), 10.0) * 1.67;
  let angular = 0.159 + cos(u.eye.w * 0.35) * 0.147 / (1.0 + radius * 1.25);
  return Star(vec4f(p, brilliance), vec4f(-p.z * angular, 0.0, p.x * angular, size), vec4f(color, randomStar(seed + 24u)));
}

@compute @workgroup_size(128)
fn galaxyStep(@builtin(global_invocation_id) thread: vec3u) {
  let id = thread.x;
  if (id >= u32(u.screen.w)) { return; }
  if (id >= u32(u.formation.z)) {
    simulation[id] = born(id);
    return;
  }
  let dt = u.screen.z;
  if (dt <= 0.0) { return; }
  let old = simulation[id];
  let p = old.position.xyz;
  let r = length(p.xz) / u.model.y;
  let a = spin(r, u.eye.w) - spin(r, u.formation.w);
  let circle = turn(p.xz, a);
  let phase = old.pigment.w * TAU + r * 5.0;
  let amplitude = 0.016 * u.model.w * u.model.y;
  let vertical = amplitude * (sin(u.eye.w * 0.92 + phase) - sin(u.formation.w * 0.92 + phase));
  let next = vec3f(circle.x, p.y + vertical, circle.y);
  simulation[id] = Star(vec4f(next, old.position.w), vec4f((next - p) / dt, old.velocity.w), old.pigment);
}

fn nebula(point: vec3f) -> f32 {
  let r = length(point.xz);
  let a = atan2(point.z, point.x) - spin(r, u.eye.w) - seedPhase();
  let dust = max(0.0, noise3(point * 12.5 + 17.1) * 0.64 + noise3(point * 37.0 - 8.0) * 0.30 - 0.15);
  let outer = 1.0 - smoothstep(0.69, 1.06, r);
  let height = pow(point.y / (0.038 + r * 0.061), 2.0);
  if (u.model.x < 0.5) {
    let lane = 0.5 + 0.5 * cos((a - winding(r) + 0.15) * u.formation.x);
    return exp(-height) * outer * dust * (0.14 + pow(lane, 2.0) * 1.35);
  }
  if (u.model.x < 1.5) {
    let plane = turn(point.xz, -spin(r,u.eye.w) - seedPhase());
    let spread = length(vec3f(plane.x, point.y * 2.5, plane.y * 1.61));
    return exp(-pow(spread * 3.6, 1.65)) * (0.17 + dust) * 0.82;
  }
  if (u.model.x < 2.5) {
    return exp(-height - pow((r - 0.71) * 12.6, 2.0)) * (0.12 + dust) * 1.36;
  }
  let plane = turn(point.xz, -spin(r,u.eye.w) - seedPhase());
  let p = vec3f(plane.x, point.y, plane.y);
  var groups = 0.0;
  for (var i = 0u; i < 5u; i++) {
    let q = (p - CLUSTERS[i]) * vec3f(1.0, 2.3, 1.0);
    groups += exp(-dot(q, q) * 32.0);
  }
  return groups * dust * 1.16;
}

@fragment
fn background(v: ScreenVertex) -> @location(0) vec4f {
  let ndc = v.uv * vec2f(2.0,-2.0) + vec2f(-1.0,1.0);
  let world = u.inverse * vec4f(ndc,1.0,1.0);
  let d = normalize(world.xyz / world.w - u.eye.xyz);
  let extent = u.model.y;
  let epi = u.eye.xyz / extent;
  let approach = -dot(epi, d);
  let impact = length(cross(epi,d));
  let palette = u32(u.style.z);
  var color = deepSky(d) * 0.64;
  if (impact < 1.14 && approach > 0.0) {
    let span = sqrt(1.14 * 1.14 - impact * impact);
    let denom = select(d.y, select(-0.001, 0.001, d.y > 0.0), abs(d.y) < 0.001);
    let width = select(0.26, 0.59, u.model.x > 0.5 && u.model.x < 1.5);
    let a = (-width - epi.y) / denom;
    let b = (width - epi.y) / denom;
    let near = max(0.0, max(approach - span, min(a, b)));
    let far = min(approach + span, max(a, b));
    if (near < far && u.style.y > 0.0) {
      let step = (far - near) / 9.0;
      for (var i = 0u; i < 9u; i++) {
        let p = epi + d * (near + (f32(i) + 0.5) * step);
        let val = nebula(p) * step * u.style.y * 1.27;
        let tint = mix(CORE[palette], ARMS[palette], smoothstep(0.13, 0.60, length(p.xz)));
        color += tint * val;
      }
    }
    let light = exp(-pow(impact / (0.127 + u.model.z * 0.11), 1.33));
    let halo = exp(-pow(impact * 4.9, 2.0)) * 0.14;
    color += CORE[palette] * (light * (0.15 + u.model.z * 0.64) + halo) * select(1.0, 0.66, u.model.x > 2.5);
  }
  return vec4f(1.0 - exp(-color), 1.0);
}

struct Spark {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) tint: vec3f,
}

fn starlight(star: Star) -> vec3f {
  let palette = u32(u.style.z);
  let color = mix(CORE[palette], ARMS[palette], smoothstep(0.11, 0.80, length(star.position.xyz) / u.model.y));
  let twinkle = 0.85 + 0.15 * sin(star.pigment.w * 43.0 + (1.3 + star.pigment.w) * u.eye.w);
  return mix(color, vec3f(1.0), 0.22) * star.pigment.rgb * star.position.w * twinkle * u.style.w;
}

@vertex
fn sprite(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Spark {
  let star = stars[instance];
  let clip = u.vp * vec4f(star.position.xyz, 1.0);
  let k = CORNERS[vertex];
  let scale = u.style.x * star.velocity.w * max(1.0, u.screen.y / 760.0) * clamp(9.5 / clip.w, 0.60, 1.45);
  let ndc = k * clip.w * 2.0 * scale / u.screen.xy;
  return Spark(vec4f(clip.xy + ndc, clip.zw), k, starlight(star));
}

@fragment
fn glow(s: Spark) -> @location(0) vec4f {
  let radius = dot(s.uv, s.uv);
  let sparkle = exp(-radius * 4.6) * (1.0 - smoothstep(0.45, 1.0, radius));
  return vec4f(s.tint * sparkle * 0.94, 1.0);
}

@vertex
fn point(@builtin(vertex_index) i: u32) -> Spark {
  let star = stars[i];
  return Spark(u.vp * vec4f(star.position.xyz,1.0), vec2f(0.0), starlight(star) * 0.29 * u.style.x);
}

@fragment
fn sparkPoint(s: Spark) -> @location(0) vec4f { return vec4f(s.tint, 1.0); }
