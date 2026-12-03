struct Camera {
  vp: mat4x4f,
  eye: vec4f,
  options: vec4f,
  avatar: vec4f,
  registration: vec4f,
}

struct Pbr {
  color: vec4f,
  emission: vec4f,
  surface: vec4f, // roughness, metallic, alpha cutoff, alpha mode
  options: vec4f, // normal scale, occlusion strength, double sided, has normal map
}

@group(0) @binding(0) var<uniform> camera: Camera;
@group(1) @binding(0) var<uniform> pbr: Pbr;
@group(1) @binding(1) var pbrSampler: sampler;
@group(1) @binding(2) var baseMap: texture_2d<f32>;
@group(1) @binding(3) var mrMap: texture_2d<f32>;
@group(1) @binding(4) var normalMap: texture_2d<f32>;
@group(1) @binding(5) var aoMap: texture_2d<f32>;
@group(1) @binding(6) var emissionMap: texture_2d<f32>;

struct ModelVertex {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
}

@vertex fn vs_model(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f) -> ModelVertex {
  let world = position + camera.registration.xyz;
  return ModelVertex(camera.vp * vec4f(world, 1), world, normal, uv);
}

@fragment fn source_pbr(input: ModelVertex, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let base = textureSample(baseMap, pbrSampler, input.uv) * pbr.color;
  let packed = textureSample(mrMap, pbrSampler, input.uv);
  let ambientOcclusion = mix(1, textureSample(aoMap, pbrSampler, input.uv).r, pbr.options.y);
  let emissive = textureSample(emissionMap, pbrSampler, input.uv).rgb * pbr.emission.rgb;
  let mapNormal = textureSample(normalMap, pbrSampler, input.uv).xyz * 2 - 1;
  let du = dpdx(input.uv);
  let dv = dpdy(input.uv);
  let dx = dpdx(input.world);
  let dy = dpdy(input.world);
  let det = du.x * dv.y - du.y * dv.x;
  let selector = i32(camera.options.y);
  if ((!front && pbr.options.z < .5) ||
      (selector > 0 && input.world[clamp(selector - 1, 0, 2)] > camera.options.z) ||
      (pbr.surface.w == 1 && base.a < pbr.surface.z) || (pbr.surface.w == 2 && base.a <= 0)) { discard; }
  var n = normalize(input.normal) * select(-1., 1., front);
  if (abs(det) > 1e-9 && pbr.options.w > .5) {
    let tx = (dx * dv.y - dy * du.y) / det;
    let by = (dy * du.x - dx * dv.x) / det;
    let tangent = tx - n * dot(tx, n);
    if (dot(tangent, tangent) > 1e-10) {
      let t = normalize(tangent);
      let b = cross(n, t);
      n = normalize(t * mapNormal.x * pbr.options.x + b * sign(dot(b, by)) * mapNormal.y * pbr.options.x + n * mapNormal.z);
    }
  }
  let r = max(.06, packed.g * pbr.surface.x);
  let metal = packed.b * pbr.surface.y;
  let v = normalize(camera.eye.xyz - input.world);
  let l = normalize(vec3f(-.42, .87, .48));
  let h = normalize(v + l);
  let nv = max(dot(n, v), .02);
  let nl = max(dot(n, l), 0);
  let nh = max(dot(n, h), 0);
  let vh = max(dot(v, h), 0);
  let a2 = pow(r, 4);
  let d = a2 / max(.00001, 3.14159 * pow(nh * nh * (a2 - 1) + 1, 2));
  let k = pow(r + 1, 2) / 8;
  let g = nl / (nl * (1 - k) + k) * nv / (nv * (1 - k) + k);
  let f0 = mix(vec3f(.04), base.rgb, metal);
  let f = f0 + (1 - f0) * pow(1 - vh, 5);
  let diffuse = base.rgb * (1 - metal) * (1 - f) / 3.14159;
  let specular = d * g * f / max(.04, 4 * nv * nl);
  let night = camera.options.x;
  let sky = clamp(reflect(-v, n).y * .5 + .5, 0, 1);
  let env = mix(vec3f(.12, .14, .16), vec3f(.52, .64, .77), sky) * mix(1, .22, night);
  let sun = mix(vec3f(1.65, 1.51, 1.30), vec3f(.23, .33, .54), night);
  let linear = (diffuse + specular) * sun * nl + (base.rgb * (1 - metal) * .6 + f * (1 - r * .65)) *
    env * ambientOcclusion + emissive;
  let mapped = linear / (1 + linear);
  let srgb = select(mapped * 12.92, 1.055 * pow(mapped, vec3f(1. / 2.4)) - .055, mapped > vec3f(.0031308));
  return vec4f(srgb, select(1, base.a, pbr.surface.w == 2));
}
