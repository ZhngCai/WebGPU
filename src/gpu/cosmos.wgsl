fn randomStar(seed: u32) -> f32 {
  var x = seed * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) * (1.0 / 4294967296.0);
}

fn starLayer(uv: vec2f, scale: vec2f, chance: f32) -> vec3f {
  let p = uv * scale;
  let id = floor(p);
  let key = vec3f(id, 11.0);
  let spark = hash3(key);
  let offset = vec2f(hash3(key + 3.9), hash3(key + 7.5)) * 0.65 + 0.18;
  let r = length(fract(p) - offset);
  let color = mix(vec3f(1.0, 0.73, 0.52), vec3f(0.64, 0.79, 1.0), hash3(key + 2.7));
  let flare = exp(-r * r * 77.0) * 0.16 + exp(-r * r * 350.0) * 0.88;
  return color * flare * smoothstep(chance, 1.0, spark);
}

fn deepSky(dir: vec3f) -> vec3f {
  let uv = vec2f(atan2(dir.z, dir.x) * 0.15915494 + 0.5, asin(clamp(dir.y, -1.0, 1.0)) * 0.31830989 + 0.5);
  let band = exp(-pow(dot(dir, normalize(vec3f(0.3, 0.74, -0.43))) * 2.8, 2.0));
  let cloud = noise3(dir * 5.0 + 17.3) * 0.64 + noise3(dir * 14.0 + 6.0) * 0.36;
  return vec3f(0.009, 0.014, 0.031) + band * cloud * vec3f(0.042, 0.033, 0.082)
    + starLayer(uv, vec2f(228.0, 114.0), 0.91) + starLayer(uv, vec2f(530.0, 265.0), 0.74) * 0.38;
}
