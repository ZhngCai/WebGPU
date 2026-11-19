@group(0) @binding(0) var sceneColor: texture_2d<f32>;
@group(0) @binding(1) var colorSampler: sampler;

@fragment
fn composite(vertex: ScreenVertex) -> @location(0) vec4f {
  return textureSample(sceneColor, colorSampler, vertex.uv);
}
