struct Fluid {
  grid: vec4f,
  clock: vec4f,
  brush: vec4f,
  modes: vec4f,
}

@group(0) @binding(0) var<uniform> fluid: Fluid;
@group(0) @binding(1) var<storage, read> source: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> result: array<vec4f>;
@group(0) @binding(3) var<storage, read> auxiliary: array<vec4f>;

const LEFT = vec2i(-1, 0);
const RIGHT = vec2i(1, 0);
const UP = vec2i(0, -1);
const DOWN = vec2i(0, 1);

fn index(cell: vec2i) -> u32 {
  let p = vec2u(clamp(cell, vec2i(0), vec2i(fluid.grid.xy) - 1));
  return p.y * u32(fluid.grid.x) + p.x;
}

fn sampleField(at: vec2f) -> vec4f {
  let cell = vec2i(floor(at));
  let f = fract(at);
  return mix(
    mix(source[index(cell)], source[index(cell + RIGHT)], f.x),
    mix(source[index(cell + DOWN)], source[index(cell + DOWN + RIGHT)], f.x), f.y,
  );
}

fn vortex(uv: vec2f, center: vec2f, strength: f32) -> vec2f {
  let r = uv - center;
  return vec2f(-r.y, r.x) * exp(-dot(r, r) * 18.0) * strength;
}

fn stamp(uv: vec2f) -> f32 {
  let segment = fluid.brush.zw;
  let fromTip = uv - fluid.brush.xy;
  let along = clamp(dot(fromTip, segment) / max(dot(segment, segment), 0.0000001), -1.0, 0.0);
  let delta = (fromTip - segment * along) * vec2f(1.4, 1.0);
  return exp(-dot(delta, delta) / (fluid.clock.z * fluid.clock.z)) * fluid.modes.x;
}

fn emitter(uv: vec2f) -> vec2f {
  let t = fluid.clock.x;
  let center = vec2f(0.16 * cos(t * 0.41), 0.22 * sin(t * 0.63));
  let left = (uv - vec2f(0.5) - center) * vec2f(1.4, 1.0);
  let right = (uv - vec2f(0.5) + center) * vec2f(1.4, 1.0);
  return vec2f(exp(-dot(left, left) * 630.0), exp(-dot(right, right) * 690.0)) * fluid.modes.z;
}

fn wall(velocity: vec2f, cell: vec2i) -> vec2f {
  let inside = (cell > vec2i(0)) & (cell < vec2i(fluid.grid.xy) - vec2i(1));
  return select(vec2f(0.0), velocity, inside);
}

fn reflected(cell: vec2i) -> vec2f {
  let inside = (cell >= vec2i(0)) & (cell < vec2i(fluid.grid.xy));
  let velocity = source[index(cell)].xy;
  return select(-velocity, velocity, inside);
}

fn outside(id: vec2u) -> bool {
  return any(id >= vec2u(fluid.grid.xy));
}

@compute @workgroup_size(8, 8)
fn seedVelocity(@builtin(global_invocation_id) id: vec3u) {
  if (outside(id.xy)) { return; }
  let uv = (vec2f(id.xy) + 0.5) / fluid.grid.xy;
  let v = vortex(uv, vec2f(0.40, 0.48), 350.0) + vortex(uv, vec2f(0.65, 0.56), -288.0)
    + vortex(uv, vec2f(0.48, 0.25), 160.0);
  let cell = vec2i(id.xy);
  result[index(cell)] = vec4f(wall(v, cell), 0.0, 0.0);
}

fn filament(p: vec2f, twist: f32) -> f32 {
  let angle = atan2(p.y, p.x);
  let radius = length(p);
  let ribbon = exp(-pow((radius - 0.20 - 0.045 * sin(angle * 2.0 + twist)) * 31.0, 2.0));
  return ribbon * smoothstep(-0.4, 0.5, cos(angle - twist))
    * (0.63 + 0.37 * cos(radius * 190.0 + angle * 3.0));
}

@compute @workgroup_size(8, 8)
fn seedInk(@builtin(global_invocation_id) id: vec3u) {
  if (outside(id.xy)) { return; }
  let uv = (vec2f(id.xy) + 0.5) / fluid.grid.xy;
  let a = filament((uv - vec2f(0.42, 0.48)) * vec2f(1.29, 1.0), 0.5);
  let b = filament((uv - vec2f(0.61, 0.54)) * vec2f(1.29, 1.0), 3.8);
  let ribbon = filament((uv - vec2f(0.50, 0.39)) * vec2f(1.49, 1.0), 2.6);
  result[index(vec2i(id.xy))] = vec4f(a * 1.9 + ribbon * 0.56, b * 2.1 + ribbon * 0.25, 0.0, 0.0);
}

@compute @workgroup_size(8, 8)
fn advectVelocity(@builtin(global_invocation_id) id: vec3u) {
  if (outside(id.xy)) { return; }
  let cell = vec2i(id.xy);
  let i = index(cell);
  let dt = fluid.clock.y;
  let uv = (vec2f(id.xy) + 0.5) / fluid.grid.xy;
  let average = (reflected(cell + LEFT) + reflected(cell + RIGHT) + reflected(cell + UP) + reflected(cell + DOWN)) * 0.25;
  var v = mix(sampleField(vec2f(id.xy) - source[i].xy * dt).xy, average, min(dt * 1.1, 0.16));
  let force = clamp(fluid.brush.zw * 940.0, vec2f(-160.0), vec2f(160.0)) * stamp(uv);
  let sources = emitter(uv);
  v = v * exp(-dt * 0.37) + force + vec2f(sources.x - sources.y, sources.x + sources.y) * dt * 230.0;
  result[i] = vec4f(wall(clamp(v, vec2f(-210.0), vec2f(210.0)), cell), 0.0, 0.0);
}

@compute @workgroup_size(8, 8)
fn divergence(@builtin(global_invocation_id) id: vec3u) {
  if (outside(id.xy)) { return; }
  let cell = vec2i(id.xy);
  let d = reflected(cell + RIGHT).x - reflected(cell + LEFT).x + reflected(cell + DOWN).y - reflected(cell + UP).y;
  result[index(cell)] = vec4f(d * 0.5, 0.0, 0.0, 0.0);
}

@compute @workgroup_size(8, 8)
fn pressure(@builtin(global_invocation_id) id: vec3u) {
  if (outside(id.xy)) { return; }
  let cell = vec2i(id.xy);
  let i = index(cell);
  let total = source[index(cell + LEFT)].x + source[index(cell + RIGHT)].x
    + source[index(cell + UP)].x + source[index(cell + DOWN)].x;
  result[i] = vec4f((total - auxiliary[i].x) * 0.25, 0.0, 0.0, 0.0);
}

@compute @workgroup_size(8, 8)
fn projectVelocity(@builtin(global_invocation_id) id: vec3u) {
  if (outside(id.xy)) { return; }
  let cell = vec2i(id.xy);
  let i = index(cell);
  let gradient = vec2f(
    auxiliary[index(cell + RIGHT)].x - auxiliary[index(cell + LEFT)].x,
    auxiliary[index(cell + DOWN)].x - auxiliary[index(cell + UP)].x,
  ) * 0.5;
  result[i] = vec4f(wall(source[i].xy - gradient, cell), 0.0, 0.0);
}

@compute @workgroup_size(8, 8)
fn advectInk(@builtin(global_invocation_id) id: vec3u) {
  if (outside(id.xy)) { return; }
  let i = index(vec2i(id.xy));
  let uv = (vec2f(id.xy) + 0.5) / fluid.grid.xy;
  let dt = fluid.clock.y;
  let ink = sampleField(vec2f(id.xy) - auxiliary[i].xy * dt).xy;
  let mixture = 0.5 + sin(fluid.clock.x * 0.65) * 0.37;
  let injected = vec2f(mixture, 1.0 - mixture) * stamp(uv) * dt * 20.0 + emitter(uv) * dt * 6.4;
  result[i] = vec4f(min(vec2f(4.0), ink * exp(-dt * 0.23) + injected), 0.0, 0.0);
}

@fragment
fn drawInk(vertex: ScreenVertex) -> @location(0) vec4f {
  let uv = vertex.uv;
  let ink = sampleField(uv * fluid.grid.xy - 0.5).xy;
  let density = ink.x + ink.y;
  let palette = fluid.modes.y;
  var a = vec3f(0.28, 0.31, 0.93);
  var b = vec3f(0.93, 0.37, 0.87);
  if (palette > 1.5) {
    a = vec3f(0.13, 0.49, 0.98);
    b = vec3f(0.25, 0.96, 0.79);
  } else if (palette > 0.5) {
    a = vec3f(0.96, 0.20, 0.32);
    b = vec3f(1.0, 0.72, 0.25);
  }
  let tint = mix(a, b, ink.y / max(density, 0.001));
  let bloom = 1.0 - exp(-density * 1.65);
  let rim = smoothstep(0.25, 1.7, density) * 0.25;
  let base = mix(vec3f(0.023, 0.030, 0.052), vec3f(0.077, 0.078, 0.136), 1.0 - min(1.0, length(uv - 0.52) * 1.6));
  return vec4f(base + tint * bloom * 0.80 + rim * vec3f(0.58, 0.69, 1.0), 1.0);
}
