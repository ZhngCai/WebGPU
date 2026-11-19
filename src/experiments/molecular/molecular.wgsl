struct Scene {
  vp: mat4x4f,
  eye: vec4f,
  screen: vec4f,
  style: vec4f,
  filters: vec4f,
}
struct Atom {
  coordinates: vec4f,
  pigment: vec4f,
}
@group(0) @binding(0) var<uniform> u: Scene;
@group(0) @binding(1) var<storage, read> atoms: array<Atom>;
@group(0) @binding(2) var<storage, read> bonds: array<vec4f>;

struct Vertex {
  @builtin(position) position: vec4f,
  @location(0) local: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) selected: f32,
}

fn show(a: Atom) -> bool {
  return a.pigment.w + 1.0 != u.filters.y && (a.pigment.w > 0.0 || u.filters.x > 0.5);
}

fn atomRadius(a: Atom) -> f32 {
  let scale = select(select(0.27, 0.19, u.style.x == 2.0), 1.0, u.style.x == 1.0);
  return a.coordinates.w * u.style.y * scale;
}

fn hide(p: vec4f, yes: bool) -> vec4f { return select(p, vec4f(0.0, 0.0, 2.0, 1.0), yes); }

@vertex
fn atomVertex(@location(0) p: vec3f, @location(1) n: vec3f, @builtin(instance_index) i: u32) -> Vertex {
  let a = atoms[i];
  let point = a.coordinates.xyz + p * atomRadius(a);
  return Vertex(hide(u.vp * vec4f(point, 1.0), !show(a)), point, n, a.pigment.rgb, f32(i + 1u == u32(u.filters.z)));
}

@vertex
fn bondVertex(@location(0) p: vec3f, @location(1) n: vec3f, @builtin(instance_index) i: u32) -> Vertex {
  let b = bonds[i];
  let a = atoms[u32(b.x)];
  let c = atoms[u32(b.y)];
  let axis = normalize(c.coordinates.xyz - a.coordinates.xyz);
  let side = normalize(cross(axis, select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(axis.y) > 0.95)));
  let across = cross(side, axis);
  let radius = u.eye.w * 0.10 * u.style.z;
  let point = mix(a.coordinates.xyz, c.coordinates.xyz, p.y + 0.5) + radius * (p.x * side + p.z * across + b.z * side * 1.22);
  let color = mix(a.pigment.rgb, c.pigment.rgb, smoothstep(-0.12, 0.12, p.y));
  return Vertex(hide(u.vp * vec4f(point, 1.0), !(show(a) && show(c))), point, normalize(n.x * side + n.y * axis + n.z * across), color * 0.72 + 0.11, f32(u32(b.w) + 1u == u32(u.filters.w)));
}

@vertex
fn wireVertex(@builtin(vertex_index) endpoint: u32, @builtin(instance_index) i: u32) -> Vertex {
  let b = bonds[i];
  let a = atoms[u32(b.x)];
  let c = atoms[u32(b.y)];
  let point = select(a.coordinates.xyz, c.coordinates.xyz, endpoint == 1u);
  return Vertex(hide(u.vp * vec4f(point, 1.0), !(show(a) && show(c))), point, vec3f(0.0, 0.0, 1.0), mix(a.pigment.rgb, c.pigment.rgb, 0.5), f32(u32(b.w) + 1u == u32(u.filters.w)));
}

@vertex
fn ribbonVertex(@location(0) point: vec3f, @location(1) normal: vec3f, @location(2) color: vec3f) -> Vertex {
  return Vertex(u.vp * vec4f(point, 1.0), point, normal, color, 0.0);
}

@fragment
fn material(v: Vertex, @builtin(front_facing) facing: bool) -> @location(0) vec4f {
  let eye = normalize(u.eye.xyz - v.local);
  let n = normalize(v.normal * select(-1.0, 1.0, facing));
  let light = normalize(vec3f(-0.42, 0.75, 0.74));
  let key = 0.34 + max(0.0, dot(n, light)) * 0.73;
  let spec = pow(max(0.0, dot(n, normalize(eye + light))), 27.0) * 0.28;
  let rim = pow(1.0 - abs(dot(n, eye)), 2.0) * 0.22;
  let selection = v.selected * vec3f(0.70, 0.49, 0.10) * (0.66 + rim);
  return vec4f(v.color * key + vec3f(spec) + rim * vec3f(0.38, 0.74, 1.0) + selection, 1.0);
}

@fragment
fn wire(v: Vertex) -> @location(0) vec4f {
  return vec4f(v.color * 0.82 + 0.14 + v.selected * vec3f(0.5, 0.3, 0.02), 1.0);
}

@fragment
fn ribbonMaterial(v: Vertex) -> @location(0) vec4f {
  let n = normalize(v.normal);
  let key = 0.38 + abs(dot(n, normalize(vec3f(-0.4, 0.8, 0.65)))) * 0.66;
  let rim = pow(1.0 - abs(dot(n, normalize(u.eye.xyz - v.local))), 2.0) * 0.26;
  return vec4f(v.color * key + vec3f(0.38, 0.68, 1.0) * rim, 1.0);
}

struct Stamp {
  @builtin(position) position: vec4f,
  @location(0) xy: vec2f,
  @location(1) color: vec3f,
  @location(2) @interpolate(flat) element: u32,
}

const CORNERS = array<vec2f,6>(vec2f(-1.0,-1.0),vec2f(1.0,-1.0),vec2f(-1.0,1.0),vec2f(-1.0,1.0),vec2f(1.0,-1.0),vec2f(1.0,1.0));

@vertex
fn cloudVertex(@builtin(vertex_index) vi: u32, @builtin(instance_index) i: u32) -> Stamp {
  let a = atoms[i];
  let clip = u.vp * vec4f(a.coordinates.xyz, 1.0);
  let k = CORNERS[vi];
  let radius = a.coordinates.w * u.style.y * u.style.w * 2.62;
  let xy = k * radius * vec2f(u.screen.y / u.screen.x, 1.0);
  let brightness = select(1.0, 1.8, i + 1u == u32(u.filters.z)) * u.screen.z;
  return Stamp(hide(vec4f(clip.xy + xy, clip.zw), !show(a)), k, a.pigment.rgb * brightness, u32(a.pigment.w));
}

@fragment
fn electron(v: Stamp) -> @location(0) vec4f {
  let r = dot(v.xy, v.xy);
  return vec4f(v.color * exp(-r * 4.8) * (1.0 - smoothstep(0.55, 1.0, r)) * 0.53, 1.0);
}

@vertex
fn labelVertex(@builtin(vertex_index) vi: u32, @builtin(instance_index) i: u32) -> Stamp {
  let a = atoms[i];
  let anchor = a.coordinates.xyz + normalize(u.eye.xyz - a.coordinates.xyz) * atomRadius(a) * 1.12;
  let clip = u.vp * vec4f(anchor, 1.0);
  let k = CORNERS[vi];
  let size = max(1.0, u.screen.y / 700.0) * vec2f(13.0, 15.0);
  let p = clip.xy + k * size * clip.w / u.screen.xy;
  return Stamp(hide(vec4f(p, clip.zw), !show(a)), k, a.pigment.rgb, u32(a.pigment.w));
}

@fragment
fn label(v: Stamp) -> @location(0) vec4f {
  var rows = array<u32,5>(9u, 9u, 15u, 9u, 9u);
  switch v.element {
    case 1u: { rows = array<u32,5>(7u, 8u, 8u, 8u, 7u); }
    case 2u: { rows = array<u32,5>(9u, 13u, 11u, 9u, 9u); }
    case 3u: { rows = array<u32,5>(6u, 9u, 9u, 9u, 6u); }
    case 4u: { rows = array<u32,5>(14u, 9u, 14u, 8u, 8u); }
    case 5u: { rows = array<u32,5>(7u, 8u, 6u, 1u, 14u); }
    default: {}
  }
  let px = vec2i(floor((v.xy * vec2f(0.5, -0.5) + 0.5) * vec2f(6.0, 7.0))) - 1;
  if (all(px >= vec2i(0)) && px.x < 4 && px.y < 5 && ((rows[px.y] >> u32(3 - px.x)) & 1u) > 0u) {
    return vec4f(0.92, 0.96, 1.0, 1.0);
  }
  return vec4f(vec3f(0.032, 0.045, 0.069), 0.82);
}

@fragment
fn background(v: ScreenVertex) -> @location(0) vec4f {
  let p = v.uv - 0.5;
  let soft = exp(-dot(p * vec2f(1.0, 1.3), p) * 6.5);
  let cell = abs(fract(v.uv * vec2f(25.0, 16.0) + 0.5) - 0.5);
  let grid = (1.0 - smoothstep(0.008, 0.035, min(cell.x, cell.y))) * soft;
  return vec4f(vec3f(0.028, 0.044, 0.070) + soft * vec3f(0.028, 0.089, 0.091) + grid * 0.018, 1.0);
}
