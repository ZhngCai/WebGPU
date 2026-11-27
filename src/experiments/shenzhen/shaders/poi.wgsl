struct PoiIn {
  @location(0) center: vec4f,
  @location(1) rank: f32,
}

struct PoiOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) category: f32,
  @location(2) rank: f32,
}

const CORNERS = array<vec2f,6>(vec2f(-1.0,-1.0),vec2f(1.0,-1.0),vec2f(-1.0,1.0),vec2f(-1.0,1.0),vec2f(1.0,-1.0),vec2f(1.0,1.0));

@vertex
fn poiVertex(@builtin(vertex_index) vertex: u32, input: PoiIn) -> PoiOut {
  let clip = scene.vp * vec4f(input.center.xyz, 1.0);
  let corner = CORNERS[vertex];
  let isCluster = input.center.w > 7.5;
  let size = select(select(7.0, 10.0, input.rank < 4.0), clamp(8.0 + sqrt(input.rank) * 1.2, 10.0, 23.0), isCluster) * scene.viewport.z;
  let offset = corner * size * 2.0 * clip.w / scene.viewport.xy;
  return PoiOut(vec4f(clip.xy + offset, clip.zw), corner, input.center.w, input.rank);
}

fn categoryColor(category: u32) -> vec3f {
  var colors = array<vec3f, 8>(
    vec3f(1.0, 0.48, 0.30), vec3f(0.42, 0.82, 1.0), vec3f(0.38, 0.90, 0.68),
    vec3f(0.70, 0.58, 1.0), vec3f(0.92, 0.76, 0.36), vec3f(0.98, 0.42, 0.46),
    vec3f(0.58, 0.72, 0.90), vec3f(0.54, 0.60, 0.72)
  );
  return colors[category % 8u];
}

@fragment
fn poiFragment(input: PoiOut) -> @location(0) vec4f {
  let radius = length(input.uv);
  if (input.category < 7.5 && (u32(scene.params.w) & (1u << u32(input.category))) == 0u) { discard; }
  if (input.category > 7.5 && (u32(scene.params.w) & (1u << (u32(input.category) - 8u))) == 0u) { discard; }
  if (input.category > 7.5) {
    let ring = smoothstep(0.62, 0.75, radius) * (1.0 - smoothstep(0.88, 1.0, radius));
    let center = 1.0 - smoothstep(0.10, 0.22, radius);
    return vec4f(vec3f(0.58, 0.88, 1.0) * (ring * 0.75 + center * 0.9), (ring * 0.55 + center * 0.8));
  }
  let disc = 1.0 - smoothstep(0.72, 1.0, radius);
  if (disc < 0.02) { discard; }
  let core = 1.0 - smoothstep(0.30, 0.62, radius);
  let color = categoryColor(u32(input.category));
  return vec4f(color * (0.72 + core * 0.42) + vec3f(0.85, 0.95, 1.0) * core * 0.28, disc);
}
