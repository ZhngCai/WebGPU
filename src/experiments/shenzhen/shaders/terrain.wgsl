struct TerrainIn {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
}

struct TerrainOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) height: f32,
}

@vertex
fn terrainVertex(input: TerrainIn) -> TerrainOut {
  let p = flatten(input.position);
  return TerrainOut(scene.vp * vec4f(p, 1.0), p, input.normal, input.position.y);
}

@fragment
fn terrainFragment(input: TerrainOut) -> @location(0) vec4f {
  let h = input.height;
  let t = clamp(h / 430.0, 0.0, 1.0);
  var color = mix(vec3f(0.055, 0.125, 0.125), vec3f(0.14, 0.26, 0.20), smoothstep(0.0, 0.22, t));
  color = mix(color, vec3f(0.30, 0.31, 0.23), smoothstep(0.20, 0.58, t));
  color = mix(color, vec3f(0.47, 0.45, 0.39), smoothstep(0.55, 0.86, t));
  color = mix(color, vec3f(0.64, 0.68, 0.66), smoothstep(0.84, 1.0, t));
  let band = abs(fract(h / 25.0) - 0.5);
  let contour = 1.0 - smoothstep(0.46, 0.49, band);
  if (!is2D()) {
    color = surfaceLight(input.normal, input.world, color);
    color += contour * vec3f(0.12, 0.22, 0.20) * 0.35;
    color = withFog(color, input.world);
  } else {
    color += contour * 0.04;
  }
  return vec4f(color, 1.0);
}
