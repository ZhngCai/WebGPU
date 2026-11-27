struct RoadIn {
  @location(0) position: vec3f,
  @location(1) normal: vec2f,
  @location(2) side: f32,
  @location(3) width: f32,
  @location(4) klass: f32,
}

struct RoadOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) side: f32,
  @location(2) klass: f32,
}

@vertex
fn roadVertex(input: RoadIn) -> RoadOut {
  let eyeDistance = length(scene.eye.xyz - input.position);
  let boost = mix(1.0, 3.2, smoothstep(1800.0, 12000.0, eyeDistance));
  let normal = normalize(vec3f(input.normal.x, 0.0, input.normal.y));
  var p = input.position + normal * input.side * input.width * boost * 0.5;
  p.y += 0.02;
  p = flatten(p);
  if (is2D()) { p.y = 0.58; }
  return RoadOut(scene.vp * vec4f(p, 1.0), p, input.side, input.klass);
}

fn roadColor(klass: u32) -> vec3f {
  var colors = array<vec3f, 11>(
    vec3f(1.0, 0.58, 0.22), vec3f(1.0, 0.70, 0.32), vec3f(0.46, 0.82, 1.0),
    vec3f(0.38, 0.68, 1.0), vec3f(0.42, 0.72, 0.82), vec3f(0.48, 0.55, 0.66),
    vec3f(0.34, 0.42, 0.53), vec3f(0.58, 0.72, 0.80), vec3f(0.48, 0.62, 0.72),
    vec3f(0.40, 0.52, 0.62), vec3f(0.38, 0.46, 0.55)
  );
  return colors[klass % 11u];
}

@fragment
fn roadFragment(input: RoadOut) -> @location(0) vec4f {
  let base = roadColor(u32(input.klass));
  let center = 1.0 - smoothstep(0.0, 0.16, abs(input.side));
  let edge = smoothstep(0.80, 1.0, abs(input.side));
  var color = base * (0.68 + center * 0.34) + center * vec3f(0.15, 0.20, 0.22);
  color *= 1.0 - edge * 0.25;
  if (!is2D()) {
    color *= 0.72 + scene.sun.w * 0.32;
    color += center * scene.params.y * base * 0.42;
    color = withFog(color, input.world);
  }
  return vec4f(color, 1.0);
}
