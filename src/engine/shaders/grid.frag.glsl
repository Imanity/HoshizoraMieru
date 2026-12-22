uniform float spacing;
uniform bool equatorial;
uniform vec3 tint;

in vec2 screen;
out vec4 color;

float line(float value, float width) {
  float cell = value / spacing;
  // 经度在一周处跳变，取两种导数中较小者避免出现粗线
  float derivative = min(fwidth(cell), fwidth(fract(cell + 0.5)));
  return 1.0 - smoothstep(0.0, width, abs(fract(cell + 0.5) - 0.5) / derivative);
}

void main() {
  vec3 direction = pixelDirection(screen);
  // 左乘行向量等于乘以转置，即 celestial 的逆
  vec3 sky = equatorial ? removeRefraction(direction) * celestial : direction;
  float meridian = line(atan(sky.y, sky.x), 1.2) * smoothstep(0.0, 0.15, length(sky.xy));
  float parallel = line(atan(sky.z, length(sky.xy)), 1.2);
  color = vec4(tint, 0.3 * max(meridian, parallel));
}
