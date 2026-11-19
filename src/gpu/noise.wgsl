fn hash3(p: vec3f) -> f32 {
  let q = fract(p * 0.1031);
  let r = q + dot(q, q.yzx + 33.33);
  return fract((r.x + r.y) * r.z);
}

fn noise3(p: vec3f) -> f32 {
  let cell = floor(p);
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  let a = mix(hash3(cell), hash3(cell + vec3f(1.0, 0.0, 0.0)), w.x);
  let b = mix(hash3(cell + vec3f(0.0, 1.0, 0.0)), hash3(cell + vec3f(1.0, 1.0, 0.0)), w.x);
  let c = mix(hash3(cell + vec3f(0.0, 0.0, 1.0)), hash3(cell + vec3f(1.0, 0.0, 1.0)), w.x);
  let d = mix(hash3(cell + vec3f(0.0, 1.0, 1.0)), hash3(cell + vec3f(1.0, 1.0, 1.0)), w.x);
  return mix(mix(a, b, w.y), mix(c, d, w.y), w.z);
}
