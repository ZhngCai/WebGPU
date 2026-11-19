struct Scene {
  vp: mat4x4f,
  inverse: mat4x4f,
  eye: vec4f,
  screen: vec4f,
  orbit: vec4f,
  optics: vec4f,
}

struct Dust {
  position: vec4f,
  velocity: vec4f,
}

@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<storage, read_write> dust: array<Dust>;
@group(0) @binding(2) var<storage, read> visibleDust: array<Dust>;

fn pigment(heat: f32) -> vec3f {
  if (scene.optics.z > 1.5) {
    return mix(vec3f(0.27, 0.13, 0.85), vec3f(1.0, 0.52, 0.77), heat);
  }
  if (scene.optics.z > 0.5) {
    return mix(vec3f(0.15, 0.30, 0.95), vec3f(0.63, 0.94, 1.0), heat);
  }
  return mix(vec3f(0.91, 0.18, 0.087), vec3f(1.0, 0.78, 0.37), heat);
}

fn seedDust(i: u32, inner: f32) -> Dust {
  let seed = i * 13u + u32(scene.screen.z * 69.0) * 1597u;
  let angle = randomStar(seed + 71u) * 6.283185;
  let r = mix(inner * 1.08, scene.orbit.z * 1.47, pow(randomStar(seed + 29u), 1.45));
  let p = vec3f(cos(angle) * r, (randomStar(seed + 5u) - 0.5) * (0.12 + r * 0.12), sin(angle) * r);
  let tangential = sqrt(0.88 * scene.orbit.y / r) * mix(0.73, 1.04, randomStar(seed + 4u));
  let v = vec3f(-sin(angle) * tangential, 0.0, cos(angle) * tangential);
  return Dust(vec4f(p, randomStar(seed + 12u)), vec4f(v, 0.0));
}

@compute @workgroup_size(128)
fn advanceDust(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= u32(scene.screen.w)) { return; }
  let inner = scene.orbit.x;
  if (i >= u32(scene.optics.w)) {
    dust[i] = seedDust(i, inner);
    return;
  }
  let a = dust[i];
  let p = a.position.xyz;
  let r = length(p);
  let dt = scene.eye.w * scene.orbit.w;
  let v = a.velocity.xyz * exp(-dt * (0.025 + 0.12 * exp(-r))) - p * (0.88 * scene.orbit.y * dt / max(r * r * r, 0.032));
  let next = p + v * dt;
  if (length(next) < inner || r > scene.orbit.z * 2.1) {
    dust[i] = seedDust(i, inner);
  } else {
    dust[i] = Dust(vec4f(next, a.position.w), vec4f(v, 0.0));
  }
}

fn diskEmission(p: vec3f, direction: vec3f, inner: f32, outer: f32) -> vec4f {
  let r = length(p.xz);
  let span = max(0.25, outer - inner);
  let f = (r - inner) / span;
  let falloff = smoothstep(-0.02, 0.08, f) * (1.0 - smoothstep(0.74, 1.02, f));
  let scale = 0.05 + r * 0.039;
  let thickness = exp(-pow(p.y / scale, 2.0));
  let angle = atan2(p.z, p.x);
  let spin = scene.screen.z * 0.66 / max(pow(r, 1.5), 0.19);
  let spiral = angle * 5.0 - r * 7.4 - spin;
  let filaments = 0.54 + 0.18 * sin(spiral) + 0.12 * sin(spiral * 2.0 + r * 21.0);
  let bands = 0.72 + 0.19 * sin(r * 57.0 + filaments * 3.0) + 0.10 * sin(r * 111.0);
  let noise = noise3(p * 7.0 + vec3f(cos(angle - spin), 4.2, sin(angle - spin)) * 2.0);
  let tangent = vec3f(-p.z, 0.0, p.x) / max(r, 0.05);
  let doppler = clamp(1.0 - dot(tangent, direction) * 0.49, 0.52, 1.55);
  let heat = clamp(1.08 - f * 0.83, 0.0, 1.0);
  let emission = pigment(heat) * (0.73 + heat * 1.4) + vec3f(1.0, 0.88, 0.74) * pow(heat, 7.0) * 1.1;
  let density = falloff * thickness * max(0.08, bands * (filaments + noise * 0.67)) * (2.4 + heat * 2.9);
  return vec4f(emission * (doppler * doppler), density);
}

@fragment
fn lensImage(vertex: ScreenVertex) -> @location(0) vec4f {
  let ndc = vertex.uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0);
  let world = scene.inverse * vec4f(ndc, 1.0, 1.0);
  let eye = scene.eye.xyz;
  let original = normalize(world.xyz / world.w - eye);
  var direction = original;
  var light = vec3f(0.0);
  var transmission = 1.0;
  var captured = false;
  let horizon = scene.orbit.x;
  let outer = scene.orbit.z;
  let inner = horizon * 1.11;
  let influence = outer + 0.75;
  let approach = -dot(eye, direction);
  let impact = sqrt(max(0.0, dot(eye, eye) - approach * approach));
  if (impact < influence && approach > 0.0) {
    var p = eye + direction * max(0.0, approach - sqrt(max(0.0, influence * influence - impact * impact)));
    // Euclidean ray integration with an approximate transverse gravitational deflection, not a GR geodesic solver.
    let strength = horizon * 0.81 * scene.orbit.y * scene.optics.y;
    for (var i = 0u; i < 62u; i++) {
      let r = length(p);
      if (r < horizon) {
        captured = true;
        break;
      }
      if (r > influence + 0.05 && dot(p, direction) > 0.0) { break; }
      let step = clamp(r * 0.19, 0.045, 0.30);
      let radial = p / r;
      let transverse = radial - direction * dot(radial, direction);
      direction = normalize(direction - transverse * (strength * step / max(r * r, 0.04)));
      let next = p + direction * step;
      let deltaY = next.y - p.y;
      let nearest = select(0.5, clamp(-p.y / select(1.0, deltaY, abs(deltaY) > 0.0001), 0.0, 1.0), abs(deltaY) > 0.0001);
      let mid = mix(p, next, nearest);
      if (abs(mid.y) < 0.26 && length(mid.xz) < outer * 1.05) {
        let glow = diskEmission(mid, direction, inner, outer);
        let opacity = 1.0 - exp(-glow.a * step);
        light += transmission * glow.rgb * opacity;
        transmission *= 1.0 - opacity;
        if (transmission < 0.013) { break; }
      }
      p = next;
    }
  }
  if (!captured) {
    light += deepSky(direction) * transmission * scene.optics.x;
    let edge = horizon * (1.02 + scene.orbit.y * scene.optics.y * 0.62);
    let halo = exp(-pow((impact - edge) / (horizon * 0.29 + 0.04), 2.0));
    light += pigment(0.65) * halo * 0.27 * scene.optics.y * transmission;
  }
  let mapped = pow(1.0 - exp(-light * 1.09), vec3f(0.91));
  return vec4f(mapped, 1.0);
}

struct Spark {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) glow: vec4f,
}

const CORNERS = array<vec2f, 6>(vec2f(-1.0,-1.0),vec2f(1.0,-1.0),vec2f(-1.0,1.0),vec2f(-1.0,1.0),vec2f(1.0,-1.0),vec2f(1.0,1.0));

@vertex
fn showDust(@builtin(vertex_index) vi: u32, @builtin(instance_index) i: u32) -> Spark {
  let grain = visibleDust[i].position;
  let ray = grain.xyz - scene.eye.xyz;
  let lengthRay = length(ray);
  let direction = ray / max(0.001, lengthRay);
  let approach = -dot(scene.eye.xyz, direction);
  let impact = length(cross(scene.eye.xyz, direction));
  let blocked = approach > 0.0 && approach < lengthRay && impact < scene.orbit.x * (1.0 + 0.52 * scene.orbit.y * scene.optics.y);
  let size = (0.82 + pow(grain.w, 8.0) * 1.85) * max(1.0, scene.screen.y / 730.0);
  let r = length(grain.xyz);
  let bright = (0.09 + pow(grain.w, 5.0) * 0.18) * smoothstep(scene.orbit.x, scene.orbit.x + 0.18, r);
  let at = scene.vp * vec4f(grain.xyz, 1.0);
  let corner = CORNERS[vi];
  let offset = corner * size * 2.0 * at.w / scene.screen.xy;
  return Spark(vec4f(at.xy + offset, at.zw), corner, vec4f(pigment(clamp(1.0 - r / scene.orbit.z, 0.0, 1.0)), select(bright, 0.0, blocked)));
}

@fragment
fn starDust(spark: Spark) -> @location(0) vec4f {
  return vec4f(spark.glow.rgb, spark.glow.a * (1.0 - smoothstep(0.02, 1.0, length(spark.uv))));
}
