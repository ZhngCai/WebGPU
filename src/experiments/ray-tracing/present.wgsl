@group(0) @binding(0) var image: texture_2d<f32>;
@group(0) @binding(1) var linear: sampler;

@fragment
fn present(v: ScreenVertex) -> @location(0) vec4f {
  return textureSample(image, linear, v.uv);
}
