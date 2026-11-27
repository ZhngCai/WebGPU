struct HeatIn {
  @location(0) center: vec4f,
  @location(1) count: f32,
}

struct HeatOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) count: f32,
}

const CORNERS = array<vec2f,6>(vec2f(-1.0,-1.0),vec2f(1.0,-1.0),vec2f(-1.0,1.0),vec2f(-1.0,1.0),vec2f(1.0,-1.0),vec2f(1.0,1.0));

@vertex
fn heatVertex(@builtin(vertex_index) vertex: u32, input: HeatIn) -> HeatOut {
  let clip = scene.vp * vec4f(input.center.xyz, 1.0);
  let corner = CORNERS[vertex];
  let size = clamp(18.0 + sqrt(input.count) * 5.0, 18.0, 86.0) * scene.viewport.z;
  let offset = corner * size * 2.0 * clip.w / scene.viewport.xy;
  return HeatOut(vec4f(clip.xy + offset, clip.zw), corner, input.count);
}

@fragment
fn heatFragment(input: HeatOut) -> @location(0) vec4f {
  let radius = dot(input.uv, input.uv);
  let density = clamp(input.count / 120.0, 0.0, 1.0);
  let glow = exp(-radius * 3.2) * (1.0 - smoothstep(0.65, 1.0, radius));
  let color = mix(vec3f(0.16, 0.64, 0.86), vec3f(1.0, 0.56, 0.26), density);
  return vec4f(color * glow * (0.12 + density * 0.22), glow * 0.28);
}
