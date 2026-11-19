@group(0) @binding(2) var<storage, read_write> history: array<vec4f>;
@group(0) @binding(3) var image: texture_storage_2d<rgba8unorm, write>;

const EPS = 0.003;
const MISS = 10000.0;

struct Hit {
  distance: f32,
  normal: vec3f,
  id: u32,
}

fn sphereInterval(p: vec3f, d: vec3f, radius: f32) -> vec2f {
  let b = dot(p, d);
  let discriminant = b * b - dot(p, p) + radius * radius;
  if (discriminant < 0.0) { return vec2f(MISS, -MISS); }
  let root = sqrt(discriminant);
  return vec2f(-b - root, -b + root);
}

fn firstPositive(interval: vec2f) -> f32 {
  return select(select(MISS, interval.y, interval.y > EPS), interval.x, interval.x > EPS);
}

fn safeDivisor(d: vec3f) -> vec3f {
  return max(abs(d), vec3f(0.00001)) * select(vec3f(-1.0), vec3f(1.0), d >= vec3f(0.0));
}

fn trace(origin: vec3f, direction: vec3f, limit: f32) -> Hit {
  var closest = Hit(limit, vec3f(0.0), 6u);
  for (var i = 0u; i <= FLOOR; i++) {
    let s = subjects[i];
    let kind = u32(s.position.w);
    let local = origin - s.position.xyz;
    var distance = MISS;
    var normal = vec3f(0.0, 1.0, 0.0);
    if (kind == 0u) {
      distance = firstPositive(sphereInterval(local, direction, s.shape.x));
      normal = (local + direction * distance) / s.shape.x;
    } else if (kind == 3u) {
      let t = -local.y / safeDivisor(direction).y;
      if (t > EPS && t < closest.distance && all(abs((local + t * direction).xz) <= s.shape.xz)) { distance = t; }
    } else {
      let r = rotation(s);
      let p = transpose(r) * local;
      let d = transpose(r) * direction;
      if (kind == 1u) {
        let inv = 1.0 / safeDivisor(d);
        let a = (-s.shape.xyz - p) * inv;
        let b = (s.shape.xyz - p) * inv;
        let start = min(a, b);
        let end = max(a, b);
        let slab = vec2f(max(start.x, max(start.y, start.z)), min(end.x, min(end.y, end.z)));
        if (slab.x <= slab.y) {
          distance = firstPositive(slab);
          let q = (p + d * distance) / s.shape.xyz;
          let m = abs(q);
          let side = select(select(vec3f(0, 0, 1), vec3f(0, 1, 0), m.y >= m.z), vec3f(1, 0, 0), m.x >= max(m.y, m.z));
          normal = r * (side * sign(q));
        }
      } else {
        let bounded = sphereInterval(p, d, s.shape.w);
        let invZ = 1.0 / safeDivisor(d).z;
        let za = (-s.shape.y - p.z) * invZ;
        let zb = (s.shape.y - p.z) * invZ;
        var t = max(max(bounded.x, min(za, zb)), EPS);
        let end = min(min(bounded.y, max(za, zb)), closest.distance);
        for (var step = 0u; step < 28u && t < end; step++) {
          let q = p + d * t;
          let radial = length(q.xy);
          let sdf = length(vec2f(radial - s.shape.x, q.z)) - s.shape.y;
          if (abs(sdf) < 0.001) {
            distance = t;
            normal = r * normalize(q - vec3f(q.xy * (s.shape.x / max(radial, EPS)), 0.0));
            break;
          }
          t += max(abs(sdf) * 0.90, 0.001);
        }
      }
    }
    if (distance < closest.distance) { closest = Hit(distance, normal, i); }
  }
  return closest;
}

fn random(state: ptr<function, u32>) -> f32 {
  *state = *state * 747796405u + 2891336453u;
  let word = ((*state >> ((*state >> 28u) + 4u)) ^ *state) * 277803737u;
  return f32((word >> 22u) ^ word) * (1.0 / 4294967296.0);
}

fn sampleDisk(state: ptr<function, u32>) -> vec2f {
  let phi = random(state) * 6.283185;
  return vec2f(cos(phi), sin(phi)) * sqrt(random(state));
}

fn orient(n: vec3f, d: vec3f) -> vec3f {
  let tangent = normalize(cross(n, select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), abs(n.z) > 0.95)));
  return d.x * tangent + d.y * cross(n, tangent) + d.z * n;
}

fn hemisphere(n: vec3f, state: ptr<function, u32>) -> vec3f {
  let xy = sampleDisk(state);
  return orient(n, vec3f(xy, sqrt(max(0.0, 1.0 - dot(xy, xy)))));
}

fn glossy(d: vec3f, n: vec3f, rough: f32, state: ptr<function, u32>) -> vec3f {
  if (rough < 0.045) { return d; }
  let direction = normalize(mix(d, hemisphere(d, state), min(0.95, rough * rough * 1.54)));
  return select(direction, d, dot(direction, n) <= 0.0001);
}

fn lit(p: vec3f, n: vec3f, view: vec3f, id: u32, rng: ptr<function, u32>) -> vec3f {
  let quality = u32(studio.options.y);
  let samples = array<u32,4>(1u, 1u, 2u, 4u)[quality];
  var color = vec3f(0.0);
  for (var i = 0u; i < 2u; i++) {
    let lamp = studio.lights[i];
    let direct = lamp.point.xyz - p;
    let axis = normalize(direct);
    for (var s = 0u; s < samples; s++) {
      var disk = vec2f(0.0);
      if (quality >= 2u) { disk = sampleDisk(rng) * lamp.point.w; }
      let lightRay = direct + orient(axis, vec3f(disk, 0.0));
      let end = length(lightRay);
      let l = lightRay / end;
      if (dot(n, l) <= 0.0) { continue; }
      var visibility = vec3f(1.0);
      if (quality > 0u) {
        let blocker = trace(p + n * EPS * 2.0, l, end - EPS);
        if (blocker.id <= FLOOR) {
          let surface = subjects[blocker.id];
          visibility = surface.optical.z * surface.color.rgb * 0.58;
        }
      }
      color += directMaterial(p, n, view, id, lamp, l) * visibility;
    }
  }
  return color / f32(samples);
}

fn ambient(id: u32, p: vec3f, n: vec3f) -> vec3f {
  let s = subjects[id];
  return pigment(id, p) * vec3f(0.21, 0.25, 0.37) * contact(p, n, id) * (1.0 - s.optical.x);
}

fn surfaceReflection(p: vec3f, d: vec3f, rng: ptr<function, u32>) -> vec3f {
  let hit = trace(p, d, 65.0);
  if (hit.id > FLOOR) { return gallery(d); }
  let point = p + d * hit.distance;
  let n = normalize(hit.normal);
  let material = subjects[hit.id];
  return lit(point, n, -d, hit.id, rng) + ambient(hit.id, point, n)
    + gallery(reflect(d, n)) * baseReflectance(material, pigment(hit.id, point)) * studio.options.z;
}

fn rayTrace(start: vec3f, direction: vec3f, rng: ptr<function, u32>) -> vec3f {
  var result = vec3f(0.0);
  var weight = vec3f(1.0);
  var p = start;
  var d = direction;
  for (var bounce = 0u; bounce <= u32(studio.size.z); bounce++) {
    let hit = trace(p, d, 65.0);
    if (hit.id > FLOOR) { return result + weight * gallery(d); }
    if (bounce == 0u && hit.id == FLOOR) {
      let fog = smoothstep(8.0, 17.0, hit.distance);
      result += gallery(d) * fog;
      weight *= 1.0 - fog;
    }
    p += d * hit.distance;
    let s = subjects[hit.id];
    let front = dot(d, hit.normal) < 0.0;
    let n = normalize(select(-hit.normal, hit.normal, front));
    let tint = pigment(hit.id, p);
    let reflection = glossy(reflect(d, n), n, s.color.w, rng);
    let f = fresnel(dot(n, -d), baseReflectance(s, tint)) * studio.options.z;
    let direct = lit(p, n, -d, hit.id, rng);
    if (s.optical.z > 0.5) {
      if (!front) { weight *= exp(-(1.0 - tint) * hit.distance * 0.53); }
      result += weight * direct;
      let transmitted = refract(d, n, select(s.optical.y, 1.0 / s.optical.y, front));
      if (dot(transmitted, transmitted) <= 0.00001) {
        d = reflection;
      } else {
        if (bounce < u32(studio.size.z) && max(max(f.r, f.g), f.b) > 0.01) {
          result += weight * f * surfaceReflection(p + n * EPS * 2.0, reflection, rng);
        }
        weight *= 1.0 - f;
        d = glossy(transmitted, -n, s.color.w, rng);
      }
    } else {
      result += weight * (direct + ambient(hit.id, p, n)) * (1.0 - f * 0.50);
      weight *= f * (1.0 - s.color.w * 0.62);
      d = reflection;
      if (max(max(weight.r, weight.g), weight.b) < 0.008) { return result; }
    }
    p += d * EPS * 2.0;
  }
  return result + weight * gallery(d) * 0.7;
}

fn pathTrace(start: vec3f, direction: vec3f, rng: ptr<function, u32>) -> vec3f {
  var result = vec3f(0.0);
  var throughput = vec3f(1.0);
  var p = start;
  var d = direction;
  for (var bounce = 0u; bounce <= u32(studio.size.z); bounce++) {
    let hit = trace(p, d, 65.0);
    if (hit.id > FLOOR) { return result + throughput * gallery(d); }
    if (bounce == 0u && hit.id == FLOOR) {
      let fog = smoothstep(8.0, 17.0, hit.distance);
      result += gallery(d) * fog;
      throughput *= 1.0 - fog;
    }
    p += d * hit.distance;
    let s = subjects[hit.id];
    let front = dot(d, hit.normal) < 0.0;
    let n = normalize(select(-hit.normal, hit.normal, front));
    let tint = pigment(hit.id, p);
    if (s.optical.z > 0.5 && !front) { throughput *= exp(-(1.0 - tint) * hit.distance * 0.53); }
    result += throughput * lit(p, n, -d, hit.id, rng);
    let f = fresnel(dot(n, -d), baseReflectance(s, tint)) * studio.options.z;
    let probability = clamp(max(max(f.r, f.g), f.b), 0.045, 0.96);
    if (s.optical.z > 0.5) {
      let transmitted = refract(d, n, select(s.optical.y, 1.0 / s.optical.y, front));
      if (dot(transmitted, transmitted) <= 0.00001) {
        d = glossy(reflect(d, n), n, s.color.w, rng);
      } else if (random(rng) < probability) {
        d = glossy(reflect(d, n), n, s.color.w, rng);
        throughput *= f / probability;
      } else {
        d = glossy(transmitted, -n, s.color.w, rng);
        throughput *= (1.0 - f) / (1.0 - probability);
      }
    } else if (random(rng) < probability) {
      d = glossy(reflect(d, n), n, s.color.w, rng);
      throughput *= f / probability;
    } else {
      d = hemisphere(n, rng);
      throughput *= (1.0 - f) * tint * (1.0 - s.optical.x) * contact(p, n, hit.id) / (1.0 - probability);
    }
    if (max(max(throughput.r, throughput.g), throughput.b) < 0.007) { return result; }
    p += d * EPS * 2.0;
  }
  return result;
}

@compute @workgroup_size(8, 8)
fn tracePixels(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2u(studio.size.xy);
  if (any(id.xy >= size)) { return; }
  let index = id.y * size.x + id.x;
  let previous = studio.eye.w;
  let count = u32(studio.size.w);
  var rng = index * 1640531527u + u32(previous) * 277803737u + 7681u;
  var sum = vec3f(0.0);
  for (var i = 0u; i < count; i++) {
    let jitter = vec2f(random(&rng), random(&rng));
    let direction = studioRay((vec2f(id.xy) + jitter) / studio.size.xy);
    var radiance = vec3f(0.0);
    if (studio.options.x > 1.5) {
      radiance = pathTrace(studio.eye.xyz, direction, &rng);
    } else {
      radiance = rayTrace(studio.eye.xyz, direction, &rng);
    }
    sum += min(radiance, vec3f(9.0));
  }
  if (previous > 0.0) { sum += history[index].rgb * previous; }
  let average = sum / (previous + f32(count));
  history[index] = vec4f(average, 1.0);
  textureStore(image, vec2i(id.xy), vec4f(pixelColor(average), 1.0));
}
