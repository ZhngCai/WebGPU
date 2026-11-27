struct TreeIn {
  @location(0) center: vec3f,
  @location(1) size: f32,
  @location(2) kind: f32,
}

struct TreeOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) kind: f32,
}

const CORNERS = array<vec2f,6>(vec2f(-1.0,-1.0),vec2f(1.0,-1.0),vec2f(-1.0,1.0),vec2f(-1.0,1.0),vec2f(1.0,-1.0),vec2f(1.0,1.0));

@vertex
fn treeVertex(@builtin(vertex_index) vertex: u32, input: TreeIn) -> TreeOut {
  let clip = scene.vp * vec4f(input.center, 1.0);
  let corner = CORNERS[vertex];
  let pixelSize = clamp(input.size * 900.0 / max(120.0, clip.w), 1.2, 28.0) * scene.viewport.z;
  let offset = corner * vec2f(pixelSize * .55, pixelSize) * 2.0 * clip.w / scene.viewport.xy;
  return TreeOut(vec4f(clip.xy + offset, clip.zw), corner, input.kind);
}

@fragment
fn treeFragment(input: TreeOut) -> @location(0) vec4f {
  let uv = input.uv * vec2f(.5, -.5) + vec2f(.5, .5);
  if (uv.y > .82) {
    let trunk = abs(uv.x - .5) < .07;
    if (!trunk) { discard; }
    return vec4f(0.20, 0.14, 0.09, 1.0);
  }
  let dx = (uv.x - .5) / .48;
  let dy = (uv.y - .48) / .42;
  let canopy = dx * dx + dy * dy;
  if (canopy > 1.0) { discard; }
  var green = mix(vec3f(0.10, 0.28, 0.13), vec3f(0.18, 0.42, 0.20), input.kind * .22);
  green += (1.0 - canopy) * vec3f(0.05, 0.08, 0.03);
  if (scene.params.y > .5) { green *= .55; }
  return vec4f(green, 1.0);
}
