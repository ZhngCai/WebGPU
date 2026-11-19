struct Particle {
  positionLife: vec4f,
  velocity: vec4f,
}

struct Params {
  screen: vec4f,
  clock: vec4f,
  cursor: vec4f,
  camera: vec4f,
  style: vec4f,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> visibleParticles: array<Particle>;

const TAU = 6.283185307;

fn hash(seed: u32) -> f32 {
  var x = seed * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) * (1.0 / 4294967296.0);
}

fn rot(p: vec2f, a: f32) -> vec2f {
  let c = cos(a);
  let s = sin(a);
  return vec2f(c * p.x - s * p.y, s * p.x + c * p.y);
}

fn orbit(seed: u32) -> vec3f {
  let angle = hash(seed) * TAU + params.clock.x * 0.055;
  let tube = hash(seed + 1u) * TAU;
  let dust = hash(seed + 2u);
  if (dust < 0.09) {
    let layer = sqrt(hash(seed + 3u)) * 1.26;
    return vec3f(cos(angle) * layer, (hash(seed + 4u) - 0.5) * 0.95, sin(angle) * layer);
  }
  if (params.style.y > 1.5) {
    let radius = 0.14 + sqrt(hash(seed + 3u)) * 0.71;
    let arm = floor(hash(seed + 5u) * 2.0) * 3.14159265;
    let spread = (hash(seed + 6u) - 0.5) * (0.8 - radius * 0.5);
    let branch = params.clock.x * 0.11 + radius * 8.0 + arm + spread;
    return vec3f(cos(branch) * radius, (hash(seed + 4u) - 0.5) * 0.27, sin(branch) * radius);
  }
  if (params.style.y > 0.5) {
    let latitude = hash(seed + 5u) * 2.0 - 1.0;
    let width = sqrt(max(0.0, 1.0 - latitude * latitude));
    let radius = pow(hash(seed + 3u), 0.58) * 0.73;
    return radius * vec3f(cos(angle) * width, latitude * 0.86, sin(angle) * width);
  }
  let thickness = pow(hash(seed + 3u), 2.1) * 0.24;
  let wave = sin(angle * 3.0 + params.clock.x * 0.13) * 0.027;
  let radius = 0.61 + cos(tube) * thickness + wave;
  return vec3f(cos(angle) * radius, sin(tube) * thickness, sin(angle) * radius);
}

fn view(p: vec3f) -> vec3f {
  let xz = rot(p.xz, params.camera.y);
  let yz = rot(vec2f(p.y, xz.y), params.camera.x);
  return vec3f(rot(vec2f(xz.x, yz.x), params.camera.z), yz.y);
}

fn unview(p: vec2f) -> vec3f {
  let xy = rot(p, -params.camera.z);
  let yz = rot(vec2f(xy.y, 0.0), -params.camera.x);
  let xz = rot(vec2f(xy.x, yz.y), -params.camera.y);
  return vec3f(xz.x, yz.x, xz.y);
}

fn aspectScale() -> vec2f {
  let aspect = params.screen.x / params.screen.y;
  return vec2f(1.0 / max(aspect, 1.0), min(aspect, 1.0));
}

fn project(p: vec3f) -> vec2f {
  return p.xy * aspectScale() * params.camera.w / (1.0 + p.z * 0.28);
}

@compute @workgroup_size(128)
fn simulate(@builtin(global_invocation_id) invocation: vec3u) {
  let i = invocation.x;
  if (i >= u32(params.screen.z)) { return; }

  let seed = i * 11u + 173u;
  let home = orbit(seed);
  if (i >= u32(params.screen.w)) {
    particles[i] = Particle(vec4f(home, 4.0 + hash(seed + 8u) * 25.0), vec4f(0.0));
    return;
  }

  let dt = params.clock.y;
  var p = particles[i];
  if (p.positionLife.w < 0.0) {
    p = Particle(vec4f(home, 12.0 + hash(seed + 9u) * 24.0), vec4f(0.0));
  }
  let position = p.positionLife.xyz;
  let camera = view(position);
  let delta = (params.cursor.xy - project(camera)) / aspectScale();
  let distance2 = dot(delta, delta);
  let pull = params.cursor.z * exp(-distance2 * 8.0);
  let tangent = vec3f(-position.z, 0.0, position.x);
  let acceleration = (home - position) * 0.92 + tangent * 0.08 + unview(delta) * pull;
  let burst = params.cursor.w * exp(-distance2 * 3.6) * 1.75;
  let velocity = (p.velocity.xyz + acceleration * dt - unview(delta) * inverseSqrt(max(0.012, distance2)) * burst) * exp(-dt * 1.19);
  particles[i] = Particle(vec4f(position + velocity * dt, p.positionLife.w - dt), vec4f(velocity, 0.0));
}

struct Vertex {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f,
}

const CORNERS = array<vec2f, 6>(
  vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
  vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
);

fn particleColor(phase: f32) -> vec3f {
  if (params.style.x > 1.5) {
    return mix(vec3f(0.25, 0.41, 1.0), vec3f(0.33, 1.0, 0.72), phase);
  }
  if (params.style.x > 0.5) {
    return mix(vec3f(0.92, 0.22, 0.37), vec3f(1.0, 0.73, 0.29), phase);
  }
  return mix(vec3f(0.48, 0.40, 1.0), vec3f(0.53, 0.83, 1.0), phase);
}

@vertex
fn draw(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Vertex {
  let p = view(visibleParticles[i].positionLife.xyz);
  let rand = hash(i + 741u);
  let flare = pow(rand, 16.0);
  let depth = clamp(0.66 - p.z * 0.48, 0.12, 1.0);
  let phase = 0.5 + 0.5 * sin(p.x * 5.0 - p.z * 2.0 + params.clock.x * 0.32);
  let color = particleColor(phase);
  let size = (0.92 + flare * 2.2) * (0.8 + depth * 0.4) * max(1.0, min(params.screen.x, params.screen.y) / 690.0);
  let uv = CORNERS[v];
  return Vertex(
    vec4f(project(p) + uv * size * 2.0 / params.screen.xy, 0.0, 1.0),
    uv,
    vec4f(color, (0.056 + rand * 0.19 + flare * 0.36) * depth * params.style.z),
  );
}

@fragment
fn shade(v: Vertex) -> @location(0) vec4f {
  let r = length(v.uv);
  return vec4f(v.color.rgb, v.color.a * (1.0 - smoothstep(0.05, 1.0, r)));
}

@vertex
fn drawPoint(@builtin(vertex_index) i: u32) -> Vertex {
  let p = view(visibleParticles[i].positionLife.xyz);
  let phase = 0.5 + 0.5 * sin(p.x * 5.0 - p.z * 2.0 + params.clock.x * 0.32);
  let depth = clamp(0.66 - p.z * 0.48, 0.12, 1.0);
  return Vertex(vec4f(project(p), 0.0, 1.0), vec2f(0.0), vec4f(particleColor(phase), depth * params.style.z * 0.14));
}

@fragment
fn shadePoint(v: Vertex) -> @location(0) vec4f {
  return v.color;
}
