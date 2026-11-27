struct FlatIn {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) kind: f32,
}

struct FlatOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) kind: f32,
}

@vertex
fn flatVertex(input: FlatIn) -> FlatOut {
  var p = flatten(input.position);
  if (is2D()) { p.y = 0.52; }
  return FlatOut(scene.vp * vec4f(p, 1.0), p, input.normal, input.kind);
}

@fragment
fn flatFragment(input: FlatOut) -> @location(0) vec4f {
  let kind = u32(input.kind);
  var color = vec3f(0.10, 0.20, 0.22);
  if (kind < 6u) {
    let ripple = sin(input.world.x * 0.13 + scene.params.x * 0.55) * cos(input.world.z * 0.11 - scene.params.x * 0.38);
    color = mix(vec3f(0.025, 0.095, 0.145), vec3f(0.055, 0.205, 0.27), 0.5 + ripple * 0.25);
    if (kind == 0u) { color *= 0.72; }
    if (!is2D()) {
      let fresnel = pow(1.0 - abs(normalize(scene.eye.xyz - input.world).y), 3.0);
      color += fresnel * vec3f(0.09, 0.20, 0.27) + scene.params.y * vec3f(0.02, 0.09, 0.14);
      color = withFog(color, input.world);
    }
  } else {
    let green = kind - 10u;
    color = mix(vec3f(0.055, 0.15, 0.10), vec3f(0.10, 0.24, 0.14), f32(green) * 0.22);
    let texture = sin(input.world.x * 0.21) * sin(input.world.z * 0.19);
    color += texture * 0.012;
    if (!is2D()) {
      color = surfaceLight(input.normal, input.world, color);
      color = withFog(color, input.world);
    }
  }
  return vec4f(color, 1.0);
}
