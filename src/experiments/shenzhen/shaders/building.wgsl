struct BuildingIn {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) height: f32,
  @location(3) flags: f32,
}

struct BuildingOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) height: f32,
  @location(3) flags: f32,
}

@vertex
fn buildingVertex(input: BuildingIn) -> BuildingOut {
  var p = input.position;
  if (is2D()) { p = vec3f(p.x, 0.62, p.z); }
  return BuildingOut(scene.vp * vec4f(p, 1.0), p, input.normal, input.height, input.flags);
}

@fragment
fn buildingFragment(input: BuildingOut) -> @location(0) vec4f {
  if (is2D() && abs(input.normal.y) < 0.5) { discard; }
  let normal = normalize(input.normal);
  var color = heightColor(input.height, input.flags);
  let roof = smoothstep(0.62, 0.92, normal.y);
  if (!is2D()) {
    if (roof > 0.5) {
      color = mix(color, vec3f(0.12, 0.17, 0.22), 0.58);
    } else {
      let floorBand = smoothstep(0.72, 0.94, abs(sin(input.world.y * 0.58)));
      let mullion = smoothstep(0.84, 0.98, abs(sin((input.world.x + input.world.z) * 0.54)));
      color *= 0.82 + floorBand * 0.10;
      color *= 0.92 + mullion * 0.08;
    }
    color = surfaceLight(normal, input.world, color);
    let night = scene.params.y;
    let windowsX = step(0.56, fract(input.world.x * 0.62 + input.world.z * 0.11));
    let windowsZ = step(0.56, fract(input.world.z * 0.62 - input.world.x * 0.09));
    let floors = step(0.38, fract(input.world.y * 0.37));
    let window = windowsX * windowsZ * floors * smoothstep(12.0, 38.0, input.height) * night;
    let warm = mix(vec3f(1.0, 0.64, 0.32), vec3f(0.42, 0.76, 1.0), step(0.52, fract(input.world.x * 0.09 + input.world.z * 0.06)));
    color += window * warm * 0.86;
    color = withFog(color, input.world);
  } else {
    color *= 0.86;
  }
  return vec4f(color, 1.0);
}
