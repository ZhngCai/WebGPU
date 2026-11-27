@fragment
fn skyFragment(vertex: ScreenVertex) -> @location(0) vec4f {
  let p = vertex.uv - 0.5;
  let night = scene.params.y;
  let horizon = smoothstep(0.0, 0.62, vertex.uv.y);
  let glow = exp(-dot(p * vec2f(1.3, 1.0), p * vec2f(1.3, 1.0)) * 5.5);
  let day = mix(vec3f(0.018, 0.032, 0.055), vec3f(0.10, 0.18, 0.25), horizon);
  let dark = mix(vec3f(0.005, 0.009, 0.022), vec3f(0.022, 0.045, 0.075), horizon);
  var color = mix(day, dark, night);
  color += glow * mix(vec3f(0.18, 0.30, 0.38), vec3f(0.025, 0.11, 0.19), night);
  let star = step(0.9975, fract(sin(dot(vertex.uv * 900.0, vec2f(12.9898, 78.233))) * 43758.5453));
  color += star * night * 0.55;
  return vec4f(color, 1.0);
}
