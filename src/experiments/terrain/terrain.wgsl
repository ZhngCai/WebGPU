struct Survey {
  vp: mat4x4f,
  eye: vec4f,
  light: vec4f,
  shape: vec4f,
  style: vec4f,
}

@group(0) @binding(0) var<uniform> survey: Survey;
@group(0) @binding(1) var<storage, read_write> heights: array<f32>;
@group(0) @binding(2) var<storage, read> surfaceHeights: array<f32>;

fn dimension() -> u32 { return u32(survey.shape.x); }

fn heightIndex(cell: vec2i) -> u32 {
  let bounded = vec2u(clamp(cell, vec2i(0), vec2i(i32(dimension()) - 1)));
  return bounded.y * dimension() + bounded.x;
}

fn elevation(p: vec2f) -> f32 {
  let seed = survey.shape.w;
  let salt = fract(seed * vec3f(0.001436, 0.008117, 0.000331)) * vec3f(83.0, 73.0, 33.0);
  let q = vec3f(p * survey.shape.z, 0.0) + salt + vec3f(4.5, 12.4, 2.3);
  let warping = vec3f(noise3(q * 0.46 + 9.37), noise3(q * 0.46 + 24.8), 0.5);
  var octave = q + (warping - 0.5) * 1.14;
  var weight = 0.54;
  var ridge = 0.0;
  var mass = 0.0;
  for (var i = 0; i < 6; i++) {
    let n = noise3(octave);
    let spine = 1.0 - abs(n * 2.0 - 1.0);
    ridge += spine * spine * weight;
    mass += n * weight;
    weight *= 0.49;
    octave = vec3f(octave.x * 0.82 - octave.y * 0.57, octave.x * 0.57 + octave.y * 0.82, octave.z) * 2.07
      + vec3f(2.4, 1.25, 5.4);
  }
  let coast = length(p * vec2f(0.95, 1.08)) + (noise3(q * 0.55 + 37.6) - 0.5) * 0.28;
  let footprint = 1.0 - smoothstep(0.21, 0.91, coast);
  let mountain = (0.20 + ridge * 0.93 + mass * 0.39) * footprint;
  return mountain - 0.269;
}

@compute @workgroup_size(8, 8)
fn generate(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(dimension()))) { return; }
  let planar = vec2f(id.xy) / (survey.shape.x - 1.0) * 2.0 - 1.0;
  heights[heightIndex(vec2i(id.xy))] = elevation(planar);
}

struct TerrainVertex {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) height: f32,
}

fn groundAt(cell: vec2i) -> f32 { return max(0.0, surfaceHeights[heightIndex(cell)]) * survey.shape.y; }

@vertex
fn drawTerrain(@builtin(vertex_index) i: u32) -> TerrainVertex {
  let cell = vec2i(i32(i % dimension()), i32(i / dimension()));
  let unit = vec2f(cell) / (survey.shape.x - 1.0) - 0.5;
  let ground = groundAt(cell);
  let world = vec3f(unit.x * survey.style.w, ground, unit.y * survey.style.w);
  let slope = vec2f(
    groundAt(cell + vec2i(1, 0)) - groundAt(cell - vec2i(1, 0)),
    groundAt(cell + vec2i(0, 1)) - groundAt(cell - vec2i(0, 1)),
  );
  let spacing = survey.style.w / (survey.shape.x - 1.0);
  let normal = normalize(vec3f(-slope.x, spacing * 2.0, -slope.y));
  return TerrainVertex(survey.vp * vec4f(world, 1.0), world, normal, surfaceHeights[i]);
}

fn coastWater(world: vec3f, raw: f32) -> vec3f {
  let coords = world.xz / survey.style.w;
  let t = survey.style.x;
  let shallow = smoothstep(-0.25, -0.007, raw);
  let wave = vec2f(sin(world.x * 10.0 + world.z * 5.0 - t * 1.9), cos(world.z * 16.0 - world.x * 7.0 + t * 1.45));
  let waveNormal = normalize(vec3f(wave.x * 0.065, 1.0, wave.y * 0.065));
  let v = normalize(survey.eye.xyz - world);
  let shimmer = pow(max(0.0, dot(waveNormal, normalize(survey.light.xyz + v))), 24.0);
  let rim = exp(raw * 108.0) * 0.22;
  let edge = max(abs(coords.x), abs(coords.y));
  let border = smoothstep(0.488, 0.5, edge);
  let base = mix(vec3f(0.049, 0.104, 0.169), vec3f(0.088, 0.36, 0.42), shallow);
  return base + shimmer * vec3f(0.18, 0.25, 0.33) + rim * vec3f(0.39, 0.72, 0.73)
    + border * vec3f(0.16, 0.25, 0.32);
}

@fragment
fn shadeTerrain(vertex: TerrainVertex) -> @location(0) vec4f {
  let h = vertex.height;
  let n = normalize(vertex.normal);
  let level = h * 23.0;
  let segment = abs(fract(level + 0.5) - 0.5);
  let contour = 1.0 - smoothstep(0.043, min(0.28, 0.095 + fwidth(level)), segment);
  if (h < 0.0) { return vec4f(coastWater(vertex.world, h), 1.0); }

  var coast = vec3f(0.35, 0.56, 0.50);
  var rock = vec3f(0.32, 0.46, 0.38);
  var snow = vec3f(0.82, 0.94, 0.97);
  if (survey.style.z > 1.5) {
    coast = vec3f(0.37, 0.33, 0.57);
    rock = vec3f(0.56, 0.33, 0.66);
    snow = vec3f(1.0, 0.75, 0.93);
  } else if (survey.style.z > 0.5) {
    coast = vec3f(0.32, 0.26, 0.29);
    rock = vec3f(0.57, 0.27, 0.23);
    snow = vec3f(0.99, 0.65, 0.39);
  }
  let rawStone = mix(coast, rock, smoothstep(0.07, 0.36, h + (1.0 - n.y) * 0.22));
  let glacial = smoothstep(0.34, 0.69, h + n.y * 0.20);
  let surface = mix(rawStone, snow, glacial);
  let diffuse = max(0.0, dot(n, survey.light.xyz));
  let bounced = max(0.0, dot(n, vec3f(0.66, 0.28, -0.64)));
  let tone = surface * (vec3f(0.26, 0.30, 0.39) + diffuse * vec3f(0.80, 0.76, 0.68) + bounced * vec3f(0.13, 0.19, 0.29));
  let ink = mix(tone, tone * 0.70 + vec3f(0.04, 0.06, 0.08), contour * survey.style.y * 0.68);
  return vec4f(ink, 1.0);
}

@fragment
fn atmosphere(vertex: ScreenVertex) -> @location(0) vec4f {
  let centered = vertex.uv - vec2f(0.5, 0.52);
  let halo = exp(-dot(centered * vec2f(1.0, 1.38), centered) * 6.4);
  let pattern = abs(fract(vertex.uv * vec2f(28.0, 16.0) + 0.5) - 0.5);
  let grid = (1.0 - smoothstep(0.007, 0.034, min(pattern.x, pattern.y))) * halo;
  return vec4f(vec3f(0.030, 0.044, 0.068) + halo * vec3f(0.036, 0.098, 0.128) + grid * vec3f(0.022, 0.024, 0.031), 1.0);
}
