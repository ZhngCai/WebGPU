struct BuildingIn {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) height: f32,
  @location(3) flags: f32,
  @location(4) material: f32,
  @location(5) tint: vec3f,
}

struct BuildingOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) height: f32,
  @location(3) flags: f32,
  @location(4) material: f32,
  @location(5) tint: vec3f,
}

@group(1) @binding(0) var facadeAtlas: texture_2d<f32>;
@group(1) @binding(1) var facadeSampler: sampler;

@vertex
fn buildingVertex(input: BuildingIn) -> BuildingOut {
  var p = input.position;
  if (is2D()) { p = vec3f(p.x, 0.62, p.z); }
  return BuildingOut(scene.vp * vec4f(p, 1.0), p, input.normal, input.height, input.flags, input.material, input.tint);
}

fn skyReflection(ray: vec3f) -> vec3f {
  let horizon = 0.5 + 0.5 * ray.y;
  let sky = mix(vec3f(0.06, 0.10, 0.16), vec3f(0.34, 0.52, 0.70), horizon);
  let sun = pow(max(dot(ray, normalize(scene.sun.xyz)), 0.0), 32.0);
  return sky + sun * vec3f(1.0, 0.82, 0.55) * 0.8;
}

@fragment
fn buildingFragment(input: BuildingOut) -> @location(0) vec4f {
  if (is2D() && abs(input.normal.y) < 0.5) { discard; }
  let normal = normalize(input.normal);
  let view = normalize(scene.eye.xyz - input.world);
  let material = u32(input.material);
  let roof = smoothstep(0.62, 0.92, normal.y);
  let distance = length(scene.eye.xyz - input.world);
  let detail = 1.0 - smoothstep(900.0, 2600.0, distance);
  var color = input.tint;
  var metallic = 0.0;
  var roughness = 0.75;

  if (material == 0u) { metallic = 0.82; roughness = 0.13; }
  else if (material == 1u) { metallic = 0.92; roughness = 0.08; }
  else if (material == 2u) { metallic = 0.88; roughness = 0.27; }
  else if (material == 4u) { roughness = 0.90; }
  else if (material == 5u) { roughness = 0.68; }
  else if (material == 6u) { roughness = 0.62; }

  if (!is2D()) {
    var tile = 1u;
    if (material == 0u || material == 1u) { tile = 0u; }
    else if (material == 4u) { tile = 2u; }
    else if (material == 5u) { tile = 3u; }
    let pattern = textureSample(facadeAtlas, facadeSampler, vec2((f32(tile) + fract((input.world.x + input.world.z) * 0.075)) / 4.0, fract(input.world.y * 0.095))).rgb;
    color *= mix(vec3f(1.0), pattern * 1.45, 0.34);
    if (roof > 0.5) {
      color = mix(color, vec3f(0.10, 0.14, 0.18), 0.72);
      metallic = 0.15;
      roughness = 0.82;
    } else {
      let floorBand = smoothstep(0.70, 0.95, abs(sin(input.world.y * 0.52)));
      let mullion = smoothstep(0.80, 0.98, abs(sin((input.world.x + input.world.z) * 0.62)));
      if (material == 0u || material == 1u) {
        color *= 0.72 + floorBand * 0.18;
        color *= 0.78 + mullion * 0.24;
        color = mix(color, skyReflection(reflect(-view, normal)), 0.34 + (1.0 - roughness) * 0.22);
      } else if (material == 2u) {
        color *= 0.84 + mullion * 0.12;
      } else if (material == 4u) {
        let brick = step(0.46, fract(input.world.y * 1.6)) * step(0.50, fract((input.world.x + input.world.z) * 1.1));
        color *= 0.86 + brick * 0.12;
      } else if (material == 5u) {
        color *= 0.88 + floorBand * 0.08;
      } else {
        color *= 0.86 + floorBand * 0.08;
      }
      let windowGrid = step(0.58, fract(input.world.x * 0.55 + input.world.z * 0.12)) * step(0.58, fract(input.world.z * 0.55 - input.world.x * 0.10));
      let floors = step(0.36, fract(input.world.y * 0.36));
      let windows = windowGrid * floors * smoothstep(10.0, 34.0, input.height) * detail;
      let dayGlass = mix(vec3f(0.12, 0.22, 0.28), vec3f(0.28, 0.48, 0.62), floors) * windows * (0.20 + (1.0 - scene.params.y) * 0.28);
      color = mix(color, dayGlass, windows * 0.45);
      color = surfaceLight(normal, input.world, color);
      let spec = pow(max(dot(normal, normalize(view + normalize(scene.sun.xyz))), 0.0), mix(60.0, 8.0, roughness)) * (1.0 - roughness) * (0.30 + metallic * 0.45);
      color += vec3f(spec) * scene.sun.w;
      let night = scene.params.y;
      let warm = mix(vec3f(1.0, 0.64, 0.32), vec3f(0.42, 0.76, 1.0), step(0.52, fract(input.world.x * 0.09 + input.world.z * 0.06)));
      color += windows * night * warm * (0.55 + (1.0 - roughness) * 0.28);
      color = withFog(color, input.world);
    }
  } else {
    color *= 0.86;
  }
  return vec4f(color, 1.0);
}
