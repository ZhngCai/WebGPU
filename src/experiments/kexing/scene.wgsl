struct Camera {
  vp: mat4x4f,
  eye: vec4f,
  options: vec4f,
  avatar: vec4f,
  registration: vec4f,
}

@group(0) @binding(0) var<uniform> camera: Camera;

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) surface: vec4f,
}

@vertex fn vs(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) surface: vec4f,
) -> VertexOut {
  let world = position + select(vec3f(0), camera.avatar.xyz, surface.x > 6.5);
  return VertexOut(camera.vp * vec4f(world, 1), world, normal, color, surface);
}

@vertex fn vs_model(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) surface: vec4f,
) -> VertexOut {
  let world = position + camera.registration.xyz;
  return VertexOut(camera.vp * vec4f(world, 1), world, normal, color, surface);
}

@vertex fn vs_instances(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) surface: vec4f,
  @location(4) transform: vec3f,
) -> VertexOut {
  let facing = vec3f(1, 1, transform.z);
  let world = position * facing + vec3f(transform.x, 0, transform.y);
  return VertexOut(camera.vp * vec4f(world, 1), world, normal * facing, color, surface);
}

fn grid(uv: vec2f) -> f32 {
  let width = max(fwidth(uv), vec2f(.0001));
  let lines = abs(fract(uv - .5) - .5) / width;
  return (1 - min(1, min(lines.x, lines.y))) * (1 - smoothstep(.27, .65, max(width.x, width.y)));
}

fn shade(input: VertexOut) -> vec4f {
  let night = camera.options.x;
  let style = input.surface.x;
  let roughness = max(.09, input.surface.y);
  let metallic = input.surface.z;
  let n = normalize(input.normal);
  let view = normalize(camera.eye.xyz - input.world);
  let light = normalize(vec3f(-.42, .87, .48));
  let halfVector = normalize(light + view);
  let nl = max(dot(n, light), 0);
  let nv = max(dot(n, view), .02);
  let nh = max(dot(n, halfVector), 0);
  let vh = max(dot(view, halfVector), 0);
  let a2 = roughness * roughness * roughness * roughness;
  let distribution = a2 / max(.0001, 3.14159 * pow(nh * nh * (a2 - 1) + 1, 2));
  let k = pow(roughness + 1, 2) / 8;
  let geometry = nl / (nl * (1 - k) + k) * nv / (nv * (1 - k) + k);
  var base = input.color;
  var emission = input.color * input.surface.w;
  let world = input.world;
  let facadeUV = vec2f(dot(world.xz, vec2f(n.z, -n.x)) / 4.4, world.y / 3.7);
  let mullions = grid(facadeUV);
  let baseGrid = grid(world.xz / 20);
  let interiorGrid = grid(world.xz * vec2f(.72, 2.8));
  let window = step(.64, fract(sin(dot(floor(facadeUV), vec2f(31.33, 81.71))) * 43758.54));
  if (abs(style - 1) < .1 || abs(style - 2) < .1) {
    let skyReflection = .13 * (1 - nv) + .12 * clamp(world.y / 180, 0, 1);
    base = mix(base + vec3f(.07, .13, .15) * skyReflection, vec3f(.70, .73, .60), mullions * .43);
    if (style < 1.5) { emission += vec3f(.66, .44, .18) * window * (1 - mullions) * night * .69; }
    base *= mix(.73, 1, smoothstep(0, 14, world.y));
  }
  if (abs(style - 3) < .1) { base += vec3f(.09, .11, .08) * baseGrid * .71; }
  if (abs(style - 4) < .1) { base *= 1 - interiorGrid * .14; }
  let glass = abs(style - 5) < .1;
  if (glass) { base += vec3f(.24, .35, .40) * pow(1 - nv, 3); }
  let f0 = mix(vec3f(.04), base, metallic);
  let fresnel = f0 + (1 - f0) * pow(1 - vh, 5);
  let sun = mix(vec3f(1.26, 1.19, 1.02), vec3f(.18, .28, .43), night);
  let ambient = mix(vec3f(.51, .62, .63), vec3f(.19, .28, .39), night);
  let diffuse = base * (1 - metallic) * (1 - fresnel);
  let specular = distribution * geometry * fresnel / max(.04, 4 * nv * nl);
  let lampDistance = length(world - vec3f(0, 2.5, 0));
  let indoorLamp = vec3f(.87, .65, .39) * camera.options.w * (.18 + .4 * night) / (1 + lampDistance * .36);
  let color = base * (ambient + indoorLamp) + (diffuse + specular * .2) * sun * nl + emission;
  let background = mix(vec3f(.093, .142, .121), vec3f(.021, .039, .064), night);
  let fog = mix(.0, smoothstep(200, 1600, length(camera.eye.xyz - world)) * .66, 1 - camera.options.w);
  return vec4f(mix(color / (vec3f(.66) + color * .52), background, fog), select(1, .29 + .38 * pow(1 - nv, 2), glass));
}

@fragment fn ground(input: VertexOut) -> @location(0) vec4f {
  return shade(input);
}

@fragment fn structure(input: VertexOut) -> @location(0) vec4f {
  let selector = i32(camera.options.y);
  let coordinate = input.world[clamp(selector - 1, 0, 2)];
  let color = shade(input);
  if (selector > 0 && coordinate > camera.options.z) { discard; }
  return color;
}
