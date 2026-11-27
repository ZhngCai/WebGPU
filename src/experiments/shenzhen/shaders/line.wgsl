struct LineIn {
  @location(0) position: vec3f,
  @location(1) level: f32,
}

struct LineOut {
  @builtin(position) clip: vec4f,
  @location(0) level: f32,
}

@vertex
fn lineVertex(input: LineIn) -> LineOut {
  var p = flatten(input.position);
  if (is2D()) { p.y = 0.72; }
  return LineOut(scene.vp * vec4f(p, 1.0), input.level);
}

@fragment
fn lineFragment(input: LineOut) -> @location(0) vec4f {
  let level = u32(input.level);
  var color = vec3f(0.28, 0.52, 0.66);
  if (level == 8u) { color = vec3f(0.22, 0.74, 0.90); }
  if (level == 9u) { color = vec3f(1.0, 0.72, 0.30); }
  if (level == 10u) { color = vec3f(0.30, 0.42, 0.56); }
  let alpha = select(select(0.42, 0.78, level == 8u), 0.95, level == 9u);
  return vec4f(color * (0.7 + scene.params.y * 0.5), alpha);
}
