struct ScreenVertex {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn fullscreen(@builtin(vertex_index) vertex: u32) -> ScreenVertex {
  let uv = vec2f(f32((vertex << 1u) & 2u), f32(vertex & 2u));
  return ScreenVertex(vec4f(uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), uv);
}
