struct Scene {
  vp: mat4x4f,
  eye: vec4f,
  sun: vec4f,
  params: vec4f,
  viewport: vec4f,
}

@group(0) @binding(0) var<uniform> scene: Scene;

fn is2D() -> bool { return scene.params.z > 0.5; }

fn flatten(p: vec3f) -> vec3f {
  if (is2D()) { return vec3f(p.x, 0.45, p.z); }
  return p;
}

fn fogAmount(world: vec3f) -> f32 {
  let distance = length(world.xz - scene.eye.xz);
  return smoothstep(1400.0, 26000.0, distance) * scene.viewport.w;
}

fn withFog(color: vec3f, world: vec3f) -> vec3f {
  let night = scene.params.y;
  let horizon = mix(vec3f(0.075, 0.105, 0.155), vec3f(0.012, 0.020, 0.042), night);
  return mix(color, horizon, fogAmount(world));
}

fn heightColor(height: f32, flags: f32) -> vec3f {
  let t = clamp(height / 95.0, 0.0, 1.0);
  var color = mix(vec3f(0.20, 0.27, 0.34), vec3f(0.34, 0.50, 0.60), smoothstep(0.0, 0.55, t));
  color = mix(color, vec3f(0.58, 0.72, 0.82), smoothstep(0.62, 1.0, t));
  if (f32(u32(flags) & 1u) > 0.5) { color = mix(color, vec3f(0.66, 0.55, 0.78), 0.18); }
  return color;
}

fn surfaceLight(normal: vec3f, world: vec3f, base: vec3f) -> vec3f {
  let n = normalize(normal);
  let sun = normalize(scene.sun.xyz);
  let view = normalize(scene.eye.xyz - world);
  let diffuse = max(dot(n, sun), 0.0) * scene.sun.w;
  let ambient = 0.42 + max(0.0, n.y) * 0.17;
  let rim = pow(1.0 - abs(dot(n, view)), 2.0) * 0.16;
  let night = scene.params.y;
  return base * (ambient + diffuse * (1.0 - night * 0.55)) + rim * mix(vec3f(0.20, 0.45, 0.62), vec3f(0.22, 0.58, 0.92), night);
}
